import type { CheckDefinitionConfig } from "../types.js"
import { ownOptions, shownValue } from "./rules/option-checks.js"
import { evaluateSizeBudgets } from "./rules/size-budgets.js"
import type { SizeBudget, SizeMeasurement } from "./rules/size-budgets.js"
import { requiringExit } from "./shared/tool-run.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { ownFields } from "../parsing/own-fields.js"
import { READ_IF_PRESENT_SOURCE, checkUnreadableFile } from "./shared/unreadable-file.js"

export type { SizeBudget } from "./rules/size-budgets.js"

/** Options accepted by {@link createSizeCheck}. */
export interface SizeOptions {
  /**
   * The files to budget. Each is measured with every chunk it imports, gzipped together, as an
   * app's bundler ships it. An empty list fails, since nothing would be checked.
   * @defaultValue `[]`
   */
  readonly budgets?: readonly SizeBudget[]
  /**
   * The command shown as the next step when a file is missing or over budget. One line.
   * @defaultValue `"npm run build"`
   */
  readonly buildCommand?: string
  /**
   * The source of a regular expression with one capture group that finds a chunk a file imports.
   * The group holds the relative specifier. The default matches the `chunk-*.js` and `chunk-*.cjs`
   * files tsup writes.
   * @defaultValue `"(?:\\bfrom|\\bimport|\\brequire\\()\\s*[\"'](\\.{1,2}/chunk-[\\w-]+\\.c?js)[\"']"`
   */
  readonly chunkPattern?: string
}

const DEFAULT_CHUNK_PATTERN = String.raw`(?:\bfrom|\bimport|\brequire\()\s*["'](\.{1,2}/chunk-[\w-]+\.c?js)["']`

/**
 * The measuring script run by `node -e`. It needs no tool. It follows each file's chunk imports,
 * joins the texts with a newline and gzips them. It prints only JSON.
 */
const MEASURE_SOURCE = String.raw`
const fs = require("node:fs")
const path = require("node:path")
const zlib = require("node:zlib")
${READ_IF_PRESENT_SOURCE}
const budgets = JSON.parse(process.argv[1])
const chunkPattern = new RegExp(process.argv[2], "g")
// A file that is not there, or is not a regular file, is left out; one that is there but unreadable stops the run
// (exit 74), so it can never shrink the measured size.
function read(file) {
  const stats = statIfPresent(file)
  return stats !== undefined && stats.isFile() ? readIfPresent(file) : undefined
}
function bundleOf(entry) {
  const seen = []
  const queue = [entry]
  while (queue.length > 0) {
    const file = queue.shift()
    if (seen.includes(file)) continue
    const text = read(file)
    if (text === undefined) continue
    seen.push(file)
    for (const match of text.matchAll(chunkPattern)) {
      queue.push(path.posix.normalize(path.posix.join(path.posix.dirname(file), match[1])))
    }
  }
  return seen
}
const entries = budgets.map((file) => {
  const files = bundleOf(file)
  const gzipBytes = files.length === 0 ? null : zlib.gzipSync(files.map(read).join("\n")).length
  return { file, gzipBytes }
})
process.stdout.write(JSON.stringify({ entries }))
`

/**
 * @param value - one configured budget, untrusted.
 * @param index - its position in the list.
 * @returns what is wrong with it, or `undefined` when it is a usable budget.
 */
function budgetProblem(value: unknown, index: number): string | undefined {
  const at = `budgets[${String(index)}]`
  if (!getIsObject(value)) return `${at} must be an object.`
  const { file, maxGzipBytes } = value
  if (typeof file !== "string" || file === "") {
    return `${at}.file must be a non-empty path, got ${shownValue(file)}.`
  }
  if (typeof maxGzipBytes !== "number" || !Number.isFinite(maxGzipBytes) || maxGzipBytes < 0) {
    return `${at}.maxGzipBytes must be a number of bytes of at least 0, got ${shownValue(maxGzipBytes)}.`
  }
  return undefined
}

