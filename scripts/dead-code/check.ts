// Entry point for the self-hosted "dead-code" check, invoked via
// `run: ["tsx", "scripts/dead-code/check.ts"]` in repo-contract.config.ts. It prints ONLY the JSON
// evidence to stdout. A scaffolding notice goes to stderr.
//
// This repository runs knip itself rather than through the published `createDeadCodeCheck()` preset.
// The preset (`src/presets/dead-code.ts`) has an `exemptUnusedDevDependencies` option, which is a
// config-time exempt list. This repository's registry-reconciliation model cannot use one.
// The registry that would suppress a finding can only be built from findings that already ran
// unsuppressed. A config-time exempt list is a boot-time chicken-and-egg loop. Running
// knip raw here, every time, and reconciling only *after*, avoids that loop. The published
// preset stays as it is, for consumers who want its simpler, non-reconciled model.

import { sync as spawnSync } from "cross-spawn"
import { readFileSync } from "node:fs"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import {
  loadExceptionRegistry,
  reconcileExceptions,
  writeExceptionRegistry,
  flattenExceptionRecords,
  validateExceptionRegistry,
} from "../../src/helpers/index.js"
import type { StandardSchemaV1 } from "../../src/helpers/index.js"
import type {
  DeadCodeEvidence,
  DeadCodeExceptionRecord,
  DeadCodeFinding,
  DeadCodeKind,
} from "./evidence-types.js"
import { deriveDeadCodeId } from "./evidence-types.js"
import { DEAD_CODE_EXCEPTION_SCHEMA, createDeadCodeStub } from "./registry.js"
import { getIsMain } from "../is-main.mjs"

const REGISTRY_RELATIVE_PATH = ".repo-contract/exceptions/dead-code.json"

const registrySchema: StandardSchemaV1<unknown, readonly DeadCodeExceptionRecord[]> = {
  "~standard": {
    version: 1,
    vendor: "repo-contract",
    validate: (value: unknown) => {
      const result = validateExceptionRegistry(value, DEAD_CODE_EXCEPTION_SCHEMA)
      return result.ok
        ? { value: result.records }
        : { issues: result.errors.map((message) => ({ message })) }
    },
  },
}

/** One entry in a knip `json`-reporter issue category. See `src/presets/dead-code.ts`'s identical, independently-owned copy of this shape. Self-hosting scripts stay independent of the published preset they parallel. */
interface KnipIssueEntry {
  readonly name: string
  readonly line?: number
  readonly col?: number
}

type KnipCategory = readonly (KnipIssueEntry | readonly KnipIssueEntry[])[]

interface KnipIssue {
  readonly file: string
  readonly dependencies?: KnipCategory
  readonly devDependencies?: KnipCategory
  readonly optionalPeerDependencies?: KnipCategory
  readonly unlisted?: KnipCategory
  readonly unresolved?: KnipCategory
  readonly exports?: KnipCategory
  readonly types?: KnipCategory
  readonly nsExports?: KnipCategory
  readonly nsTypes?: KnipCategory
  readonly namespaceMembers?: KnipCategory
  readonly enumMembers?: KnipCategory
  readonly binaries?: KnipCategory
  readonly duplicates?: KnipCategory
  readonly cycles?: KnipCategory
  readonly files?: KnipCategory
}

interface KnipReport {
  readonly issues: readonly KnipIssue[]
}

/** Maps each knip issue-category key to this check's normalized `DeadCodeKind`. */
const CATEGORY_KIND: Readonly<Record<string, DeadCodeKind>> = {
  dependencies: "unused-dependency",
  devDependencies: "unused-dev-dependency",
  optionalPeerDependencies: "unused-optional-peer-dependency",
  unlisted: "unlisted-dependency",
  unresolved: "unresolved-import",
  exports: "unused-export",
  nsExports: "unused-export-namespace",
  types: "unused-type",
  nsTypes: "unused-type-namespace",
  namespaceMembers: "unused-namespace-member",
  enumMembers: "unused-enum-member",
  binaries: "unlisted-binary",
  duplicates: "duplicate-export",
  cycles: "circular-dependency",
  files: "unused-file",
}

