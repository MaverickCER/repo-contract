// Writes a contract run's Markdown summary: in full to reports/contract-summary.md, which CI uploads as the
// `contract-summary` artifact, and, in GitHub Actions, appended to the step summary, capped by the renderer below
// GitHub's 1,048,576-byte limit, over which GitHub shows none of it; each cut then names the artifact as where the
// rest is. Checks never see GITHUB_STEP_SUMMARY (contract-env.mjs), so this is the step's only summary.
import { appendFile, mkdir, writeFile } from "node:fs/promises"
import path from "node:path"

/** Where a capped step summary says the whole summary is. */
export const FULL_TEXT_AT = "this run's `contract-summary` artifact (reports/contract-summary.md)"

/**
 * Writes the full summary file and, when `stepSummary` names a file, appends the capped summary to it. A failure to
 * write is reported through `onProblem`, never thrown.
 * @param {object} input - what to write and where.
 * @param {unknown} input.evidence - the run's evidence.
 * @param {unknown} input.verdict - the run's verdict.
 * @param {string} input.root - the repository root; the full file goes to `reports/contract-summary.md` under it.
 * @param {string | undefined} input.stepSummary - the step summary file (GITHUB_STEP_SUMMARY), if any.
 * @param {(verdict: unknown, evidence: unknown, options: { maxBytes?: number, fullTextAt?: string }) => string} input.render -
 *   renderMarkdownSummary.
 * @param {(message: string) => void} input.onProblem - told about a failed write.
 * @returns {Promise<void>}
 */
export async function writeContractSummary({
  evidence,
  verdict,
  root,
  stepSummary,
  render,
  onProblem,
}) {
  try {
    const full = render(verdict, evidence, { maxBytes: Number.POSITIVE_INFINITY })
    const directory = path.join(root, "reports")
    await mkdir(directory, { recursive: true })
    await writeFile(path.join(directory, "contract-summary.md"), full, "utf8")
    if (!stepSummary) return
    await appendFile(stepSummary, render(verdict, evidence, { fullTextAt: FULL_TEXT_AT }), "utf8")
  } catch (error) {
    onProblem(`Could not write the contract summary: ${String(error)}\n`)
  }
}
