import { getIsObject } from "../parsing/get-is-object.js"
import { getIsOneOf } from "../parsing/get-is-one-of.js"
import { getIsStringList } from "../parsing/get-is-string-list.js"
import { ownEntry, parseOwnJson } from "../parsing/own-fields.js"
/**
 * What a check protects, so a report can show which of them a repository covers.
 * @example
 * ```ts
 * import { PILLARS, type Pillar } from "repo-contract/metrics"
 *
 * const isPillar = (value: string): value is Pillar => (PILLARS as readonly string[]).includes(value)
 * ```
 */
export const PILLARS = [
  "correctness",
  "security",
  "performance",
  "accessibility",
  "compliance",
  "maintainability",
] as const

/**
 * One of the {@link PILLARS}: the quality a check declares it protects.
 */
export type Pillar = (typeof PILLARS)[number]
/**
 * A check's outcome in a run record.
 */
export type Verdict = "pass" | "warn" | "fail"
/**
 * How the cache treated a check in a run. `hit` reused a stored result. `miss` found none it could use and ran the check. `off` ran it with the cache turned off.
 */
export type CacheOutcome = "hit" | "miss" | "off"

/** One check's part in a run. */
export interface CheckRecord {
  /** The check's id; a non-empty string. */
  readonly id: string
  /** How long the check took, in milliseconds; at least 0. */
  readonly durationMs: number
  /** The check's outcome. */
  readonly verdict: Verdict
  /** How the cache treated the check; absent when it was not recorded. */
  readonly cache?: CacheOutcome
  /** The pillar the check protects; absent when it declares none. */
  readonly pillar?: Pillar
  /**
   * One-based shard the check ran as, when the run was sharded.
   * @defaultValue `undefined`: the run was not sharded
   */
  readonly shard?: number
  /**
   * For a check that did not pass, whether its verdict named a next step: a `fix.command` or a
   * `fix.docs` link.
   * @defaultValue `undefined`: not recorded, as for a check that passed
   */
  readonly nextStep?: boolean
}

/** The fields of a run record before they are validated. */
export interface RunRecordInput {
  /** ISO 8601 start time. */
  readonly startedAt: string
  /** How long the whole run took, in milliseconds; at least 0. */
  readonly durationMs: number
  /** Whether the run covered only the `affected` part or the `full` project. */
  readonly scope: "affected" | "full"
  /** One record per check that ran. */
  readonly checks: readonly CheckRecord[]
  /**
   * The git ref the run compared against.
   * @defaultValue `undefined`: the field is left out of the record
   */
  readonly base?: string
  /**
   * Who produced the change: set by the caller from its configuration, never inferred.
   * @defaultValue `undefined`: the field is left out of the record
   */
  readonly actor?: "human" | "agent"
  /**
   * Groups the runs of one change (a pull request, a branch) so a first pass can be told.
   * @defaultValue `undefined`: the run belongs to no change
   */
  readonly change?: string
  /**
   * How many files changed; a whole number of at least 0.
   * @defaultValue `undefined`: the field is left out of the record
   */
  readonly changedFiles?: number
  /**
   * How many tests the affected scope selected; a whole number of at least 0.
   * @defaultValue `undefined`: the field is left out of the record
   */
  readonly affectedTests?: number
  /**
   * How many tests the project has; a whole number of at least 0.
   * @defaultValue `undefined`: the field is left out of the record
   */
  readonly totalTests?: number
  /**
   * The reasons the affected analysis widened.
   * @defaultValue `undefined`: the field is left out of the record
   */
  readonly widenings?: readonly string[]
  /**
   * The mutation score, from 0 to 100.
   * @defaultValue `undefined`: the field is left out of the record
   */
  readonly mutationScore?: number
  /**
   * The test coverage, from 0 to 100.
   * @defaultValue `undefined`: the field is left out of the record
   */
  readonly coverage?: number
  /**
   * How many exception records exist; a whole number of at least 0.
   * @defaultValue `undefined`: the field is left out of the record
   */
  readonly exceptions?: number
  /**
   * How many suppression directives exist; a whole number of at least 0.
   * @defaultValue `undefined`: the field is left out of the record
   */
  readonly suppressions?: number
}

/** One line of the run log. */
export interface RunRecord extends RunRecordInput {
  /** The record format; always `1`. */
  readonly schemaVersion: 1
}

/** What went wrong reading one line of a run log. */
export interface RunLogError {
  /** The 1-based line number in the log. */
  readonly line: number
  /** What was wrong with that line. */
  readonly message: string
}