/**
 * Renders one category entry as `{ name, location }`. `duplicates`/`cycles` entries are a group of
 * symbols (knip reports an array); every other category is a single entry.
 * @param entry - A single `KnipIssueEntry`, or a `duplicates`/`cycles` group of them.
 * @returns The joined symbol name(s), and a `:line:col` suffix (empty for a group or a location-less entry).
 */
function formatEntry(entry: KnipIssueEntry | readonly KnipIssueEntry[]): {
  readonly name: string
  readonly location: string
} {
  if (Array.isArray(entry)) {
    return {
      name: (entry as readonly KnipIssueEntry[]).map((member) => member.name).join(", "),
      location: "",
    }
  }
  const single = entry as KnipIssueEntry
  const location =
    typeof single.line === "number" ? `:${String(single.line)}:${String(single.col ?? 1)}` : ""
  return { name: single.name, location }
}

/**
 * Narrows `value` to a non-null, non-array object. Knip's `json`-reporter output, and each of its
 * issue entries, must have this shape before any property on them is read.
 * @param value - The value to check.
 * @returns Whether `value` is a plain object (not `null`, not an array).
 */
function getIsPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * Narrows `value` to a single `KnipIssueEntry`: the shape `formatEntry` and
 * `buildDeadCodeFindings` require before reading `.name`/`.line`/`.col`.
 * @param value - The value to check.
 * @returns Whether `value` is a well-formed single issue entry.
 */
function getIsValidIssueEntry(value: unknown): value is KnipIssueEntry {
  if (!getIsPlainObject(value)) return false
  if (typeof value.name !== "string") return false
  if (value.line !== undefined && typeof value.line !== "number") return false
  if (value.col !== undefined && typeof value.col !== "number") return false
  return true
}

/**
 * Narrows `value` to one `KnipCategory` element: either a single entry, or (for `duplicates`
 * and `cycles`) a group of them.
 * @param value - The value to check.
 * @returns Whether `value` is a well-formed category entry (single or grouped).
 */
function getIsValidCategoryEntryOrGroup(
  value: unknown,
): value is KnipIssueEntry | readonly KnipIssueEntry[] {
  return Array.isArray(value) ? value.every(getIsValidIssueEntry) : getIsValidIssueEntry(value)
}

/**
 * Narrows `value` to a well-formed `KnipIssue`: a plain object with a string `file`, and every
 * recognized category (when present) an array of valid entries/groups. Rejects anything
 * `buildDeadCodeFindings` could not safely read a `name`/`line`/`col` off of without throwing.
 * @param value - The value to check.
 * @returns Whether `value` is a well-formed single knip issue.
 */
function getIsValidKnipIssue(value: unknown): value is KnipIssue {
  if (!getIsPlainObject(value)) return false
  if (typeof value.file !== "string") return false
  for (const category of Object.keys(CATEGORY_KIND)) {
    const entries = value[category]
    if (entries === undefined) continue
    if (!Array.isArray(entries) || !entries.every(getIsValidCategoryEntryOrGroup)) return false
  }
  return true
}

/**
 * Flattens a raw, parsed knip `json`-reporter report into this check's `DeadCodeFinding[]`,
 * deduping byte-identical entries (same kind/name/file/location: indistinguishable). Findings
 * that share an id but differ in file/location are left for `reconcileExceptions` to surface as an
 * integrity failure.
 * @param report - The parsed knip JSON report.
 * @returns Every finding, in report order.
 */
export function buildDeadCodeFindings(report: KnipReport): readonly DeadCodeFinding[] {
  const seen = new Set<string>()
  const findings: DeadCodeFinding[] = []

  for (const issue of report.issues) {
    for (const [category, kind] of Object.entries(CATEGORY_KIND)) {
      const entries = issue[category as keyof KnipIssue] as KnipCategory | undefined
      for (const entry of entries ?? []) {
        const { name, location } = formatEntry(entry)
        if (name.length === 0) continue
        const key = JSON.stringify([kind, name, issue.file, location])
        if (seen.has(key)) continue
        seen.add(key)
        findings.push({
          id: deriveDeadCodeId({ kind, name }),
          kind,
          name,
          file: issue.file,
          location,
        })
      }
    }
  }
  return findings
}

