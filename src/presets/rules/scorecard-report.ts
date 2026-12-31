import { getIsObject } from "../../parsing/get-is-object.js"
import type { PolicyResult } from "../../types.js"

/** One Scorecard check as the JSON result lists it. A score of `-1` means the check could not decide. */
export interface ScorecardCheck {
  readonly name: string
  readonly score: number
  readonly reason?: string
}

/** The parts of a Scorecard JSON result the floors read. */
export interface ScorecardResult {
  readonly score: number
  readonly checks: readonly ScorecardCheck[]
}

/** The floors a result must meet. */
export interface ScorecardFloors {
  /** The lowest overall score. */
  readonly minScore: number
  /** The lowest score per check name. A check that is missing or inconclusive does not meet its floor. */
  readonly checkMinimums: Readonly<Record<string, number>>
}

/**
 * @param value - the parsed result, untrusted.
 * @returns whether it has an overall score and a list of named, scored checks.
 */
export function isScorecardResult(value: unknown): value is ScorecardResult {
  return (
    getIsObject(value) &&
    typeof value.score === "number" &&
    Array.isArray(value.checks) &&
    value.checks.every(getIsScorecardCheck)
  )
}

/**
 * @param check - one entry of the result's checks, untrusted.
 * @returns whether it has a name, a score and, when present, a text reason.
 */
function getIsScorecardCheck(check: unknown): check is ScorecardCheck {
  return (
    getIsObject(check) &&
    typeof check.name === "string" &&
    typeof check.score === "number" &&
    (check.reason === undefined || typeof check.reason === "string")
  )
}

/**
 * Judges a Scorecard result against the floors. The overall score and each named check are held
 * to their own floor, and every miss is listed with Scorecard's own reason.
 * @param result - the parsed Scorecard result.
 * @param floors - the floors to meet.
 * @param report - the report path, for the next step.
 * @returns a pass, or a fail that lists each miss.
 */
export function evaluateScorecard(
  result: ScorecardResult,
  floors: ScorecardFloors,
  report: string,
): PolicyResult {
  const misses: string[] = []
  if (result.score < floors.minScore) {
    misses.push(
      `overall score ${String(result.score)}/10 is under the floor of ${String(floors.minScore)}`,
    )
  }
  for (const [name, minimum] of Object.entries(floors.checkMinimums)) {
    const check = result.checks.find((candidate) => candidate.name === name)
    if (check === undefined) {
      misses.push(
        `${name}: the result has no such check, so its floor of ${String(minimum)} cannot be met`,
      )
    } else if (check.score < 0) {
      misses.push(
        `${name}: Scorecard could not decide it, so its floor of ${String(minimum)} cannot be met`,
      )
    } else if (check.score < minimum) {
      const why = check.reason === undefined ? "" : `: ${check.reason}`
      misses.push(
        `${name}: ${String(check.score)}/10 is under the floor of ${String(minimum)}${why}`,
      )
    }
  }

  if (misses.length === 0) {
    return {
      outcome: "pass",
      rationale: `OpenSSF Scorecard ${String(result.score)}/10 meets the floor of ${String(floors.minScore)}, and ${String(Object.keys(floors.checkMinimums).length)} check floor(s) hold.`,
    }
  }
  return {
    outcome: "fail",
    rationale: [
      `OpenSSF Scorecard misses ${String(misses.length)} floor(s) in ${report}:`,
      ...misses.map((miss) => `- ${miss}`),
    ].join("\n"),
    fix: { docs: "https://github.com/ossf/scorecard/blob/main/docs/checks.md" },
  }
}