const VERDICTS: readonly Verdict[] = ["pass", "warn", "fail"]
const CACHE_OUTCOMES: readonly CacheOutcome[] = ["hit", "miss", "off"]
const SCOPES: readonly RunRecordInput["scope"][] = ["affected", "full"]
const ACTORS: readonly NonNullable<RunRecordInput["actor"]>[] = ["human", "agent"]
const COUNTS = [
  "changedFiles",
  "affectedTests",
  "totalTests",
  "exceptions",
  "suppressions",
] as const
const PERCENTAGES = ["mutationScore", "coverage"] as const

const getIsNonNegative = (value: unknown): value is number =>
  Number.isFinite(value) && Number(value) >= 0

const getIsShardNumber = (value: unknown): value is number =>
  Number.isInteger(value) && Number(value) >= 1

/**
 * Checks one check record. The value may come from a parsed log line, so every field's type is
 * checked and only own fields are read.
 * @param value - A check record to validate.
 * @param index - Its position, for the problem.
 * @returns A copy holding only the known fields, or what is wrong with it.
 */
function readCheckRecord(value: unknown, index: number): CheckRecord | string {
  const at = `checks[${String(index)}]`
  if (!getIsObject(value)) return `${at} must be an object.`
  const id = ownEntry(value, "id")
  if (typeof id !== "string" || id === "") return `${at}.id must be a non-empty string.`
  const durationMs = ownEntry(value, "durationMs")
  if (!getIsNonNegative(durationMs)) return `${at}.durationMs must be a non-negative number.`
  const verdict = ownEntry(value, "verdict")
  if (!getIsOneOf(VERDICTS, verdict)) return `${at}.verdict must be pass, warn or fail.`
  const cache = ownEntry(value, "cache")
  if (cache !== undefined && !getIsOneOf(CACHE_OUTCOMES, cache)) {
    return `${at}.cache must be hit, miss or off.`
  }
  const pillar = ownEntry(value, "pillar")
  if (pillar !== undefined && !getIsOneOf(PILLARS, pillar)) {
    return `${at}.pillar must be one of ${PILLARS.join(", ")}.`
  }
  const shard = ownEntry(value, "shard")
  if (shard !== undefined && !getIsShardNumber(shard)) {
    return `${at}.shard must be a whole number of at least 1.`
  }
  const nextStep = ownEntry(value, "nextStep")
  if (nextStep !== undefined && typeof nextStep !== "boolean") {
    return `${at}.nextStep must be true or false.`
  }
  return {
    id,
    durationMs,
    verdict,
    ...(cache === undefined ? {} : { cache }),
    ...(pillar === undefined ? {} : { pillar }),
    ...(shard === undefined ? {} : { shard }),
    ...(nextStep === undefined ? {} : { nextStep }),
  }
}

/**
 * @param input - A run's fields.
 * @returns The percentages and counts that are set, or what is wrong with one.
 */
function readNumbers(
  input: Readonly<Record<PropertyKey, unknown>>,
): Record<string, number> | string {
  const numbers: Record<string, number> = {}
  for (const name of PERCENTAGES) {
    const value = ownEntry(input, name)
    if (value === undefined) continue
    if (!(getIsNonNegative(value) && value <= 100)) return `${name} must be between 0 and 100.`
    numbers[name] = value
  }
  for (const name of COUNTS) {
    const value = ownEntry(input, name)
    if (value === undefined) continue
    if (!(getIsNonNegative(value) && Number.isInteger(value))) {
      return `${name} must be a non-negative whole number.`
    }
    numbers[name] = value
  }
  return numbers
}

/**
 * Reads what a run was compared with: its base, its change and why its scope widened.
 * @param input - The run's fields.
 * @returns The fields that are set, or what is wrong with one.
 */
function readContext(
  input: Readonly<Record<string, unknown>>,
): Pick<RunRecord, "base" | "change" | "widenings"> | string {
  const base = ownEntry(input, "base")
  if (base !== undefined && typeof base !== "string") return "base must be a string."
  const change = ownEntry(input, "change")
  if (change !== undefined && typeof change !== "string") return "change must be a string."
  const widenings = ownEntry(input, "widenings")
  if (widenings !== undefined && !getIsStringList(widenings))
    return "widenings must be a list of strings."
  return {
    ...(base === undefined ? {} : { base }),
    ...(change === undefined ? {} : { change }),
    ...(widenings === undefined ? {} : { widenings: [...widenings] }),
  }
}

/**
 * Checks a run's fields and stamps them with the schema version. The value may come from a parsed
 * log line, so every field's type is checked and only own fields are read.
 * @param input - The run's fields.
 * @returns The record, or what is wrong with it.
 */
