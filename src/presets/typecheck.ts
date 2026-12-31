import type { CheckDefinitionConfig } from "../types.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { exitCodeFailRationale } from "./shared/exit-code-fail-rationale.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"

/**
 * Type checking via `tsc --noEmit`.
 * @returns a new check definition on every call, so a config can spread it and override any field.
 * @beta
 * @example
 * ```ts
 * import { spawn } from "node:child_process"
 * import { defineRepoContract } from "repo-contract"
 * import { createTypecheckCheck } from "repo-contract/presets"
 *
 * export default defineRepoContract({ spawn, env: process.env, checks: { typecheck: createTypecheckCheck() } })
 * ```
 */
export function createTypecheckCheck(): CheckDefinitionConfig {
  return withFixOnFail(
    {
      run: ["tsc", "--noEmit", "-p", "tsconfig.json"],
      policy: ({ result }) => {
        const missing = checkDependencyInstalled(result, "typescript")
        if (missing) return missing

        const terminated = checkTerminatedAbnormally(result, "TypeScript")
        if (terminated) return terminated

        if (result.exitCode === 0) {
          return { outcome: "pass", rationale: "tsc reported no type errors." }
        }

        return {
          outcome: "fail",
          rationale: exitCodeFailRationale(result, "TypeScript reported type errors"),
        }
      },
    },
    guideFix("presets"),
  )
}
