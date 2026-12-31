import type { CheckDefinitionConfig } from "../types.js"
import { hasMessages, requiringExit } from "./shared/tool-run.js"
import { combinedOutput } from "./shared/exit-code-fail-rationale.js"
import { errorWarningPassPolicy } from "./shared/error-warning-pass-policy.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { ownOptions } from "./rules/option-checks.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"
import { ownFields } from "../parsing/own-fields.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { getIsOneOf } from "../parsing/get-is-one-of.js"

/** Stylelint's `--formatter json` contract: not published as a TypeScript type by the tool. */
interface StylelintWarning {
  readonly line: number
  readonly column: number
  readonly rule: string
  readonly severity: "error" | "warning"
  readonly text: string
}

interface StylelintResult {
  readonly source?: string
  readonly warnings: readonly StylelintWarning[]
}

const SEVERITIES: readonly StylelintWarning["severity"][] = ["error", "warning"]

/**
 * @param value - one warning, untrusted.
 * @returns whether it has every field the rendering reads, typed as stylelint's `Warning`.
 */
function getIsStylelintWarning(value: unknown): value is StylelintWarning {
  return (
    getIsObject(value) &&
    typeof value.line === "number" &&
    typeof value.column === "number" &&
    typeof value.rule === "string" &&
    getIsOneOf(SEVERITIES, value.severity) &&
    typeof value.text === "string"
  )
}

/**
 * @param value - one file's result, untrusted.
 * @returns whether its source, when present, is text and every warning is well formed.
 */
function getIsStylelintResult(value: unknown): value is StylelintResult {
  if (!getIsObject(value) || !Array.isArray(value.warnings)) return false
  const warnings: readonly unknown[] = value.warnings
  return (
    (value.source === undefined || typeof value.source === "string") &&
    warnings.every(getIsStylelintWarning)
  )
}

/** Options accepted by {@link createStylelintCheck}. */
interface StylelintOptions {
  /** Glob passed straight through to stylelint as its positional target. Defaults to `"**\/*.{css,scss}"`: adjust it for your stylesheet file extensions (e.g. `.less`, `.vue`, `.svelte`). */
  readonly glob?: string
}

/**
 * CSS/SCSS lint via stylelint, using whatever stylelint config the
 * consumer's repository already has. `severity: "error"` blocks;
 * `severity: "warning"` is reported but never blocks, matching how the
 * `createLintCheck()` preset treats ESLint's severities.
 * @param options - configuration for this check; see {@link StylelintOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @example
 * ```ts
 * import { createStylelintCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   stylelint: createStylelintCheck(),
 * }
 * ```
 * @beta
 */
export function createStylelintCheck(options: StylelintOptions = {}): CheckDefinitionConfig {
  options = ownOptions("createStylelintCheck", options)
  const { glob = "**/*.{css,scss}" } = options

  return withFixOnFail(
    {
      run: ["stylelint", glob, "--formatter", "json"],
      output: { format: "json" },
      policy: requiringExit(
        "stylelint",
        ({ result }) => (hasMessages(result, "warnings") ? [0, 2] : [0]),
        ({ result }) => {
          const missing = checkDependencyInstalled(result, "stylelint")
          if (missing) return missing

          const terminated = checkTerminatedAbnormally(result, "stylelint")
          if (terminated) return terminated

          if (!result.output?.success) {
            // stylelint exits non-zero with no JSON on stdout when its glob
            // matched no stylesheets or its config failed to load. Surface what
            // it printed so a repo that legitimately has no CSS sees the cause
            // rather than an opaque parse failure.
            const printed = combinedOutput(result)

            return {
              outcome: "fail",
              rationale:
                printed.length > 0
                  ? `stylelint output could not be parsed as JSON. stylelint printed:\n${printed}`
                  : "stylelint output could not be parsed as JSON.",
            }
          }

          // Valid JSON of an unexpected shape (a stylelint formatter change, a
          // primitive, an entry without a `warnings` array) must fail cleanly. It
          // must not throw a TypeError out of the `flatMap` below.
          const value: unknown = ownFields(result.output.value)
          if (!Array.isArray(value) || !value.every(getIsStylelintResult)) {
            return { outcome: "fail", rationale: "stylelint output could not be parsed as JSON." }
          }

          const results: readonly StylelintResult[] = value

          const render = (file: StylelintResult, warning: StylelintWarning): string =>
            `${file.source ?? "<unknown file>"}:${String(warning.line)}:${String(warning.column)} [${warning.rule}]: ${warning.text}`

          const errorDetails = results.flatMap((file: StylelintResult): string[] =>
            file.warnings
              .filter((warning: StylelintWarning) => warning.severity === "error")
              .map((warning: StylelintWarning) => render(file, warning)),
          )

          const warningDetails = results.flatMap((file: StylelintResult): string[] =>
            file.warnings
              .filter((warning: StylelintWarning) => warning.severity === "warning")
              .map((warning: StylelintWarning) => render(file, warning)),
          )

          return errorWarningPassPolicy("stylelint", errorDetails, warningDetails)
        },
      ),
    },
    guideFix("presets"),
  )
}