/** This repository's root: the folder holding its own package.json, two levels above this script. */
const REPOSITORY_ROOT = path.resolve(import.meta.dirname, "..", "..")

/**
 * Finds the knip this repository installed: the nearest `node_modules/knip` from `cwd` up to `root`, and the script
 * its own `bin.knip` names. The walk stops at `root`, so a stray knip above the repository (such as one in the home
 * folder) is never used, and a `cwd` outside `root` is refused. Run with the current Node, it needs no
 * `node_modules/.bin` on PATH, so the check works the same under `npm run`, a bare `vitest` and a CI job. knip's
 * `exports` hides its package.json from `require.resolve`.
 * @param cwd - Where to start looking.
 * @param root - The repository root; the walk never goes above it.
 * @returns The absolute path of knip's CLI script, or an error naming why none could be used.
 */
export function findKnipCli(
  cwd: string,
  root: string = REPOSITORY_ROOT,
): { readonly cli: string } | { readonly error: string } {
  const top = path.resolve(root)
  const start = path.resolve(cwd)
  const relative = path.relative(top, start)
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return {
      error: `The dead-code check runs only inside this repository (${top}); ${start} is outside it, so no knip there is used.`,
    }
  }
  const steps = relative === "" ? [] : relative.split(path.sep)
  const dirs = steps.map((_, index) => path.join(top, ...steps.slice(0, steps.length - index)))
  for (const dir of [...dirs, top]) {
    const packageDir = path.join(dir, "node_modules", "knip")
    const manifestFile = path.join(packageDir, "package.json")
    let manifest: unknown
    try {
      manifest = JSON.parse(readFileSync(manifestFile, "utf8"))
    } catch (error) {
      const code: unknown =
        typeof error === "object" && error !== null && Object.hasOwn(error, "code")
          ? Reflect.get(error, "code")
          : undefined
      if (code !== "ENOENT" && code !== "ENOTDIR") {
        return {
          error: `Could not read ${manifestFile} (${typeof code === "string" ? code : "not valid JSON"}), so the knip installed there cannot be used.`,
        }
      }
      manifest = undefined
    }
    const bin: unknown =
      typeof manifest === "object" && manifest !== null ? Reflect.get(manifest, "bin") : undefined
    const script: unknown =
      typeof bin === "string"
        ? bin
        : typeof bin === "object" && bin !== null
          ? Reflect.get(bin, "knip")
          : undefined
    if (typeof script === "string") return { cli: path.join(packageDir, script) }
  }
  return {
    error: `The \`knip\` CLI is not installed: no node_modules/knip from ${start} up to the repository root ${top} (it is a required devDependency of this repository).`,
  }
}

/**
 * Runs `knip --reporter json` and parses its result. Never throws: every recognized or
 * unrecognized outcome becomes a well-formed result instead.
 * @param cwd - The directory to run knip in (its config discovery is cwd-relative).
 * @returns The parsed findings, or an error message.
 */
function runKnip(
  cwd: string,
):
  | { readonly ok: true; readonly findings: readonly DeadCodeFinding[] }
  | { readonly ok: false; readonly error: string } {
  const found = findKnipCli(cwd)
  if ("error" in found) return { ok: false, error: found.error }
  const { cli } = found
  const result = spawnSync(process.execPath, [cli, "--reporter", "json"], {
    cwd,
    encoding: "utf8",
    // In practice, a full knip run across this repository's source completes in well under a
    // minute. A 5 min ceiling is generous yet still bounds a stalled invocation. It can never
    // hang this check or `npm run contract` indefinitely.
    timeout: 5 * 60 * 1000,
    killSignal: "SIGKILL",
    maxBuffer: 32 * 1024 * 1024,
  })

  if (result.error) {
    const nodeError = result.error as NodeJS.ErrnoException
    if (nodeError.code === "ENOENT") {
      return {
        ok: false,
        error:
          "The `knip` CLI is not installed (it is a required devDependency of this repository).",
      }
    }
    if (nodeError.code === "ETIMEDOUT") {
      return { ok: false, error: "The `knip` CLI timed out (exceeded 5 minutes)." }
    }
    return { ok: false, error: `Failed to spawn the \`knip\` CLI: ${nodeError.message}` }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(result.stdout)
  } catch {
    const stderr = result.stderr.trim()
    return {
      ok: false,
      error:
        stderr.length > 0
          ? `\`knip --reporter json\` produced no parseable JSON output:\n${stderr}`
          : "`knip --reporter json` produced no parseable JSON output.",
    }
  }
  if (
    !getIsPlainObject(parsed) ||
    !Array.isArray(parsed.issues) ||
    !parsed.issues.every(getIsValidKnipIssue)
  ) {
    return {
      ok: false,
      error: '`knip --reporter json` produced JSON with no recognized "issues" array.',
    }
  }

  return { ok: true, findings: buildDeadCodeFindings(parsed as unknown as KnipReport) }
}

