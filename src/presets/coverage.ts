import type { CheckDefinitionConfig, PolicyResult } from "../types.js"
import { requiringExit } from "./shared/tool-run.js"
import {
  checkCoverageThresholds,
  evaluateCoverageSummary,
  type CoverageThresholds,
} from "./rules/coverage-summary.js"
import { ownOptions } from "./rules/option-checks.js"
import { failedDependencies } from "./shared/failed-dependencies.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"
import { ownFields } from "../parsing/own-fields.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { READ_IF_PRESENT_SOURCE, checkUnreadableFile } from "./shared/unreadable-file.js"

// Declared in the rules module, so the two files do not import each other.
export type { CoverageThresholds } from "./rules/coverage-summary.js"

/** Options accepted by {@link createCoverageCheck}. */
export interface CoverageOptions {
  /**
   * Defaults to 80 on lines and statements. Given, it replaces the default whole.
   * @defaultValue `{ lines: 80, statements: 80 }`
   */
  readonly thresholds?: CoverageThresholds
  /**
   * The `json-summary` report a test run wrote. Defaults to `"coverage/coverage-summary.json"`.
   * @defaultValue `"coverage/coverage-summary.json"`
   */
  readonly summary?: string
}

/**
 * The Vitest flags that make a test run write the two reports `coverage` and `crap` read:
 * `coverage-summary.json` and `coverage-final.json`. Tiers append them to the `Tests` check.
 * Not exported from the barrel: it is wiring, not a preset.
 */
export const COVERAGE_VITEST_ARGS: readonly string[] = [
  "--coverage.enabled",
  "--coverage.reporter=json-summary",
  "--coverage.reporter=json",
  // Pinned, as the test preset pins --outputFile: the presets read these paths, not the config's.
  "--coverage.reportsDirectory=coverage",
]

const DEFAULT_THRESHOLDS: CoverageThresholds = { lines: 80, statements: 80 }

/**
 * Executed by `node -e`, so the preset reads no file in-process. It prints the summary's `total`
 * alone, not every file's entry, to keep the evidence small. Exit 1 marks a missing or invalid summary, and exit 74
 * one that is there but unreadable, so a check that depends on this one sees the failure in its evidence.
 */
const READER_SOURCE = String.raw`
${READ_IF_PRESENT_SOURCE}
const file = process.argv[1]
const text = readIfPresent(file)
if (text === undefined) {
  process.stdout.write(JSON.stringify({ error: "missing", file }))
  process.exit(1)
}
try {
  const parsed = JSON.parse(text)
  const total = typeof parsed === "object" && parsed !== null ? parsed.total : undefined
  process.stdout.write(JSON.stringify({ total: total === undefined ? null : total }))
} catch {
  process.stdout.write(JSON.stringify({ error: "invalid", file }))
  process.exit(1)
}
`

/**
 * Turns the reader's error into a rationale.
 * @param value - the reader's parsed output.
 * @returns the failure, or `undefined` when the reader found a summary.
 */
function readerFailure(value: unknown): PolicyResult | undefined {
  // A summary's `total` object has no `error`; anything that is not an object is no reader error.
  if (!getIsObject(value)) return undefined
  if (value.error === "missing") {
    return {
      outcome: "fail",
      rationale: `Coverage: cannot read ${String(value.file)}. Run the tests with coverage first. A tier's Tests check passes the coverage flags itself. If Tests runs your own Vitest config, set \`coverage.enabled\` and add json-summary to \`coverage.reporter\`, written to that path.`,
    }
  }
  if (value.error === "invalid") {
    return { outcome: "fail", rationale: `Coverage: ${String(value.file)} is not valid JSON.` }
  }
  return undefined
}

/**
 * Package-wide test coverage, read from the `json-summary` report a test run wrote. It runs no
 * tests: declare `dependsOn` on the check that does. Fails on any judged metric below its
 * threshold, and when the report is missing or unreadable. Warns, not evaluated, when a check it
 * depends on failed: that check is already red, and its coverage would describe a broken run.
 * @param options - configuration for this check; see {@link CoverageOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when `thresholds` is not an object of metrics from 0 to 100.
 * @example
 * ```ts
 * import { createCoverageCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   coverage: createCoverageCheck({ thresholds: { lines: 90, branches: 85 } }),
 * }
 * ```
 * @beta
 */
export function createCoverageCheck(options: CoverageOptions = {}): CheckDefinitionConfig {
  options = ownOptions("createCoverageCheck", options)
  const { thresholds: given = DEFAULT_THRESHOLDS, summary = "coverage/coverage-summary.json" } =
    options
  const thresholds = checkCoverageThresholds(given)

  return withFixOnFail(
    {
      run: ["node", "-e", READER_SOURCE, summary],
      output: { format: "json" },
      policy: requiringExit(
        "The coverage summary reader",
        [0],
        ({ result, dependencies }): PolicyResult => {
          const terminated = checkTerminatedAbnormally(result, "The coverage summary reader")
          if (terminated) return terminated
          const unreadable = checkUnreadableFile(result)
          if (unreadable) return unreadable

          const failed = failedDependencies(dependencies)
          if (failed.length > 0) {
            return {
              outcome: "warn",
              rationale: `Coverage: not evaluated, because ${failed.join(", ")} did not pass, and that already fails the run.`,
            }
          }

          if (!result.output?.success) {
            const stderr = result.stderr.trim()
            return {
              outcome: "fail",
              rationale: `Coverage: the summary reader printed no readable JSON.${stderr ? `\n${stderr}` : ""}`,
            }
          }
          const value: unknown = ownFields(result.output.value)
          return readerFailure(value) ?? evaluateCoverageSummary(value, thresholds)
        },
      ),
    },
    guideFix("coverage-and-crap"),
  )
}
