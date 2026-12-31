import { readCheckFile, statCheckFile } from "./shared/check-files.js"
import { staleReportFailure } from "./shared/tool-run.js"
import type { CheckDefinitionConfig } from "../types.js"
import { exitCodeFailRationale } from "./shared/exit-code-fail-rationale.js"
import { checkMaxPercentage, evaluateDuplicationBudget } from "./rules/duplication-budget.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { readJsonReport } from "./shared/read-json-report.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { ownOptions } from "./rules/option-checks.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"

interface JscpdFileSpan {
  readonly name: string
  readonly start: number
}

/** One block of jscpd's JSON report (`@jscpd/finder`'s JSON reporter), with the fields the verdict prints. */
interface JscpdDuplicate {
  readonly lines: number
  readonly tokens: number
  readonly firstFile: JscpdFileSpan
  readonly secondFile: JscpdFileSpan
}

/** The totals of jscpd's report (`@jscpd/core`'s `IStatisticRow`) that the verdict prints. */
interface JscpdStatisticsTotal {
  readonly lines: number
  readonly percentage: number
  readonly sources: number
}

/**
 * @param value - one end of a block, untrusted.
 * @returns whether it names a file and a start line.
 */
function getIsFileSpan(value: unknown): value is JscpdFileSpan {
  return getIsObject(value) && typeof value.name === "string" && typeof value.start === "number"
}

/**
 * @param value - one block, untrusted.
 * @returns whether it has line and token counts and both ends.
 */
function getIsDuplicate(value: unknown): value is JscpdDuplicate {
  return (
    getIsObject(value) &&
    typeof value.lines === "number" &&
    typeof value.tokens === "number" &&
    getIsFileSpan(value.firstFile) &&
    getIsFileSpan(value.secondFile)
  )
}

/**
 * @param value - the report's totals, untrusted.
 * @returns whether the line and file counts are numbers and the percentage is finite, since the
 *   budget prints it with `toFixed`.
 */
function getIsTotal(value: unknown): value is JscpdStatisticsTotal {
  return (
    getIsObject(value) &&
    typeof value.lines === "number" &&
    typeof value.sources === "number" &&
    typeof value.percentage === "number" &&
    Number.isFinite(value.percentage)
  )
}

/** Options accepted by {@link createDuplicationCheck}. */
export interface DuplicationOptions {
  /**
   * Directory to scan for duplicated code, passed straight through to jscpd as its positional target. Defaults to `"."`: narrow it (e.g. `"src"`) to scope the scan to your source tree.
   * @defaultValue `"."`
   */
  readonly path?: string
  /**
   * The largest share of scanned lines that may be duplicated, in percent. A pass still lists every block. Defaults to `0`: any duplicated block fails.
   * @defaultValue `0`
   */
  readonly maxPercentage?: number
}

// Kept in lockstep with the `--output reports/jscpd` argument below. Both are relative to where
// jscpd runs: the check's `cwd` when it sets one. This preset does not expose an output-path
// option: a consumer needing one runs jscpd via a custom `run`/`policy` instead.
const REPORT_PATH = "reports/jscpd/jscpd-report.json"

// jscpd's JSON reporter writes its report to disk. It never prints JSON to
// stdout, which instead carries decorative progress/summary text. So the
// report is read from disk. jscpd's `--threshold`/`--exit-code`
// flags are deliberately not used. This preset reads the raw clone count
// from evidence and owns the pass/fail decision itself, as the
// createDeadCodeCheck() and createSecurityDepsCheck() presets already do for their tools.
/**
 * Duplicated-code detection via jscpd.
 * @param options - configuration for this check; see {@link DuplicationOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when `maxPercentage` is not a number from 0 to 100.
 * @example
 * ```ts
 * import { createDuplicationCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   duplication: createDuplicationCheck({ path: "src", maxPercentage: 1 }),
 * }
 * ```
 * @beta
 */
export function createDuplicationCheck(options: DuplicationOptions = {}): CheckDefinitionConfig {
  options = ownOptions("createDuplicationCheck", options)
  const { path = "." } = options
  const maxPercentage = checkMaxPercentage(options.maxPercentage ?? 0)

  return withFixOnFail(
    {
      run: ["jscpd", path, "--reporters", "json", "--output", "reports/jscpd", "--silent"],
      policy: async ({ result }) => {
        const missing = checkDependencyInstalled(result, "jscpd")
        if (missing) return missing

        const terminated = checkTerminatedAbnormally(result, "jscpd")
        if (terminated) return terminated

        const stale = await staleReportFailure(
          () => statCheckFile(result, REPORT_PATH),
          result,
          "jscpd",
          REPORT_PATH,
        )
        if (stale) return stale

        const parsed = await readJsonReport(
          // Provably equivalent, not a coverage gap. `JSON.parse` coerces
          // whatever `readFile` returns via that value's `toString()`.
          // That is confirmed empirically for a Buffer, which is what a mutated/
          // unrecognized encoding argument produces here. `Buffer`'s default
          // `toString()` encoding is itself utf8, so parsing succeeds
          // identically either way. No test can observe a difference through
          // this policy's output.
          () => readCheckFile(result, REPORT_PATH),
          "jscpd did not produce its expected JSON report.",
          "jscpd produced invalid JSON evidence.",
        )
        if (!parsed.ok) return parsed.result
        // The parsed report is unchecked: every block and the totals the budget prints are checked
        // against jscpd's JSON reporter shape before they are read.
        const value: unknown = parsed.value
        const statistics = getIsObject(value) ? value.statistics : undefined
        const total = getIsObject(statistics) ? statistics.total : undefined
        if (!getIsObject(value) || !Array.isArray(value.duplicates) || !getIsTotal(total)) {
          return { outcome: "fail", rationale: "jscpd produced invalid JSON report data." }
        }
        const listed: readonly unknown[] = value.duplicates
        if (!listed.every(getIsDuplicate)) {
          return { outcome: "fail", rationale: "jscpd produced invalid JSON report data." }
        }
        const duplicates: readonly JscpdDuplicate[] = listed

        // jscpd can be told to exit non-zero when it finds clones (`threshold`, `exitCode`). With none
        // listed, a non-zero exit is a run that died.
        if (duplicates.length === 0 && result.exitCode !== 0) {
          return {
            outcome: "fail",
            rationale: exitCodeFailRationale(
              result,
              `jscpd exited ${String(result.exitCode)} though its report lists no duplication, so the report is not trusted`,
            ),
          }
        }

        return evaluateDuplicationBudget(
          {
            duplicates,
            percentage: total.percentage,
            lines: total.lines,
            sources: total.sources,
          },
          maxPercentage,
        )
      },
    },
    guideFix("presets"),
  )
}
