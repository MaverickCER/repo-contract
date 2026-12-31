import { createReportFolderStep } from "../helpers/create-report-folder-step.js"
import { readCheckFile, statCheckFile } from "./shared/check-files.js"
import { requiringExit, staleReportFailure } from "./shared/tool-run.js"
import type { CheckDefinitionConfig, PolicyResult } from "../types.js"
import { judgeMarkdownlintExit, markdownlintArguments } from "./rules/markdownlint-exit.js"
import { combinedOutput } from "./shared/exit-code-fail-rationale.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { readJsonReport } from "./shared/read-json-report.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { ownOptions } from "./rules/option-checks.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { getIsStringList } from "../parsing/get-is-string-list.js"

/**
 * markdownlint-cli2 has no stdout JSON mode. This describes its JSON
 * output-formatter contract (markdownlint-cli2-formatter-json), read back
 * from disk. Not published as a TypeScript type by either package.
 */
interface MarkdownlintFinding {
  readonly fileName: string
  readonly lineNumber: number
  readonly ruleNames: readonly string[]
  readonly ruleDescription: string
  readonly errorDetail: string | null
}

/**
 * @param value - one finding, untrusted.
 * @returns whether it has every field the verdict prints, as in markdownlint's `LintError` with
 *   markdownlint-cli2's `fileName`.
 */
function getIsFinding(value: unknown): value is MarkdownlintFinding {
  return (
    getIsObject(value) &&
    typeof value.fileName === "string" &&
    typeof value.lineNumber === "number" &&
    getIsStringList(value.ruleNames) &&
    typeof value.ruleDescription === "string" &&
    (value.errorDetail === null || typeof value.errorDetail === "string")
  )
}

/** Options accepted by {@link createMarkdownlintCheck}. */
export interface MarkdownlintOptions {
  /**
   * Glob passed straight through to markdownlint-cli2 as its positional target. Defaults to `"**\/*.md"`. Ignored when `globs` is set.
   * @defaultValue `"**\/*.md"`
   */
  readonly glob?: string
  /**
   * Globs passed to markdownlint-cli2 in place of `glob`. Explicit globs such as `["*.md", "docs/**\/*.md"]` keep the run out of `node_modules`.
   * Not set by default, so `glob` is used.
   * @defaultValue `undefined` (`glob` is used)
   */
  readonly globs?: readonly string[]
  /**
   * A markdownlint config file, passed as `--config`.
   * Not set by default: markdownlint-cli2 finds its own config file.
   * @defaultValue `undefined` (markdownlint-cli2 finds its own config)
   */
  readonly config?: string
  /**
   * How the verdict is read. `"json"` (the default) reads the JSON formatter's report file. `"exit-code"` reads the exit code and printed output, so no formatter is needed.
   * @defaultValue `"json"`
   */
  readonly verdict?: "json" | "exit-code"
}

const REPORT_PATH = "reports/markdownlint.json"

/**
 * @param finding One markdownlint-cli2 finding.
 * @returns A single-line `file:line [rule]: description (detail)` summary.
 */
function formatFinding(finding: MarkdownlintFinding): string {
  const rule = finding.ruleNames.join("/")
  const detail = finding.errorDetail ? ` (${finding.errorDetail})` : ""

  return `${finding.fileName}:${String(finding.lineNumber)} [${rule}]: ${finding.ruleDescription}${detail}`
}

/**
 * Markdown structure/style lint via markdownlint-cli2. The default `"json"` verdict reads a
 * report file whose path comes from config, not a CLI flag. markdownlint-cli2 writes JSON only
 * when its config asks for it, so this verdict assumes the consumer's `.markdownlint-cli2.jsonc`
 * includes:
 * ```jsonc
 * "outputFormatters": [["markdownlint-cli2-formatter-json", { "name": "reports/markdownlint.json" }]]
 * ```
 * which also requires the `markdownlint-cli2-formatter-json` package alongside
 * `markdownlint-cli2` itself. The `"exit-code"` verdict needs neither: it reads the exit code and
 * the printed findings.
 * @param options - configuration for this check; see {@link MarkdownlintOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when `globs` is an empty list.
 * @example
 * ```ts
 * import { createMarkdownlintCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   markdownlint: createMarkdownlintCheck({ globs: ["*.md", "docs/*.md"] }),
 * }
 * ```
 * @beta
 */
export function createMarkdownlintCheck(options: MarkdownlintOptions = {}): CheckDefinitionConfig {
  options = ownOptions("createMarkdownlintCheck", options)
  const { glob = "**/*.md", globs, config, verdict = "json" } = options

  return withFixOnFail(
    {
      run: ["markdownlint-cli2", ...markdownlintArguments({ glob, globs, config })],
      // The JSON formatter does not create the folder it writes into.
      ...(verdict === "json" ? { prepare: createReportFolderStep(REPORT_PATH) } : {}),
      policy: requiringExit("markdownlint-cli2", [0], async ({ result }): Promise<PolicyResult> => {
        const missing = checkDependencyInstalled(result, "markdownlint-cli2")
        if (missing) return missing

        const terminated = checkTerminatedAbnormally(result, "markdownlint-cli2")
        if (terminated) return terminated

        if (verdict === "exit-code") {
          return judgeMarkdownlintExit({
            exitCode: result.exitCode,
            output: combinedOutput(result),
          })
        }

        const stale = await staleReportFailure(
          () => statCheckFile(result, REPORT_PATH),
          result,
          "markdownlint-cli2",
          REPORT_PATH,
        )
        if (stale) return stale

        const parsed = await readJsonReport(
          // Provably equivalent, not a coverage gap: see the identical
          // comment in src/presets/duplication.ts for why.
          () => readCheckFile(result, REPORT_PATH),
          "markdownlint-cli2 did not produce its expected JSON report. Confirm your " +
            ".markdownlint-cli2.jsonc configures outputFormatters to write " +
            `"${REPORT_PATH}" (requires the markdownlint-cli2-formatter-json package).`,
          "markdownlint-cli2 produced invalid JSON evidence.",
        )
        if (!parsed.ok) return parsed.result

        // The parsed report is unchecked: valid JSON that isn't a list of findings (an object from
        // a different formatter, `null`, a finding without a file) fails cleanly.
        if (!Array.isArray(parsed.value)) {
          return {
            outcome: "fail",
            rationale: "markdownlint-cli2 produced invalid JSON report data.",
          }
        }
        const listed: readonly unknown[] = parsed.value
        if (!listed.every(getIsFinding)) {
          return {
            outcome: "fail",
            rationale: "markdownlint-cli2 produced invalid JSON report data.",
          }
        }
        const findings: readonly MarkdownlintFinding[] = listed

        if (findings.length === 0) {
          return { outcome: "pass", rationale: "markdownlint-cli2 reported 0 issues." }
        }

        return {
          outcome: "fail",
          rationale: [
            `markdownlint-cli2 reported ${String(findings.length)} issue(s):`,
            ...findings.map((finding) => `- ${formatFinding(finding)}`),
          ].join("\n"),
        }
      }),
    },
    guideFix("presets"),
  )
}
