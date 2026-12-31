import type { CheckEvidence, PolicyResult } from "../../types.js"
import { exitCodeFailRationale } from "./exit-code-fail-rationale.js"
import { getIsObject } from "../../parsing/get-is-object.js"
import { ownFields } from "../../parsing/own-fields.js"
import { getIsAbsent, getOwnErrorCode } from "../../helpers/read-if-present.js"
import { unreadableFailure } from "./unreadable-file.js"

// A report written this long before the run's recorded start still counts as this run's. Some file
// systems keep modification times to the second (HFS+) or two (FAT).
const CLOCK_SLACK_MS = 2000

/**
 * @param result - a run whose output is a JSON report.
 * @returns the parsed report, or an empty object when it has none.
 */
export function reportOf(result: CheckEvidence): Record<string, unknown> {
  const value: unknown =
    result.output?.success === true ? ownFields(result.output.value) : undefined
  return getIsObject(value) ? value : {}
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
  const value: unknown =
    result.output?.success === true ? ownFields(result.output.value) : undefined
  return Array.isArray(value) && value.some((file) => getIsObject(file) && listsAny(file[key]))
}

/**
 * @param report - a parsed Playwright report.
 * @returns whether it counts a flaky test, which `failOnFlakyTests` ends with exit 1.
 */
export function hasFlaky(report: Record<string, unknown>): boolean {
  const stats: unknown = ownFields(report.stats)
  const flaky = getIsObject(stats) ? stats.flaky : undefined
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
export function requiringExit<Context extends { readonly result: CheckEvidence }>(
  tool: string,
  accepted: readonly number[] | ((context: Context) => readonly number[]),
  judge: (context: Context) => PolicyResult,
): (context: Context) => PolicyResult
export function requiringExit<Context extends { readonly result: CheckEvidence }>(
  tool: string,
  accepted: readonly number[] | ((context: Context) => readonly number[]),
  judge: (context: Context) => Promise<PolicyResult>,
): (context: Context) => Promise<PolicyResult>
export function requiringExit<Context extends { readonly result: CheckEvidence }>(
  tool: string,
  accepted: readonly number[] | ((context: Context) => readonly number[]),
  judge: (context: Context) => PolicyResult | Promise<PolicyResult>,
): (context: Context) => PolicyResult | Promise<PolicyResult> {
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
    return judged instanceof Promise ? judged.then(check) : check(judged)
  }
}

/**
 * @param modifiedAt - when the report file was last written, in milliseconds.
 * @param result - the run that should have written it.
 * @returns whether the report is older than the run, so an earlier run wrote it.
 */
function getIsFromEarlierRun(modifiedAt: number, result: CheckEvidence): boolean {
  return modifiedAt < Date.parse(result.startedAt) - CLOCK_SLACK_MS
}

/**
 * @param modifiedAt - reads the report file's modification time; rejects with `ENOENT` (or `ENOTDIR`) when there is
 * no file, and with another code when the file is there but cannot be inspected.
 * @param result - the run that should have written it.
 * @param tool - the tool's display name.
 * @param report - the report's path, for the message.
 * @returns a `fail` when an earlier run wrote the report, or when it cannot be inspected; `undefined` when it is
 * this run's, or there is no file (reading it then reports that).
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
  } catch (error) {
    if (getIsAbsent(error)) return undefined
    return unreadableFailure(report, getOwnErrorCode(error) ?? "UNKNOWN")
  }
  if (!getIsFromEarlierRun(written, result)) return undefined
  return {
    outcome: "fail",
    rationale: `${tool} wrote no report in this run: ${report} is from an earlier run. Check ${tool}'s output above this line. (exit code ${String(result.exitCode)})`,
  }
}
