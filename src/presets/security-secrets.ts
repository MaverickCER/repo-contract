import { createReportFolderStep } from "../helpers/create-report-folder-step.js"
import { readCheckFile, statCheckFile } from "./shared/check-files.js"
import { combinedOutput } from "./shared/exit-code-fail-rationale.js"
import { requiringExit, staleReportFailure } from "./shared/tool-run.js"
import type { CheckDefinitionConfig, PolicyResult } from "../types.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { readJsonReport } from "./shared/read-json-report.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"

/** One finding as the verdict lists it: never the message, which can quote the secret. */
interface SecretFinding {
  readonly file: string
  /** `line:column`, with the column counted from 1, or `undefined` when the message names no start. */
  readonly position: string | undefined
  readonly ruleId: string | undefined
}

const INVALID_LEAD = "Secretlint produced invalid JSON report data"
const INVALID_REPORT = `${INVALID_LEAD}.`

/**
 * @param loc - a message's `loc`, untrusted. secretlint 13 writes `{ start: { line, column } }`,
 *   with the column counted from 0.
 * @returns `line:column` with the column counted from 1, or `undefined` when there is no start.
 */
function startOf(loc: unknown): string | undefined {
  const start = getIsObject(loc) ? loc.start : undefined
  if (!getIsObject(start)) return undefined
  const { line, column } = start
  if (typeof line !== "number" || typeof column !== "number") return undefined
  return `${String(line)}:${String(column + 1)}`
}

/**
 * Reads the findings out of secretlint's JSON report. An entry it cannot read fails the check:
 * a secret scan never passes because part of its report was unreadable.
 * @param results - the report's entries, untrusted.
 * @returns every finding, or the rationale naming the first entry that is not well formed.
 */
function readFindings(results: readonly unknown[]): readonly SecretFinding[] | string {
  const findings: SecretFinding[] = []
  for (const [index, entry] of results.entries()) {
    const at = `${INVALID_LEAD}: results[${String(index)}]`
    if (!getIsObject(entry)) return `${at} is not an object.`
    const { filePath, messages } = entry
    if (typeof filePath !== "string") return `${at}.filePath is not a path.`
    if (!Array.isArray(messages)) return `${at}.messages is not a list.`
    const listed: readonly unknown[] = messages
    for (const [number, message] of listed.entries()) {
      if (!getIsObject(message)) return `${at}.messages[${String(number)}] is not an object.`
      const { ruleId } = message
      findings.push({
        file: filePath,
        position: startOf(message.loc),
        ruleId: typeof ruleId === "string" && ruleId !== "" ? ruleId : undefined,
      })
    }
  }
  return findings
}

/**
 * Why the report is missing. secretlint fails with ENOENT when reports/ is absent, which the check's `prepare`
 * prevents unless the folder cannot be created; that case gets its own fix.
 * @param result - The secretlint run's evidence.
 * @returns The rationale for a report that could not be read.
 */
function missingReportRationale(result: Parameters<typeof combinedOutput>[0]): string {
  const output = combinedOutput(result)
  return output.includes("ENOENT") && output.includes("reports/secretlint.json")
    ? "Secretlint could not write reports/secretlint.json because the reports/ folder could not be created. Check that nothing else is named reports and that the folder is writable, then run the contract again."
    : "Secretlint did not produce its expected JSON report."
}

// Secret values are deliberately excluded from the policy output. The
// location and rule identify the remediation target without turning the
// contract result itself into another secret-disclosure channel. Requires
// the consumer's secretlint config (secretlint has no built-in rules).
/**
 * Secret-leak scanning via secretlint.
 * @returns a new check definition on every call, so a config can spread it and override any field.
 * @beta
 * @example
 * ```ts
 * import { spawn } from "node:child_process"
 * import { defineRepoContract } from "repo-contract"
 * import { createSecuritySecretsCheck } from "repo-contract/presets"
 *
 * export default defineRepoContract({ spawn, env: process.env, checks: { "security-secrets": createSecuritySecretsCheck() } })
 * ```
 */
export function createSecuritySecretsCheck(): CheckDefinitionConfig {
  return withFixOnFail(
    {
      run: ["secretlint", "--format", "json", "--output", "reports/secretlint.json", "**/*"],
      // secretlint does not create the folder of its --output path.
      prepare: createReportFolderStep("reports/secretlint.json"),
      policy: requiringExit("Secretlint", [0], async ({ result }): Promise<PolicyResult> => {
        const missing = checkDependencyInstalled(result, "secretlint")
        if (missing) return missing

        const terminated = checkTerminatedAbnormally(result, "Secretlint")
        if (terminated) return terminated

        const stale = await staleReportFailure(
          () => statCheckFile(result, "reports/secretlint.json"),
          result,
          "Secretlint",
          "reports/secretlint.json",
        )
        if (stale) return stale

        const parsed = await readJsonReport(
          // Provably equivalent, not a coverage gap: see the identical
          // comment in src/presets/duplication.ts for why.
          () => readCheckFile(result, "reports/secretlint.json"),
          missingReportRationale(result),
          "Secretlint produced invalid JSON evidence.",
        )
        if (!parsed.ok) return parsed.result

        // The parsed report is unchecked. Valid JSON that isn't an array fails cleanly instead of
        // throwing out of the policy.
        if (!Array.isArray(parsed.value)) {
          return { outcome: "fail", rationale: INVALID_REPORT }
        }
        const findings = readFindings(parsed.value)
        if (typeof findings === "string") return { outcome: "fail", rationale: findings }

        if (findings.length === 0) {
          return { outcome: "pass", rationale: "Secretlint found 0 potential secrets." }
        }

        const details = findings.map((finding) => {
          const at = finding.position === undefined ? "" : `:${finding.position}`
          const rule = finding.ruleId === undefined ? "" : ` [${finding.ruleId}]`
          return `${finding.file}${at}${rule}`
        })

        return {
          outcome: "fail",
          rationale: [
            `Secretlint found ${String(findings.length)} potential secret(s):`,
            ...details.map((detail: string) => `- ${detail}`),
            "Potential secret values are intentionally omitted. Remove the secret, replace it with an appropriate secret-management mechanism, and rotate any credential that may already have been exposed.",
          ].join("\n"),
        }
      }),
    },
    guideFix("presets"),
  )
}
