import type { CheckDefinitionConfig } from "../types.js"
import { ownFields } from "../parsing/own-fields.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { getIsOneOf } from "../parsing/get-is-one-of.js"
import { exitsWith, hasMessages, requiringExit } from "./shared/tool-run.js"
import { combinedOutput } from "./shared/exit-code-fail-rationale.js"
import { fixCommand } from "./shared/fix-command.js"
import { errorWarningPassPolicy } from "./shared/error-warning-pass-policy.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { ownOptions } from "./rules/option-checks.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"

/**
 * ESLint does not expose its JSON formatter result as a public LintResult
 * export. These types describe the JSON formatter contract, not ESLint's
 * internal Linter types.
 */
interface EslintMessage {
  readonly ruleId: string | null
  readonly severity: 0 | 1 | 2
  readonly message: string
  readonly line: number
  readonly column: number
}

interface EslintResult {
  readonly filePath: string
  readonly messages: readonly EslintMessage[]
  /** How many errors `--fix` would fix. ESLint's JSON formatter reports it; an older one may not. */
  readonly fixableErrorCount?: number
  /** How many warnings `--fix` would fix. */
  readonly fixableWarningCount?: number
}

/** Options accepted by {@link createLintCheck}. */
interface LintOptions {
  /** Path (or glob) passed straight through to ESLint as its positional target. Defaults to `"."`: narrow it (e.g. `"src"`) to scope linting to your source tree. */
  readonly path?: string
}

/**
 * Renders every message at the given severity across all files as one `file:line:column [rule]: message` line each.
 * @param results - the full ESLint JSON formatter result to filter and render.
 * @param severity - which severity to render (`2` for errors, `1` for warnings).
 * @returns one rendered line per matching message, across every file.
 */
const SEVERITIES: readonly EslintMessage["severity"][] = [0, 1, 2]

/**
 * @param value - one message, untrusted.
 * @returns whether it has every field the rendering reads, typed as ESLint's `LintMessage`.
 */
function getIsEslintMessage(value: unknown): value is EslintMessage {
  return (
    getIsObject(value) &&
    (value.ruleId === null || typeof value.ruleId === "string") &&
    getIsOneOf(SEVERITIES, value.severity) &&
    typeof value.message === "string" &&
    typeof value.line === "number" &&
    typeof value.column === "number"
  )
}

/**
 * @param value - one file's result, untrusted.
 * @returns whether it names the file, lists well-formed messages and, when present, counts fixes
 *   as numbers.
 */
function getIsEslintResult(value: unknown): value is EslintResult {
  if (!getIsObject(value) || !Array.isArray(value.messages)) return false
  const messages: readonly unknown[] = value.messages
  return (
    typeof value.filePath === "string" &&
    messages.every(getIsEslintMessage) &&
    (value.fixableErrorCount === undefined || typeof value.fixableErrorCount === "number") &&
    (value.fixableWarningCount === undefined || typeof value.fixableWarningCount === "number")
  )
}

/**
 * @param results - the checked results.
 * @param severity - the severity to list.
 * @returns one line per message of that severity.
 */
function renderMessages(results: readonly EslintResult[], severity: 1 | 2): string[] {
  return results.flatMap((file: EslintResult): string[] =>
    file.messages
      .filter((message: EslintMessage) => message.severity === severity)
      .map((message: EslintMessage) => {
        const rule = message.ruleId ? ` [${message.ruleId}]` : ""

        return `${file.filePath}:${String(message.line)}:${String(message.column)}${rule}: ${message.message}`
      }),
  )
}

/**
 * Static analysis via ESLint, using whatever `eslint.config.js` the
 * consumer's repository already has. This preset assumes nothing about
 * rule configuration, only how to run the tool and read its JSON output.
 * Severity `2` (error) blocks. Severity `1` (warning) is reported but
 * never blocks. ESLint's severities already encode that distinction, and
 * this preset keeps it instead of treating every finding as blocking.
 * When ESLint reports a problem `--fix` can fix, the result's `fix` is
 * `npx eslint <path> --fix`.
 * @param options - configuration for this check; see {@link LintOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @example
 * ```ts
 * import { createLintCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   lint: createLintCheck(),
 * }
 * ```
 * @beta
 */
export function createLintCheck(options: LintOptions = {}): CheckDefinitionConfig {
  options = ownOptions("createLintCheck", options)
  const { path = "." } = options

  return withFixOnFail(
    {
      run: ["eslint", path, "--format", "json"],
      output: { format: "json" },
      policy: requiringExit(
        "ESLint",
        ({ result }) => exitsWith(hasMessages(result, "messages")),
        ({ result }) => {
          const missing = checkDependencyInstalled(result, "eslint")
          if (missing) return missing

          const terminated = checkTerminatedAbnormally(result, "ESLint")
          if (terminated) return terminated

          if (!result.output?.success) {
            // ESLint exits non-zero with no JSON on stdout both for a flat-config
            // load error and for a glob that matched no lintable files. Surface
            // whatever it printed so the consumer sees the cause instead of only
            // "could not be parsed as JSON".
            const printed = combinedOutput(result)

            return {
              outcome: "fail",
              rationale:
                printed.length > 0
                  ? `ESLint output could not be parsed as JSON. ESLint printed:\n${printed}`
                  : "ESLint output could not be parsed as JSON.",
            }
          }

          // Valid JSON of an unexpected shape (an ESLint formatter change, a
          // primitive, an entry without a `messages` array) must fail cleanly. It
          // must not throw a TypeError out of `renderMessages`. The other JSON
          // presets guard the same way.
          const value: unknown = ownFields(result.output.value)
          if (!Array.isArray(value) || !value.every(getIsEslintResult)) {
            return { outcome: "fail", rationale: "ESLint output could not be parsed as JSON." }
          }

          const results: readonly EslintResult[] = value

          const errorDetails = renderMessages(results, 2)
          const warningDetails = renderMessages(results, 1)

          const verdict = errorWarningPassPolicy("ESLint", errorDetails, warningDetails)
          const fixable = results.some(
            (file) => (file.fixableErrorCount ?? 0) + (file.fixableWarningCount ?? 0) > 0,
          )
          const fix = fixable ? fixCommand(["npx", "eslint", path, "--fix"]) : undefined
          return verdict.outcome === "pass" || fix === undefined ? verdict : { ...verdict, fix }
        },
      ),
    },
    guideFix("presets"),
  )
}
