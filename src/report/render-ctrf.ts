import type { CheckSchema, Evidence, PolicyOutcome, Verdict } from "../types.js"
import { getShownOutcome, messageOf, sortedChecks } from "./format-common.js"

/**
 * Options for {@link renderCtrf}.
 * @public
 */
export interface RenderCtrfOptions {
  /**
   * The repo-contract version to record as the tool's version. Absent by default, and then left out of the report.
   * @defaultValue `undefined`
   */
  readonly toolVersion?: string
}

// CTRF has no warning status, so a warn is "other".
const STATUS: Readonly<Record<PolicyOutcome | "skip", "passed" | "failed" | "other" | "skipped">> =
  {
    pass: "passed",
    fail: "failed",
    warn: "other",
    skip: "skipped",
  }

/**
 * Turns a run's verdict into a CTRF (Common Test Report Format, ctrf.io) JSON report, which CTRF reporters and
 * dashboards read. The field names follow CTRF specification 0.4.0. Each check is one test, sorted by id: `pass`
 * is `passed`, `fail` is `failed` and `warn` is `other`, because CTRF has no warning; a skipped check is `skipped`. The message is the
 * rationale plus the fix command and docs link. Durations and the run's start and stop come from the evidence,
 * as epoch milliseconds, and are `0` without it. The function writes no file.
 * @example
 * ```ts
 * import { writeFileSync } from "node:fs"
 * import { renderCtrf, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * const run = await runRepoContract(config)
 * writeFileSync("ctrf/ctrf-report.json", renderCtrf(run.verdict, run.evidence))
 * ```
 * @param verdict - The run's verdict.
 * @param evidence - The run's evidence. Absent by default, and then every time is zero.
 * @param options - The tool version to record.
 * @returns The report as JSON text.
 * @throws {TypeError} When `toolVersion` is empty.
 * @public
 */
export function renderCtrf<TChecks extends CheckSchema>(
  verdict: Verdict<TChecks>,
  evidence?: Evidence<TChecks>,
  options: RenderCtrfOptions = {},
): string {
  if (options.toolVersion === "") {
    throw new TypeError("renderCtrf: toolVersion must be a non-empty string, got an empty one.")
  }
  const checks = sortedChecks(verdict)
  const durations: Readonly<Record<string, { readonly durationMs: number } | undefined>> =
    evidence?.checks ?? {}
  const count = (shown: PolicyOutcome | "skip") =>
    checks.filter(([, r]) => getShownOutcome(r) === shown).length
  const summary = {
    tests: checks.length,
    passed: count("pass"),
    failed: count("fail"),
    skipped: count("skip"),
    pending: 0,
    other: count("warn"),
    start: evidence === undefined ? 0 : Date.parse(evidence.startedAt),
    stop: evidence === undefined ? 0 : Date.parse(evidence.completedAt),
  }
  const tests = checks.map(([id, result]) => ({
    name: id,
    status: STATUS[getShownOutcome(result)],
    duration: durations[id]?.durationMs ?? 0,
    message: messageOf(result),
  }))
  const tool = {
    name: "repo-contract",
    // JSON.stringify leaves out a version that is undefined.
    version: options.toolVersion,
  }
  return `${JSON.stringify(
    {
      reportFormat: "CTRF",
      specVersion: "0.4.0",
      generatedBy: "repo-contract",
      results: { tool, summary, tests },
    },
    undefined,
    2,
  )}\n`
}
