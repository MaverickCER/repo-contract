import type { CheckSchema, PolicyOutcome, PolicyResult, Verdict } from "../types.js"

/**
 * @param verdict - The run's verdict.
 * @returns Each check's id and result, sorted by id so every renderer writes the same order.
 */
export function sortedChecks<TChecks extends CheckSchema>(
  verdict: Verdict<TChecks>,
): [string, PolicyResult][] {
  const checks: Readonly<Record<string, PolicyResult>> = verdict.checks
  // The default sort compares UTF-16 code units, the same order as `<`. Ids are unique, so no tie.
  return Object.keys(checks)
    .sort()
    .map((id) => [id, checks[id]] as [string, PolicyResult])
}

/**
 * @param result - One check's policy result.
 * @returns What a report shows for it: `"skip"` for a check that judged nothing, otherwise its outcome.
 */
export function getShownOutcome(result: PolicyResult): PolicyOutcome | "skip" {
  return result.skipped === true ? "skip" : result.outcome
}

/**
 * @param result - One check's policy result.
 * @returns The rationale, then the fix command and docs link on lines of their own.
 */
export function messageOf(result: PolicyResult): string {
  const fix = [
    ...(result.fix?.command === undefined ? [] : [`Fix: ${result.fix.command}`]),
    ...(result.fix?.docs === undefined ? [] : [`Docs: ${result.fix.docs}`]),
  ]
  return fix.length === 0 ? result.rationale : `${result.rationale}\n\n${fix.join("\n")}`
}
