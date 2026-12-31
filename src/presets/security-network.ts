import type { CheckDefinitionConfig } from "../types.js"
import { checkInsideRepository, ownOptions, shownValue } from "./rules/option-checks.js"
import {
  evaluateNetworkEvidence,
  isNetworkScanEvidence,
} from "./rules/security-network-evidence.js"
import { exitCodeFailRationale } from "./shared/exit-code-fail-rationale.js"
import { requiringExit } from "./shared/tool-run.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"
import { ownFields } from "../parsing/own-fields.js"

/** Options accepted by {@link createSecurityNetworkCheck}. */
export interface SecurityNetworkOptions {
  /**
   * The folders to scan, relative to the working directory, each inside the repository. List the
   * folders that ship: code in the others may use the network without a record.
   * @defaultValue `["src"]`
   */
  readonly sources?: readonly string[]
  /**
   * The exception registry, relative to the working directory. The scan adds a blank record for
   * each new finding.
   * @defaultValue `".repo-contract/exceptions/security-network.json"`
   */
  readonly registry?: string
}

/**
 * Reports network capability in shipped source. It reads each source file with the TypeScript
 * compiler of your project and flags imports of Node network modules and of well-known HTTP
 * client packages, calls to `fetch`, `WebSocket` and `EventSource`, `createRequire`, and module
 * specifiers it cannot read. A finding passes only when the exception registry holds a complete
 * record for it. A record whose finding is gone fails as stale, and a scan that reads no file
 * fails. The preset runs `repo-contract security-network`, so the project needs `typescript` 6 or
 * earlier installed. The scan runs no code and uses no network.
 * @param options - configuration for this check; see {@link SecurityNetworkOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when `sources` is empty or an option is not a path inside the repository.
 * @example
 * ```ts
 * import { createSecurityNetworkCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   "security-network": createSecurityNetworkCheck({ sources: ["src", "bin"] }),
 * }
 * ```
 * @beta
 */
export function createSecurityNetworkCheck(
  options: SecurityNetworkOptions = {},
): CheckDefinitionConfig {
  options = ownOptions("createSecurityNetworkCheck", options)
  const { sources = ["src"], registry = ".repo-contract/exceptions/security-network.json" } =
    options

  if (!Array.isArray(sources) || sources.length === 0) {
    throw new RangeError(
      `createSecurityNetworkCheck: sources must be a list of folders, got ${shownValue(sources)}.`,
    )
  }
  checkInsideRepository("createSecurityNetworkCheck", {
    registry,
    ...Object.fromEntries(sources.map((source, index) => [`sources[${String(index)}]`, source])),
  })

  // Array.isArray narrows to any[]; the checks above made it a list of folder names.
  const folders: readonly string[] = sources
  return withFixOnFail(
    {
      run: [
        "repo-contract",
        "security-network",
        ...folders.flatMap((source) => ["--source", source]),
        "--registry",
        registry,
      ],
      output: { format: "json" },
      // The scan exits 0 after a finished run, findings or not; any other exit fails, even beside clean JSON.
      policy: requiringExit("The network scan", [0], ({ result }) => {
        const terminated = checkTerminatedAbnormally(result, "The network scan")
        if (terminated) return terminated

        const value: unknown =
          result.output?.success === true ? ownFields(result.output.value) : undefined
        if (!isNetworkScanEvidence(value)) {
          return {
            outcome: "fail",
            rationale: exitCodeFailRationale(
              result,
              "The network scan did not print valid JSON evidence. Run `repo-contract security-network` and read its error. It needs typescript 6 or earlier installed",
            ),
          }
        }
        return evaluateNetworkEvidence(value, sources)
      }),
    },
    guideFix("report-network-capability-in-shipped-source"),
  )
}
