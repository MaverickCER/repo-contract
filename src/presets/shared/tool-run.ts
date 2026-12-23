import type { CheckEvidence, PolicyResult } from "../../types.js"
import { exitCodeFailRationale } from "./exit-code-fail-rationale.js"

// A report written this long before the run's recorded start still counts as this run's. Some file
// systems keep modification times to the second (HFS+) or two (FAT).
const CLOCK_SLACK_MS = 2000

/**
 * @param result - a run whose output is a JSON report.
 * @returns the parsed report, or an empty object when it has none.
 */
export function reportOf(result: CheckEvidence): Record<string, unknown> {
  const value: unknown = result.output?.success === true ? result.output.value : undefined
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}
}

/**
 * @param found - whether the run's report holds a finding.
 * @returns the exit codes of a finished run of a tool that exits 1 when it finds something.
 */
export const exitsWith = (found: boolean): readonly number[] => (found ? [0, 1] : [0])

/**
 * @param list - a report's list of findings, untrusted.
 * @returns whether it lists anything.
 */
export const listsAny = (list: unknown): boolean => Array.isArray(list) && list.length > 0

/**
 * @param result - a run whose output is one entry per file.
 * @param key - where an entry keeps its findings.
 * @returns whether any file has one.
 */
export function hasMessages(result: CheckEvidence, key: "messages" | "warnings"): boolean {
  const value: unknown = result.output?.success === true ? result.output.value : undefined
  return (
    Array.isArray(value) &&
    value.some((file) => listsAny((file as Record<string, unknown> | null)?.[key]))
  )
}

/**
 * @param report - a parsed Playwright report.
 * @returns whether it counts a flaky test, which `failOnFlakyTests` ends with exit 1.
 */
export function hasFlaky(report: Record<string, unknown>): boolean {
  const { flaky } = (report.stats ?? {}) as { flaky?: unknown }
  return typeof flaky === "number" && flaky > 0
}

/**
 * A tool that dies may have printed, or left on disk, a report that reads clean. So a verdict
 * other than `fail` also needs the process to have exited the way the tool exits after a finished
 * run.
 * @param tool - the tool's display name.
 * @param accepted - the exit codes of a finished run, or a function that says them for this
 * run's report: a tool that exits 1 to say it found something is accepted only beside a finding.
 * @param judge - the policy that reads the report.
 * @returns a policy that returns `judge`'s result, turned into a `fail` when the exit code is not accepted.
 */
export function requiringExit<
  Context extends { readonly result: CheckEvidence },
  Result extends PolicyResult | Promise<PolicyResult>,
>(
  tool: string,
  accepted: readonly number[] | ((context: Context) => readonly number[]),
  judge: (context: Context) => Result,
): (context: Context) => Result {
  return (context) => {
    const { exitCode } = context.result
    const codes = typeof accepted === "function" ? accepted(context) : accepted
    const check = (verdict: PolicyResult): PolicyResult =>
      verdict.outcome === "fail" || (exitCode !== null && codes.includes(exitCode))
        ? verdict
        : {
            outcome: "fail",
            rationale: exitCodeFailRationale(
              context.result,
              `${tool} exited ${String(exitCode)} though its report reads clean, so the report is not trusted`,
            ),
          }
    const judged = judge(context)
    return (judged instanceof Promise ? judged.then(check) : check(judged)) as Result
  }
}

/**
 * @param modifiedAt - when the report file was last written, in milliseconds.
 * @param result - the run that should have written it.
 * @returns whether the report is older than the run, so an earlier run wrote it.
 */
function isFromEarlierRun(modifiedAt: number, result: CheckEvidence): boolean {
  return modifiedAt < Date.parse(result.startedAt) - CLOCK_SLACK_MS
}

/**
 * @param modifiedAt - reads the report file's modification time; rejects when there is no file.
 * @param result - the run that should have written it.
 * @param tool - the tool's display name.
 * @param report - the report's path, for the message.
 * @returns a `fail` when an earlier run wrote the report; `undefined` when it is this run's, or
 * there is no file (reading it then reports that).
 */
export async function staleReportFailure(
  modifiedAt: () => Promise<{ readonly mtimeMs: number }>,
  result: CheckEvidence,
  tool: string,
  report: string,
): Promise<PolicyResult | undefined> {
  let written: number
  try {
    written = (await modifiedAt()).mtimeMs
  } catch {
    return undefined
  }
  if (!isFromEarlierRun(written, result)) return undefined
  return {
    outcome: "fail",
    rationale: `${tool} wrote no report in this run: ${report} is from an earlier run. Check ${tool}'s output above this line. (exit code ${String(result.exitCode)})`,
  }
}
