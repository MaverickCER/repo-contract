import type { CheckDefinitionConfig } from "../types.js"
import { ownOptions, checkPaths, shownValue } from "./rules/option-checks.js"
import { evaluateAdrReport, isAdrReport } from "./rules/adr-governance-evidence.js"
import { requiringExit } from "./shared/tool-run.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { ownFields } from "../parsing/own-fields.js"

/** Options accepted by {@link createAdrGovernanceCheck}. */
export interface AdrGovernanceOptions {
  /**
   * Path prefixes whose change needs an ADR, relative to the repository root, each ending in `/`.
   * @defaultValue `["src/"]`
   */
  readonly governed?: readonly string[]
  /**
   * The folder that holds the ADRs, as files named `NNNN-title.md`. No trailing slash.
   * @defaultValue `"docs/decisions"`
   */
  readonly adrDir?: string
  /**
   * The ref the branch is compared with. A ref that does not resolve reads as no change.
   * @defaultValue `"origin/main"`
   */
  readonly base?: string
}

/**
 * Architectural-change traceability. A branch that changes a governed path must touch the ADR
 * folder or cite an ADR that exists (`ADR 0007`) in one of its commit messages. A number that
 * names no file never satisfies the check. A file moved out of a governed path still counts as a
 * change to it. Passes when nothing governed changed. Needs `git` on the path and the base ref
 * fetched.
 * The scan runs as `repo-contract adr-governance`, the command this package installs.
 * @param options - configuration for this check; see {@link AdrGovernanceOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when an option is malformed.
 * @example
 * ```ts
 * import { createAdrGovernanceCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   "adr-governance": createAdrGovernanceCheck({ governed: ["src/engine/"], adrDir: "specs/decisions" }),
 * }
 * ```
 * @beta
 */
export function createAdrGovernanceCheck(
  options: AdrGovernanceOptions = {},
): CheckDefinitionConfig {
  options = ownOptions("createAdrGovernanceCheck", options)
  const { governed = ["src/"], adrDir = "docs/decisions", base = "origin/main" } = options

  if (!Array.isArray(governed) || governed.length === 0) {
    throw new RangeError(
      `createAdrGovernanceCheck: governed must be a list of path prefixes, got ${shownValue(governed)}.`,
    )
  }
  checkPaths("createAdrGovernanceCheck", {
    adrDir,
    base,
    ...Object.fromEntries(governed.map((prefix, index) => [`governed[${String(index)}]`, prefix])),
  })

  return {
    run: ["repo-contract", "adr-governance", base, JSON.stringify(governed), adrDir],
    output: { format: "json" },
    policy: requiringExit("The ADR scan", [0], ({ result }) => {
      const terminated = checkTerminatedAbnormally(result, "The ADR scan")
      if (terminated) return terminated

      const value: unknown =
        result.output?.success === true ? ownFields(result.output.value) : undefined
      if (!isAdrReport(value)) {
        return {
          outcome: "fail",
          rationale:
            "The ADR scan did not print a valid JSON report. Check that git is installed, then run it again.",
          fix: { docs: "https://adr.github.io/" },
        }
      }
      return evaluateAdrReport(value, governed, adrDir)
    }),
  }
}
