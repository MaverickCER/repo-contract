import type { CheckSchema, Evidence, Verdict } from "../types.js"
import { renderAnnotations } from "./render-annotations.js"
import { renderBadge } from "./render-badge.js"
import { renderCtrf } from "./render-ctrf.js"
import { renderJunit } from "./render-junit.js"
import { renderSarif } from "./render-sarif.js"
import { renderMarkdownSummary, serializeRun } from "./render-summary.js"
import { ownFields } from "../parsing/own-fields.js"

/**
 * The formats {@link renderReport} writes, in the order its error message lists them. `badge` stays last.
 * @public
 * @example
 * ```ts
 * import { REPORT_FORMATS, type ReportFormat } from "repo-contract"
 *
 * const isFormat = (value: string): value is ReportFormat =>
 *   (REPORT_FORMATS as readonly string[]).includes(value)
 * ```
 */
export const REPORT_FORMATS = [
  "json",
  "markdown",
  "sarif",
  "junit",
  "ctrf",
  "annotations",
  "badge",
] as const

/**
 * One of the {@link REPORT_FORMATS}.
 * @public
 */
export type ReportFormat = (typeof REPORT_FORMATS)[number]

/**
 * Options for {@link renderReport}.
 * @public
 */
export interface RenderReportOptions {
  /** The repository-relative file that SARIF results point at, such as your config file. */
  readonly location: string
  /**
   * The repo-contract version, recorded by SARIF and CTRF. Absent by default, and then left out.
   * @defaultValue `undefined`
   */
  readonly toolVersion?: string
  /**
   * The repository root as an absolute path, so `annotations` and `sarif` can place a rationale's absolute file
   * paths. Absent by default; see `RenderAnnotationsOptions.root`.
   * @defaultValue `undefined`
   */
  readonly root?: string
}

/**
 * Writes a run in one of the {@link REPORT_FORMATS}, by name, so a runner can take the format from its command line.
 * `json` is the evidence and verdict documents together, as the generated runner's `--json` prints them; each other
 * format is what its own writer returns. The function writes no file.
 * @example
 * ```ts
 * import { writeFileSync } from "node:fs"
 * import { renderReport, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * const run = await runRepoContract(config)
 * writeFileSync("contract.sarif", renderReport(run, "sarif", { location: "repo-contract.config.mts" }))
 * ```
 * @param run - The run, as `runRepoContract` returns it.
 * @param run.evidence - The run's evidence, which `json`, `markdown`, `junit` and `ctrf` read.
 * @param run.verdict - The run's verdict, which every format reads.
 * @param format - The format's name, such as `"sarif"`.
 * @param options - Where results point, and the tool version.
 * @returns The report as text.
 * @throws {TypeError} When `format` is not one of the {@link REPORT_FORMATS}, or the chosen writer refuses an option.
 * @public
 */
export function renderReport<TChecks extends CheckSchema>(
  run: { readonly evidence: Evidence<TChecks>; readonly verdict: Verdict<TChecks> },
  format: string,
  options: RenderReportOptions,
): string {
  options = ownFields(options)
  const { evidence, verdict } = run
  const { location, toolVersion, root } = options
  switch (format) {
    case "json": {
      const documents = serializeRun(run)
      return `{ "evidence": ${documents.evidence.trim()}, "verdict": ${documents.verdict.trim()} }\n`
    }
    case "markdown":
      return renderMarkdownSummary(verdict, evidence)
    case "sarif":
      return renderSarif(verdict, { location, toolVersion, root })
    case "junit":
      return renderJunit(verdict, evidence)
    case "ctrf":
      return renderCtrf(verdict, evidence, { toolVersion })
    case "annotations":
      return renderAnnotations(verdict, { root })
    case "badge":
      return renderBadge(verdict)
    default:
      throw new TypeError(
        `renderReport: format must be one of ${REPORT_FORMATS.slice(0, -1).join(", ")} or badge, got ${JSON.stringify(format)}.`,
      )
  }
}