/**
 * Reads one entry the measuring step printed. Nothing it echoes is trusted, so an entry without a
 * whole, non-negative byte count (or `null` for a missing file) is refused, never read as within
 * budget.
 * @param entry - one printed entry, untrusted.
 * @returns the measurement, or the rest of a sentence saying which field is wrong.
 */
function readMeasurement(entry: unknown): SizeMeasurement | string {
  if (!getIsObject(entry)) return ` as ${shownValue(entry)}, not an object`
  const { file, gzipBytes } = entry
  if (typeof file !== "string") return `.file as ${shownValue(file)}, not a path`
  if (gzipBytes === null) return { file, gzipBytes }
  if (typeof gzipBytes !== "number" || !Number.isInteger(gzipBytes) || gzipBytes < 0) {
    return `.gzipBytes as ${shownValue(gzipBytes)}, not a byte count or null`
  }
  return { file, gzipBytes }
}

/**
 * Gzip size budgets for built files. Each file is measured together with every chunk it imports,
 * so a split bundle is not undercounted, and the verdict compares that figure with the budget set
 * here. Nothing the measuring step echoes back is trusted. Budgets are regression tripwires: set
 * each from the figure a pass prints, a little above it.
 * @param options - configuration for this check; see {@link SizeOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when a budget, `buildCommand` or `chunkPattern` is malformed.
 * @example
 * ```ts
 * import { createSizeCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   size: createSizeCheck({ budgets: [{ file: "dist/index.js", maxGzipBytes: 20 * 1024 }] }),
 * }
 * ```
 * @beta
 */
export function createSizeCheck(options: SizeOptions = {}): CheckDefinitionConfig {
  options = ownOptions("createSizeCheck", options)
  const {
    budgets = [],
    buildCommand = "npm run build",
    chunkPattern = DEFAULT_CHUNK_PATTERN,
  } = options

  if (!Array.isArray(budgets)) {
    throw new RangeError(`createSizeCheck: budgets must be a list, got ${shownValue(budgets)}.`)
  }
  const list: readonly SizeBudget[] = budgets
  const problem = list.map(budgetProblem).find((found) => found !== undefined)
  if (problem !== undefined) throw new RangeError(`createSizeCheck: ${problem}`)
  if (typeof buildCommand !== "string" || buildCommand === "" || /[\r\n]/.test(buildCommand)) {
    throw new RangeError(
      `createSizeCheck: buildCommand must be a one-line command, got ${shownValue(buildCommand)}.`,
    )
  }
  if (typeof chunkPattern !== "string" || chunkPattern === "") {
    throw new RangeError(
      `createSizeCheck: chunkPattern must be a non-empty regular expression source, got ${shownValue(chunkPattern)}.`,
    )
  }

  return {
    run: [
      "node",
      "-e",
      MEASURE_SOURCE,
      JSON.stringify(list.map((budget) => budget.file)),
      chunkPattern,
    ],
    output: { format: "json" },
    policy: requiringExit("The size measurement", [0], ({ result }) => {
      const terminated = checkTerminatedAbnormally(result, "The size measurement")
      if (terminated) return terminated
      const unreadable = checkUnreadableFile(result)
      if (unreadable) return unreadable

      if (budgets.length === 0) {
        return {
          outcome: "fail",
          rationale:
            "size has no budgets, so it would check nothing. Pass `budgets` to createSizeCheck().",
          fix: { command: buildCommand },
        }
      }
      const value: unknown =
        result.output?.success === true ? ownFields(result.output.value) : undefined
      const entries = getIsObject(value) ? value.entries : undefined
      if (!Array.isArray(entries)) {
        return {
          outcome: "fail",
          rationale: "The size measurement did not print its JSON report. Run it again.",
          fix: { command: buildCommand },
        }
      }
      const listed: readonly unknown[] = entries
      const measurements: SizeMeasurement[] = []
      for (const [index, entry] of listed.entries()) {
        const measured = readMeasurement(entry)
        if (typeof measured === "string") {
          return {
            outcome: "fail",
            rationale: `The size measurement printed entries[${String(index)}]${measured}. Run it again.`,
            fix: { command: buildCommand },
          }
        }
        measurements.push(measured)
      }
      return evaluateSizeBudgets(budgets, measurements, buildCommand)
    }),
  }
}
