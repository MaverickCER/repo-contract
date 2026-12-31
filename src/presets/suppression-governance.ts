import type { CheckDefinitionConfig } from "../types.js"
import { checkInsideRepository, ownOptions, shownValue } from "./rules/option-checks.js"
import {
  evaluateSuppressionEvidence,
  isSuppressionEvidence,
  suppressionPolicy,
} from "./rules/suppression-governance-evidence.js"
import type { SuppressionPolicyConfig } from "./rules/suppression-governance-evidence.js"
import { exitCodeFailRationale } from "./shared/exit-code-fail-rationale.js"
import { requiringExit } from "./shared/tool-run.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"

export type {
  SuppressionPolicy,
  SuppressionPolicyConfig,
  SuppressionRequirement,
} from "./rules/suppression-governance-evidence.js"
import { ownFields } from "../parsing/own-fields.js"

/** Options accepted by {@link createSuppressionGovernanceCheck}. */
export interface SuppressionGovernanceOptions {
  /**
   * The folders to scan, relative to the working directory, each inside the repository. `"."` is
   * the whole project, without `node_modules`, `dist`, `coverage`, `reports`, `.git`,
   * `.stryker-tmp`, `.repo-contract`, `.changeset` and any folder named `fixtures`.
   * @defaultValue `["."]`
   */
  readonly sources?: readonly string[]
  /**
   * The exception registry, relative to the working directory. The scan adds a blank record for
   * each new suppression.
   * @defaultValue `".repo-contract/exceptions/disable-comments.json"`
   */
  readonly registry?: string
  /**
   * What each tool's suppressions need, by tool (`eslint`, `typescript`, `coverage`, `stryker`)
   * and then by rule. A rule is `forbidden`, `allowed`, or an `exception` that names the record
   * fields it requires. A rule it does not name takes the tool's `default`.
   * @defaultValue forbids `@ts-ignore`, `@ts-nocheck`, `*-ignore-file`, Stryker `all` and
   * `security/*` ESLint rules, and asks every other suppression for a `justification`, a
   * `category` and a `verificationMethod`.
   */
  readonly policy?: SuppressionPolicyConfig
}

/**
 * Governs suppression comments. It finds every `eslint-disable`, `@ts-ignore`,
 * `@ts-expect-error`, `@ts-nocheck`, `prettier-ignore`, `v8`, `c8` and `istanbul ignore`, and
 * Stryker `disable` comment with the TypeScript scanner of your project, never with ESLint. Each
 * needs a record in the exception registry that meets the policy. A forbidden suppression fails
 * whatever its record says. A record whose comment is gone fails as stale, and a comment that
 * moved to another line needs its record carried over. The preset runs
 * `repo-contract suppression-governance`, so the project needs `typescript` 6 or earlier installed.
 * @param options - configuration for this check; see {@link SuppressionGovernanceOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when `sources` is empty, a path is not inside the repository, or `policy` is not an object.
 * @example
 * ```ts
 * import { createSuppressionGovernanceCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   "suppression-governance": createSuppressionGovernanceCheck({ sources: ["src", "test"] }),
 * }
 * ```
 * @beta
 */
export function createSuppressionGovernanceCheck(
  options: SuppressionGovernanceOptions = {},
): CheckDefinitionConfig {
  options = ownOptions("createSuppressionGovernanceCheck", options)
  const {
    sources = ["."],
    registry = ".repo-contract/exceptions/disable-comments.json",
    policy = suppressionPolicy,
  } = options

  if (!Array.isArray(sources) || sources.length === 0) {
    throw new RangeError(
      `createSuppressionGovernanceCheck: sources must be a list of folders, got ${shownValue(sources)}.`,
    )
  }
  checkInsideRepository("createSuppressionGovernanceCheck", {
    registry,
    ...Object.fromEntries(sources.map((source, index) => [`sources[${String(index)}]`, source])),
  })
  const policyShape: unknown = policy
  if (typeof policyShape !== "object" || policyShape === null || Array.isArray(policyShape)) {
    throw new RangeError(
      `createSuppressionGovernanceCheck: policy must be an object of tools, got ${shownValue(policy)}.`,
    )
  }

  // Array.isArray narrows to any[]; the checks above made it a list of folder names.
  const folders: readonly string[] = sources
  return withFixOnFail(
    {
      run: [
        "repo-contract",
        "suppression-governance",
        ...folders.flatMap((source) => ["--source", source]),
        "--registry",
        registry,
      ],
      output: { format: "json" },
      // The scan exits 0 after a finished run, findings or not; any other exit fails, even beside clean JSON.
      policy: requiringExit("The suppression scan", [0], ({ result }) => {
        const terminated = checkTerminatedAbnormally(result, "The suppression scan")
        if (terminated) return terminated

        const value: unknown =
          result.output?.success === true ? ownFields(result.output.value) : undefined
        if (!isSuppressionEvidence(value)) {
          return {
            outcome: "fail",
            rationale: exitCodeFailRationale(
              result,
              "The suppression scan did not print valid JSON evidence. Run `repo-contract suppression-governance` and read its error. It needs typescript 6 or earlier installed",
            ),
          }
        }
        return evaluateSuppressionEvidence(value, policy)
      }),
    },
    guideFix("govern-suppression-comments"),
  )
}
