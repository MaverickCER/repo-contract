import { resolveMutants } from "./mutation-report.js"
import { planShards, createShardMatrix } from "./shard.js"
import type { ShardMatrix, ShardPlan } from "./shard.js"

/**
 * Bytes of mutated source one shard is sized for.
 * @example
 * ```ts
 * import { MUTATION_SHARD_BYTES } from "repo-contract/affected"
 *
 * const shards = Math.ceil(200_000 / MUTATION_SHARD_BYTES)
 * ```
 */
export const MUTATION_SHARD_BYTES = 65_536

/**
 * The most shards a plan asks for.
 * @example
 * ```ts
 * import { MAX_MUTATION_SHARDS } from "repo-contract/affected"
 *
 * const shards = Math.min(12, MAX_MUTATION_SHARDS)
 * ```
 */
export const MAX_MUTATION_SHARDS = 256

/** One file the Stryker config mutates, and its size. */
export interface MutatedFile {
  /** The file's path relative to the repository root. */
  readonly path: string
  /** The file's size in bytes; a whole number of at least 0. */
  readonly bytes: number
}

/** What {@link planMutationShards} returns, and the core of `repo-contract mutation plan --json`. */
export interface MutationPlan {
  /** How many files were planned. */
  readonly files: number
  /** The total size of those files, in bytes. */
  readonly bytes: number
  /** `clamp(ceil(bytes / 65536), 1, min(files, 256))`. */
  readonly count: number
  /** The files of each shard. `weightsMs` holds each shard's bytes, or its measured cost when `costs` were given, not milliseconds. */
  readonly plan: ShardPlan
  /** The GitHub Actions matrix with one entry per shard. */
  readonly matrix: ShardMatrix
}

/**
 * @param name - The input's name, for the error.
 * @param value - The value to check.
 * @throws {RangeError} If the value is not a whole number of at least 0.
 */
