import type { CheckDefinitionConfig } from "../types.js"
import { checkBoolean, ownOptions } from "./rules/option-checks.js"
import { scriptFindingsPolicy } from "./shared/script-findings.js"

/** Options accepted by {@link createCodeownersCheck}. */
export interface CodeownersOptions {
  /**
   * When `true`, every file `git ls-files` lists must match a rule that names an owner.
   * @defaultValue `false`
   */
  readonly requireCoverage?: boolean
}

/**
 * Checks the CODEOWNERS file against GitHub's documented syntax: it reads `.github/CODEOWNERS`,
 * then `CODEOWNERS`, then `docs/CODEOWNERS`, and fails on a pattern GitHub does not support (`!`
 * negation, `[ ]` ranges, `\#` escapes) and on an owner that is not `@user`, `@org/team` or an
 * email address. With `requireCoverage`, it also fails for every tracked file (`git ls-files`)
 * that no rule gives an owner; the last matching rule wins, as on GitHub. This cannot tell
 * whether an owner exists on GitHub or has write access.
 * The scan runs as `repo-contract codeowners`, the command this package installs.
 * @param options - configuration for this check; see {@link CodeownersOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when `requireCoverage` is not `true` or `false`.
 * @example
 * ```ts
 * import { createCodeownersCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   codeowners: createCodeownersCheck({ requireCoverage: true }),
 * }
 * ```
 * @beta
 */
export function createCodeownersCheck(options: CodeownersOptions = {}): CheckDefinitionConfig {
  options = ownOptions("createCodeownersCheck", options)
  const { requireCoverage = false } = options
  checkBoolean("createCodeownersCheck", "requireCoverage", options.requireCoverage)

  return {
    run: ["repo-contract", "codeowners", JSON.stringify({ requireCoverage })],
    output: { format: "json" },
    policy: scriptFindingsPolicy(
      "The CODEOWNERS check",
      (count) => `${String(count)} CODEOWNERS problem(s):`,
      {
        docs: "https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners",
      },
    ),
  }
}