function readRunRecord(input: unknown): RunRecord | string {
  if (!getIsObject(input)) return "A run record must be an object."
  const startedAt = ownEntry(input, "startedAt")
  if (
    typeof startedAt !== "string" ||
    !/\dT\d/.test(startedAt) ||
    Number.isNaN(Date.parse(startedAt))
  ) {
    return "startedAt must be an ISO 8601 timestamp."
  }
  const durationMs = ownEntry(input, "durationMs")
  if (!getIsNonNegative(durationMs)) return "durationMs must be a non-negative number."
  const scope = ownEntry(input, "scope")
  if (!getIsOneOf(SCOPES, scope)) return "scope must be affected or full."
  const actor = ownEntry(input, "actor")
  if (actor !== undefined && !getIsOneOf(ACTORS, actor)) return "actor must be human or agent."
  const numbers = readNumbers(input)
  if (typeof numbers === "string") return numbers
  const context = readContext(input)
  if (typeof context === "string") return context
  const list = ownEntry(input, "checks")
  if (!Array.isArray(list)) return "checks must be a list of check records."
  const entries: readonly unknown[] = list
  const checks: CheckRecord[] = []
  for (const [index, entry] of entries.entries()) {
    const check = readCheckRecord(entry, index)
    if (typeof check === "string") return check
    checks.push(check)
  }
  return {
    schemaVersion: 1,
    startedAt,
    durationMs,
    scope,
    checks,
    ...(actor === undefined ? {} : { actor }),
    ...context,
    ...numbers,
  }
}

/**
 * Validates a run and stamps it with the schema version. Unknown fields are dropped, so a log only
 * ever holds what this version understands.
 * @param input - The run's fields.
 * @returns The record.
 * @throws {TypeError} If a field is missing or out of range.
 * @example
 * ```ts
 * import { appendFileSync } from "node:fs"
 * import { createRunRecord, serializeRunRecord } from "repo-contract/metrics"
 *
 * const record = createRunRecord({
 *   startedAt: new Date().toISOString(),
 *   durationMs: 4200,
 *   scope: "full",
 *   checks: [{ id: "lint", durationMs: 900, verdict: "pass", pillar: "maintainability" }],
 * })
 * appendFileSync(".repo-contract/runs.jsonl", serializeRunRecord(record))
 * ```
 */
export function createRunRecord(input: RunRecordInput): RunRecord {
  const record = readRunRecord(input)
  if (typeof record === "string") throw new TypeError(record)
  return record
}

/**
 * Writes a run record as one line of the JSON Lines run log.
 * @param record - A run record.
 * @returns The record as one JSON line, newline included, ready to append to the log.
 * @example
 * ```ts
 * import { createRunRecord, serializeRunRecord } from "repo-contract/metrics"
 *
 * const record = createRunRecord({
 *   startedAt: new Date().toISOString(),
 *   durationMs: 4200,
 *   scope: "full",
 *   checks: [{ id: "lint", durationMs: 900, verdict: "pass", pillar: "maintainability" }],
 * })
 * const line = serializeRunRecord(record) // '{"schemaVersion":1,...}\n'
 * ```
 * @remarks
 * Never throws for a record made by `createRunRecord`: it holds only strings, numbers and arrays.
 */
export function serializeRunRecord(record: RunRecord): string {
  return `${JSON.stringify(record)}\n`
}

/**
 * Reads a run log. A line that cannot be read is reported with its number and skipped, so one bad
 * line never hides the rest.
 * @param text - The log's content, one JSON record per line.
 * @returns The records, and what was wrong with the lines that were skipped.
 * @example
 * ```ts
 * import { readFileSync } from "node:fs"
 * import { parseRunLog } from "repo-contract/metrics"
 *
 * const { records, errors } = parseRunLog(readFileSync(".repo-contract/runs.jsonl", "utf8"))
 * for (const error of errors) console.warn(`line ${error.line}: ${error.message}`)
 * ```
 * @remarks
 * Never throws. A line that is not valid JSON, has another `schemaVersion` or fails validation is added to `errors`.
 */
export function parseRunLog(text: string): {
  readonly records: readonly RunRecord[]
  readonly errors: readonly RunLogError[]
} {
  const records: RunRecord[] = []
  const errors: RunLogError[] = []
  for (const [index, line] of text.split("\n").entries()) {
    if (line.trim() === "") continue
    const number = index + 1
    let parsed: unknown
    try {
      parsed = parseOwnJson(line)
    } catch {
      errors.push({ line: number, message: `Line ${String(number)} is not valid JSON.` })
      continue
    }
    if (!getIsObject(parsed) || ownEntry(parsed, "schemaVersion") !== 1) {
      errors.push({ line: number, message: `Line ${String(number)}: schemaVersion must be 1.` })
      continue
    }
    const record = readRunRecord(parsed)
    if (typeof record === "string")
      errors.push({ line: number, message: `Line ${String(number)}: ${record}` })
    else records.push(record)
  }
  return { records, errors }
}
