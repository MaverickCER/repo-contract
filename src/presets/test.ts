import { readCheckFile, statCheckFile } from "./shared/check-files.js"
import type { CheckDefinitionConfig, ParsedOutput } from "../types.js"
import { exitCodeFailRationale } from "./shared/exit-code-fail-rationale.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { staleReportFailure } from "./shared/tool-run.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { evaluateVitestJsonPolicy } from "./shared/vitest-json-policy.js"

// Fixed relative path `--outputFile` writes to and this preset reads back.
// As of Vitest 5 (confirmed against vitest@5.0.1; vitest@4 did not do this),
// `--reporter=json` alone no longer prints JSON to stdout. Without an
// explicit `--outputFile`, Vitest silently writes the report to its
// default location. It prints only a "JSON report written to <path>" line to
// stdout, which `JSON.parse` rejects. Pinning `--outputFile` here makes the
// report's location this preset's contract, rather than an internal
// Vitest default that can move between versions. The `duplication` preset
// already does the same for jscpd's report.
const REPORT_PATH = "reports/vitest/vitest-report.json"

/**
 * Unit/integration test execution via Vitest, reading its JSON reporter output.
 * @beta
 */
export const test: CheckDefinitionConfig = {
  run: ["vitest", "run", "--reporter=json", `--outputFile=${REPORT_PATH}`],
  policy: async ({ result }) => {
    const missing = checkDependencyInstalled(result, "vitest")
    if (missing) return missing

    const terminated = checkTerminatedAbnormally(result, "Vitest")
    if (terminated) return terminated

    // A Vitest that dies before writing its report leaves the previous run's file in place. Judging
    // that file would pass a run that tested nothing.
    const stale = await staleReportFailure(
      () => statCheckFile(result, REPORT_PATH),
      result,
      "Vitest",
      REPORT_PATH,
    )
    if (stale) return stale

    let output: ParsedOutput<unknown>
    try {
      const raw = await readCheckFile(result, REPORT_PATH)
      output = { format: "json", success: true, value: JSON.parse(raw) as unknown }
    } catch (error) {
      // Same rationale evaluateVitestJsonPolicy already produces for a failed
      // stdout parse. A missing report file and an unparseable one both mean
      // "Vitest didn't hand back a usable JSON report". A consumer's fix is
      // the same either way: check Vitest's output above this line.
      output = {
        format: "json",
        success: false,
        error: error instanceof Error ? error.message : String(error),
      }
    }

    const verdict = evaluateVitestJsonPolicy(output)
    // Vitest also exits non-zero for an unhandled error or a coverage threshold, with every test passed.
    if (verdict.outcome === "pass" && result.exitCode !== 0) {
      return {
        outcome: "fail",
        rationale: exitCodeFailRationale(
          result,
          `Vitest exited ${String(result.exitCode)}, though its report lists no failed test. The cause is in its output`,
        ),
      }
    }
    return verdict
  },
}