function requireCount(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a whole number of at least 0, not ${String(value)}.`)
  }
}

/**
 * The shard count with no knobs: one shard per 64 KiB of mutated source, at least one, never more
 * shards than files, and never more than {@link MAX_MUTATION_SHARDS}. Bytes stand in for Stryker's
 * cost because every repository has them; recorded timings exist only after a run.
 * @param input - the mutated source.
 * @param input.bytes - its total size.
 * @param input.files - how many files it spans.
 * @returns the count; `0` only when there are no files.
 * @throws {RangeError} If either input is not a whole number of at least 0, or bytes come with no files.
 * @example
 * ```ts
 * import { getMutationShardCount } from "repo-contract/affected"
 *
 * const shards = getMutationShardCount({ bytes: 480_000, files: 60 })
 * ```
 */
export function getMutationShardCount(input: {
  readonly bytes: number
  readonly files: number
}): number {
  requireCount("bytes", input.bytes)
  requireCount("files", input.files)
  if (input.files === 0) {
    if (input.bytes > 0) throw new RangeError(`${String(input.bytes)} bytes cannot span 0 files.`)
    return 0
  }
  const wanted = Math.ceil(input.bytes / MUTATION_SHARD_BYTES)
  return Math.max(1, Math.min(wanted, input.files, MAX_MUTATION_SHARDS))
}

/**
 * What each file cost in the last mutation run: the tests its mutants ran, counting one test for a
 * mutant whose count the report omits. Stryker runs every mutant against the tests that cover it,
 * so this follows the time a file takes far better than its size does.
 * @param report - the parsed Stryker JSON report of an earlier run.
 * @returns the cost per file path, or why the report cannot be read.
 * @example
 * ```ts
 * import { readFileSync } from "node:fs"
 * import { getMeasuredFileCosts, planMutationShards } from "repo-contract/affected"
 *
 * const last = getMeasuredFileCosts(JSON.parse(readFileSync("reports/mutation/mutation.json", "utf8")))
 * const costs = last.ok ? last.costs : undefined
 * const plan = planMutationShards([{ path: "src/a.ts", bytes: 1200 }], { costs })
 * ```
 * @remarks
 * Never throws. A report it cannot read comes back as `{ ok: false, error }`.
 */
export function getMeasuredFileCosts(
  report: unknown,
):
  | { readonly ok: true; readonly costs: Readonly<Record<string, number>> }
  | { readonly ok: false; readonly error: string } {
  const resolved = resolveMutants(report)
  if (!resolved.ok) return resolved
  // A file with no mutants still gets an entry, so it weighs 0 rather than the mean of the others.
  // `resolveMutants` has just refused every report without a `files` object.
  const { files } = report as { readonly files: Readonly<Record<string, unknown>> }
  const costs: Record<string, number> = Object.fromEntries(Object.keys(files).map((f) => [f, 0]))
  for (const mutant of resolved.mutants) {
    costs[mutant.file] = (costs[mutant.file] ?? 0) + (mutant.testsCompleted ?? 1)
  }
  return { ok: true, costs }
}

/**
 * Each file's weight: its measured cost, else its bytes at the measured files' cost per byte. With
 * no measured file every weight is the bytes. With measured files but no measured bytes there is no
 * rate, so an unmeasured file is left out and planShards gives it the mean of the measured costs.
 * @param sizes - each file's bytes, by path.
 * @param costs - each file's cost in the last run.
 * @returns the weight of each file planShards should weigh, by path.
 */
function weighFiles(
  sizes: ReadonlyMap<string, number>,
  costs: Readonly<Record<string, number>>,
): Record<string, number> {
  const known = new Map(Object.entries(costs))
  const weights = new Map<string, number>()
  let measuredBytes = 0
  let measuredCost = 0
  for (const [path, bytes] of sizes) {
    const cost = known.get(path)
    if (cost === undefined) continue
    weights.set(path, cost)
    measuredBytes += bytes
    measuredCost += cost
  }
  if (weights.size === 0) return Object.fromEntries(sizes)
  if (measuredBytes === 0) return Object.fromEntries(weights)
  for (const [path, bytes] of sizes) {
    if (!weights.has(path)) weights.set(path, (bytes * measuredCost) / measuredBytes)
  }
  return Object.fromEntries(weights)
}

/**
 * Plans a sharded mutation run of every file the Stryker config mutates. Files are split
 * heaviest first onto the lightest shard, so the shards finish at about the same time. By default
 * the weight is the file's bytes. With `options.costs` from the last report it is the measured
 * cost, and a file the report does not know, such as one added since, weighs its bytes at the
 * measured files' cost per byte. When the measured files hold no bytes, it weighs the mean of
 * their costs. The shard count still comes from bytes. The same files give the same plan in any
 * order.
 * @param files - the mutated files and their sizes; each path once.
 * @param options - how to weigh the files.
 * @param options.costs - each file's cost in the last run, from {@link getMeasuredFileCosts}.
 * @returns the count, the split and the matrix. No files gives a count of 0 and an empty matrix.
 * @throws {RangeError} If a path is empty or listed twice, or a size is not a whole number of at least 0.
 * @example
 * ```ts
 * import { planMutationShards } from "repo-contract/affected"
 *
 * const { count, matrix } = planMutationShards([
 *   { path: "src/a.ts", bytes: 12_000 },
 *   { path: "src/b.ts", bytes: 3_400 },
 * ])
 * ```
 */
export function planMutationShards(
  files: readonly MutatedFile[],
  options: { readonly costs?: Readonly<Record<string, number>> } = {},
): MutationPlan {
  const sizes = new Map<string, number>()
  for (const { path, bytes } of files) {
    if (path === "") throw new RangeError("A mutated file needs a path.")
    if (sizes.has(path)) throw new RangeError(`${path} is listed twice.`)
    requireCount(`The size of ${path}`, bytes)
    sizes.set(path, bytes)
  }
  const bytes = [...sizes.values()].reduce((total, size) => total + size, 0)
  const count = getMutationShardCount({ bytes, files: sizes.size })
  const weights = weighFiles(sizes, options.costs ?? {})
  const plan =
    count === 0
      ? { count: 0, shards: [], weightsMs: [] }
      : planShards({
          targets: [...sizes.keys()],
          timingsMs: weights,
          shards: count,
        })
  return { files: sizes.size, bytes, count, plan, matrix: createShardMatrix(count) }
}
