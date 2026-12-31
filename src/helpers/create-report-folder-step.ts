import { access, mkdir } from "node:fs/promises"
import path from "node:path"

/**
 * Makes a check's `prepare` step that creates the folder its tool writes a report into. Many tools do not create it,
 * so without this the check fails on a fresh clone, where an ignored `reports/` does not exist yet.
 *
 * The step never rejects. When the folder cannot be created, the tool cannot write its report either, and its own
 * message says why. A `cwd` that does not exist stays missing, so the check still fails and names it.
 * @param reportFile - The report's path, relative to the check's `cwd`.
 * @returns the step to give a check as `prepare`.
 * @example
 * ```ts
 * import { createReportFolderStep } from "repo-contract/helpers"
 * import type { CheckDefinitionConfig } from "repo-contract"
 *
 * export const myTool: CheckDefinitionConfig = {
 *   run: ["my-tool", "--output", "reports/my-tool.json"],
 *   prepare: createReportFolderStep("reports/my-tool.json"),
 *   policy: ({ result }) => ({
 *     outcome: result.exitCode === 0 ? "pass" : "fail",
 *     rationale: `my-tool exited ${String(result.exitCode)}.`,
 *   }),
 * }
 * ```
 * @beta
 */
export function createReportFolderStep(
  reportFile: string,
): (context: { readonly cwd: string | undefined }) => Promise<void> {
  return async ({ cwd = "." }) => {
    try {
      await access(cwd)
      await mkdir(path.dirname(path.resolve(cwd, reportFile)), { recursive: true })
    } catch {
      // Left to the tool, as above.
    }
  }
}
