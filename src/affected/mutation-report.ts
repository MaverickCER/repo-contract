import { hashRequirementFields } from "../helpers/exception-policy.js"

/** One mutant of a Stryker JSON report, with the source text it replaces. */
export interface ResolvedMutant {
  /** The path of the mutated file, as the report names it. */
  readonly file: string
  /** The Stryker status, such as `Killed` or `Survived`. */
  readonly status: string
  /** The name of the Stryker mutator that made the change. */
  readonly mutator: string
  /** The exact source span the mutant replaces, read from the report's `source`. */
  readonly original: string
  /** The text that replaces `original`. */
  readonly replacement: string
  /** 1-indexed start line, or `0` when the report has no location. */
  readonly line: number
  /** The start column from the report; `0` when the report has no location. */
  readonly column: number
  /** The report's explanation of the status, or `undefined` when it gives none. */
  readonly statusReason: string | undefined
  /** How many tests ran against the mutant, or `undefined` when the report does not say. */
  readonly testsCompleted: number | undefined
}

/** The fields a mutation exception id is derived from. Never the line: a record survives code moving. */
export type MutantIdentity = Pick<ResolvedMutant, "file" | "mutator" | "original" | "replacement">

interface Position {
  readonly line: number
  readonly column: number
}

interface Location {
  readonly start: Position
  readonly end: Position
}

/**
 * @param value - a candidate value.
 * @returns whether it is a non-`null`, non-array object.
 */
function getIsPlainObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * @param value - a candidate position.
 * @returns whether it has a numeric line and column.
 */
function getIsPosition(value: unknown): value is Position {
  return (
    getIsPlainObject(value) && typeof value.line === "number" && typeof value.column === "number"
  )
}

/**
 * @param value - a mutant's `location`.
 * @returns the location, or `undefined` when it is missing or malformed.
 */
function locationOf(value: unknown): Location | undefined {
  return getIsPlainObject(value) && getIsPosition(value.start) && getIsPosition(value.end)
    ? { start: value.start, end: value.end }
    : undefined
}

/**
 * The span a location covers. Lines and columns are 1-indexed and the end column is exclusive, as
 * in Stryker's own diffs. A line past the end of the source reads as empty.
 * @param source - the file's text as the report recorded it.
 * @param location - the mutant's location.
 * @returns the replaced text, or `""` without a source or a location.
 */
function spanOf(source: string | undefined, location: Location | undefined): string {
  if (source === undefined || location === undefined) return ""
  const lines = source.split("\n")
  const { start, end } = location
  if (start.line === end.line) {
    return (lines[start.line - 1] ?? "").slice(start.column - 1, end.column - 1)
  }
  return [
    (lines[start.line - 1] ?? "").slice(start.column - 1),
    ...lines.slice(start.line, end.line - 1),
    (lines[end.line - 1] ?? "").slice(0, end.column - 1),
  ].join("\n")
}

/**
 * @param value - a candidate string.
 * @returns the string, or `undefined` for anything else.
 */
function stringOr(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined
}

/**
 * Reads every mutant of a Stryker JSON report (schema version 1 or 2).
 * @param report - the parsed report.
 * @returns the mutants in file then report order, or why the report cannot be read.
 * @example
 * ```ts
 * import { readFileSync } from "node:fs"
 * import { getMutationExceptionId, resolveMutants } from "repo-contract/affected"
 *
 * const resolved = resolveMutants(JSON.parse(readFileSync("reports/mutation/mutation.json", "utf8")))
 * if (!resolved.ok) throw new Error(resolved.error)
 * const survivors = resolved.mutants.filter((mutant) => mutant.status === "Survived")
 * for (const mutant of survivors) console.log(getMutationExceptionId(mutant))
 * ```
 * @remarks
 * Never throws. A report that is not an object with a `files` object, or has a malformed file entry, comes back as `{ ok: false, error }`.
 */
export function resolveMutants(
  report: unknown,
):
  | { readonly ok: true; readonly mutants: readonly ResolvedMutant[] }
  | { readonly ok: false; readonly error: string } {
  if (!getIsPlainObject(report) || !getIsPlainObject(report.files)) {
    return { ok: false, error: 'The mutation report is not an object with a "files" object.' }
  }
  const mutants: ResolvedMutant[] = []
  for (const [file, entry] of Object.entries(report.files)) {
    if (!getIsPlainObject(entry) || !Array.isArray(entry.mutants)) {
      return {
        ok: false,
        error: `The mutation report's entry for ${JSON.stringify(file)} has no "mutants" array.`,
      }
    }
    const source = stringOr(entry.source)
    const listed: readonly unknown[] = entry.mutants
    for (const mutant of listed) {
      if (!getIsPlainObject(mutant) || typeof mutant.status !== "string") {
        return {
          ok: false,
          error: `The mutation report's entry for ${JSON.stringify(file)} has a mutant with no status.`,
        }
      }
      const location = locationOf(mutant.location)
      const tests = mutant.testsCompleted
      mutants.push({
        file,
        status: mutant.status,
        mutator: stringOr(mutant.mutatorName) ?? "",
        original: spanOf(source, location),
        replacement: stringOr(mutant.replacement) ?? "",
        line: location?.start.line ?? 0,
        column: location?.start.column ?? 0,
        statusReason: stringOr(mutant.statusReason),
        // A whole number leaves no remainder; NaN and the infinities leave NaN.
        testsCompleted: typeof tests === "number" && tests % 1 === 0 ? tests : undefined,
      })
    }
  }
  return { ok: true, mutants }
}

/**
 * `mutation:<file>:<mutator>:<first 12 hex of the hash of original and replacement>`. The format
 * matches internal-package-contract's, so existing `mutation.json` records keep their ids.
 * @param mutant - the identity fields.
 * @returns the id.
 * @example
 * ```ts
 * import { getMutationExceptionId } from "repo-contract/affected"
 *
 * const id = getMutationExceptionId({
 *   file: "src/math.ts",
 *   mutator: "ArithmeticOperator",
 *   original: "a + b",
 *   replacement: "a - b",
 * }) // "mutation:src/math.ts:ArithmeticOperator:<12 hex digits>"
 * ```
 */
export function getMutationExceptionId(mutant: MutantIdentity): string {
  const digest = hashRequirementFields(mutant, ["original", "replacement"], (identity, field) =>
    field === "original" ? identity.original : identity.replacement,
  )
  return `mutation:${mutant.file}:${mutant.mutator}:${digest.slice(0, 12)}`
}

/**
 * Finds the mutant a mutation exception id names, for `repo-contract except`.
 * @param mutants - a report's mutants.
 * @param id - a `mutation:` id.
 * @returns the first mutant with that id, or `undefined`.
 * @example
 * ```ts
 * import { readFileSync } from "node:fs"
 * import { findMutantById, resolveMutants } from "repo-contract/affected"
 *
 * const resolved = resolveMutants(JSON.parse(readFileSync("reports/mutation/mutation.json", "utf8")))
 * const mutant = resolved.ok ? findMutantById(resolved.mutants, process.argv[2] ?? "") : undefined
 * if (mutant !== undefined) console.log(`${mutant.file}:${mutant.line}`)
 * ```
 * @remarks
 * Never throws. An id that matches no mutant gives `undefined`.
 */
export function findMutantById(
  mutants: readonly ResolvedMutant[],
  id: string,
): ResolvedMutant | undefined {
  return mutants.find((mutant) => getMutationExceptionId(mutant) === id)
}
