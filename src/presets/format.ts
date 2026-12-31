import type { CheckDefinitionConfig } from "../types.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { exitCodeFailRationale } from "./shared/exit-code-fail-rationale.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"

/**
 * Code formatting via Prettier, applied in place.
 * @returns a new check definition on every call, so a config can spread it and override any field.
 * @beta
 * @example
 * ```ts
 * import { spawn } from "node:child_process"
 * import { defineRepoContract } from "repo-contract"
 * import { createFormatCheck } from "repo-contract/presets"
 *
 * export default defineRepoContract({ spawn, env: process.env, checks: { format: createFormatCheck() } })
 * ```
 */
export function createFormatCheck(): CheckDefinitionConfig {
  return withFixOnFail(
    {
      run: ["prettier", "--write", "."],
      policy: ({ result }) => {
        const missing = checkDependencyInstalled(result, "prettier")
        if (missing) return missing

        const terminated = checkTerminatedAbnormally(result, "Prettier")
        if (terminated) return terminated

        if (result.exitCode === 0) {
          return { outcome: "pass", rationale: "Prettier reported no formatting failures." }
        }

        return {
          outcome: "fail",
          rationale: exitCodeFailRationale(result, "Prettier reported formatting failures"),
        }
      },
    },
    guideFix("presets"),
  )
}