/** Where `runDeadCodeCheck` reads and writes its registry. */
export interface DeadCodeCheckOptions {
  /**
   * The registry file to reconcile and write, as an absolute path. Defaults to
   * `.repo-contract/exceptions/dead-code.json` under `root`. A test passes a copy in a temporary
   * folder, so a run never writes into the repository it checks.
   */
  readonly registryFile?: string
}

/**
 * The check's full logic: run knip raw (no exemptions), then reconcile the registry
 * (`.repo-contract/exceptions/dead-code.json` by default) against every finding and write it back.
 * @param root - Absolute path to the repository (or fixture root) being checked.
 * @param options - where the registry is read and written.
 * @returns The full `DeadCodeEvidence`.
 */
export async function runDeadCodeCheck(
  root: string,
  options: DeadCodeCheckOptions = {},
): Promise<DeadCodeEvidence> {
  const knip = runKnip(root)
  if (!knip.ok) return { ok: false, error: knip.error }
  const { findings } = knip
  const registryPath = options.registryFile ?? path.join(root, REGISTRY_RELATIVE_PATH)
  const registryLabel = options.registryFile ?? REGISTRY_RELATIVE_PATH

  const empty = {
    registryPath: registryLabel,
    findings,
    activeExceptions: {} as Record<string, DeadCodeExceptionRecord>,
    staleExceptions: [] as readonly DeadCodeExceptionRecord[],
    scaffoldedIds: [] as readonly string[],
  }

  const loaded = await loadExceptionRegistry({ path: registryPath, schema: registrySchema })
  if (!loaded.ok) return { ...empty, ok: true, registryError: loaded.errors }

  const reconciled = reconcileExceptions<DeadCodeFinding, DeadCodeExceptionRecord>({
    existing: loaded.records,
    findings,
    deriveId: (finding) => finding.id,
    createStub: createDeadCodeStub,
  })
  if (!reconciled.ok) return { ...empty, ok: true, registryError: [reconciled.error] }

  const { activeRecords, staleRecords, newStubIds } = reconciled.reconciliation

  try {
    await mkdir(path.dirname(registryPath), { recursive: true })
  } catch (error) {
    return {
      ...empty,
      ok: true,
      registryError: [`Could not create the exceptions directory: ${(error as Error).message}`],
    }
  }
  const write = await writeExceptionRegistry({
    path: registryPath,
    records: flattenExceptionRecords([...activeRecords, ...staleRecords]),
  })
  if (!write.ok)
    return { ...empty, ok: true, registryError: [`Writing the registry failed: ${write.error}`] }

  const activeExceptions: Record<string, DeadCodeExceptionRecord> = {}
  for (const record of activeRecords) activeExceptions[record.id] = record

  return {
    ok: true,
    registryPath: registryLabel,
    findings,
    activeExceptions,
    staleExceptions: staleRecords,
    scaffoldedIds: newStubIds,
  }
}

if (getIsMain(import.meta.url)) {
  const evidence = await runDeadCodeCheck(process.cwd())
  if (evidence.ok && evidence.scaffoldedIds.length > 0) {
    process.stderr.write(
      `Scaffolded ${String(evidence.scaffoldedIds.length)} exception stub(s) in ${REGISTRY_RELATIVE_PATH}. ` +
        `Fill in each "justification" and \`git add ${REGISTRY_RELATIVE_PATH}\` before re-running or committing.\n`,
    )
  }
  process.stdout.write(JSON.stringify(evidence))
  process.exitCode = evidence.ok && evidence.registryError === undefined ? 0 : 1
}
