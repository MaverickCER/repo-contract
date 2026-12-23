import type { CheckSchema, Evidence, PolicyResult, Verdict } from "../types.js"

/**
 * Options for {@link renderMarkdownSummary}.
 * @public
 */
export interface RenderMarkdownSummaryOptions {
  /**
   * Heading text; defaults to `"Contract"`.
   * @defaultValue `"Contract"`
   */
  readonly title?: string
  /**
   * How many of the slowest checks to list when `evidence` is given; defaults to 5.
   * @defaultValue `5`
   */
  readonly slowest?: number
}

const ORDER = ["fail", "warn", "pass"] as const
const HEADINGS = { fail: "Failed", warn: "Warnings", pass: "Passed" } as const

/**
 * The first line of a rationale, which is the part a summary row needs. A carriage return ends a
 * line in Markdown as a line feed does, so either one ends it here.
 * @param text - A rationale.
 * @returns Everything before its first line feed or carriage return.
 */
function firstLine(text: string): string {
  // Everything up to the first line ending; the appended one makes a single line end the same way.
  return text.slice(0, `${text}\n`.search(/[\r\n]/))
}

/**
 * A rationale's first line as a Markdown code span, so text a check printed shows as written. A
 * check's output can quote a pull request: a file name, a commit message, a lint message. In a code
 * span its HTML, links, emphasis and mentions stay plain text. The backtick run is longer than any
 * run inside the text, and a space pads text that starts or ends with a backtick or with a space,
 * because Markdown strips one such space from each end.
 * @param text - One line of text.
 * @returns The code span, or the empty string for empty text.
 */
function codeSpan(text: string): string {
  if (text === "") return ""
  const longestRun = Array.from(text.matchAll(/`+/g), (match) => match[0].length + 1)
  const ticks = "`".repeat(Math.max(1, ...longestRun))
  const pad = /^[` ]|[` ]$/.test(text) ? " " : ""
  return `${ticks}${pad}${text}${pad}${ticks}`
}

/**
 * A docs link from a policy's `fix`. Only an `https:` URL with no space or angle bracket becomes a
 * Markdown autolink. Anything else, such as a relative path or a `javascript:` URL, shows as a code
 * span, so a policy cannot add markup or an unsafe link to the summary.
 * @param docs - The `fix.docs` text, one line.
 * @returns The autolink or the code span.
 */
function docsLink(docs: string): string {
  return /^https:\/\/[^\s<>]+$/.test(docs) ? `<${docs}>` : codeSpan(docs)
}

/**
 * A code fence that a rationale cannot close early. It is at least three backticks, and longer than
 * any run of backticks inside the text. A rationale that itself contains a fence stays inside it.
 * @param text - The rationale that goes inside the fence.
 * @returns The backtick run to open and close the fence with.
 */
function fenceFor(text: string): string {
  const longestRun = Array.from(text.matchAll(/`+/g), (match) => match[0].length + 1)
  return "`".repeat(Math.max(3, ...longestRun))
}

/**
 * Renders a run's verdict (and, if given, its evidence) as GitHub-flavored Markdown suitable for
 * `$GITHUB_STEP_SUMMARY`, a pull-request comment or a README badge page. Totals come first. Then
 * every failing check with its complete rationale in a code fence, so nothing needs re-running to
 * see why. Then every warning and passing check with the first line of its rationale as a code
 * span. Text a check printed therefore shows as written: its HTML, links and mentions are not
 * rendered. When the evidence is supplied, the slowest checks follow: the contract's cost. Pure: it
 * reads nothing and writes nothing.
 * @param verdict - The aggregated verdict of the run.
 * @param evidence - The run's evidence; optional, adds per-check timing.
 * @param options - Heading and list-length options.
 * @returns The Markdown document, ending in a newline.
 * @example
 * ```ts
 * import { appendFileSync } from "node:fs"
 * import { spawn } from "node:child_process"
 * import { defineRepoContract, renderMarkdownSummary, runRepoContract } from "repo-contract"
 * import { typecheck } from "repo-contract/presets"
 *
 * const config = defineRepoContract({ spawn, env: process.env, checks: { typecheck } })
 * const { evidence, verdict } = await runRepoContract(config)
 * const summary = process.env.GITHUB_STEP_SUMMARY
 * if (summary) appendFileSync(summary, renderMarkdownSummary(verdict, evidence))
 * ```
 * @public
 */
export function renderMarkdownSummary<TChecks extends CheckSchema>(
  verdict: Verdict<TChecks>,
  evidence?: Evidence<TChecks>,
  options: RenderMarkdownSummaryOptions = {},
): string {
  const entries = Object.entries<PolicyResult>(verdict.checks)
  const counts = { pass: 0, warn: 0, fail: 0 }
  for (const [, result] of entries) counts[result.outcome] += 1

  const lines = [
    `## ${options.title ?? "Contract"}: ${verdict.passed ? "passed" : "FAILED"}`,
    "",
    "| Outcome | Checks |",
    "| --- | ---: |",
    ...ORDER.map((outcome) => `| ${HEADINGS[outcome]} | ${String(counts[outcome])} |`),
    "",
  ]

  for (const outcome of ORDER) {
    const group = entries.filter(([, result]) => result.outcome === outcome)
    if (group.length === 0) continue
    lines.push(`### ${HEADINGS[outcome]}`, "")
    for (const [id, result] of group) {
      if (outcome === "fail") {
        const fence = fenceFor(result.rationale)
        lines.push(`#### ${id}`, "", `${fence}text`, result.rationale, fence, "")
        if (result.fix?.command !== undefined)
          lines.push(`Fix: ${codeSpan(result.fix.command)}`, "")
        if (result.fix?.docs !== undefined) lines.push(`Docs: ${docsLink(result.fix.docs)}`, "")
      } else {
        const fix =
          outcome === "warn" && result.fix?.command !== undefined
            ? ` Fix: ${codeSpan(result.fix.command)}`
            : ""
        lines.push(`- **${id}**: ${codeSpan(firstLine(result.rationale))}${fix}`)
      }
    }
    if (outcome !== "fail") lines.push("")
  }

  if (evidence !== undefined) {
    const timed = (Object.entries(evidence.checks) as [string, { readonly durationMs: number }][])
      .sort((a, b) => b[1].durationMs - a[1].durationMs)
      .slice(0, options.slowest ?? 5)
    if (timed.length > 0) {
      lines.push("### Slowest checks", "", "| Check | Time |", "| --- | ---: |")
      for (const [id, check] of timed)
        lines.push(`| ${id} | ${(check.durationMs / 1000).toFixed(1)}s |`)
      lines.push("", `Whole run: ${(evidence.durationMs / 1000).toFixed(1)}s.`, "")
    }
  }

  return lines.join("\n")
}

/**
 * Serializes a run for storage: stable, indented JSON with a trailing newline, one document per
 * file, matching the published `Evidence` and `Verdict` JSON Schemas (`repo-contract/schema`). The
 * caller decides where to write them; this package never touches the filesystem.
 * JSON has no `bigint`. A `bigint` anywhere in the run (for example in a check's transformed
 * output) is written as its decimal string, so serialization never throws.
 * @param run - The result of `runRepoContract`.
 * @param run.evidence - The run's evidence.
 * @param run.verdict - The run's verdict.
 * @returns The two documents as strings.
 * @example
 * ```ts
 * import { writeFileSync } from "node:fs"
 * import { spawn } from "node:child_process"
 * import { defineRepoContract, runRepoContract, serializeRun } from "repo-contract"
 * import { typecheck } from "repo-contract/presets"
 *
 * const config = defineRepoContract({ spawn, env: process.env, checks: { typecheck } })
 * const files = serializeRun(await runRepoContract(config))
 * writeFileSync("reports/evidence.json", files.evidence)
 * writeFileSync("reports/verdict.json", files.verdict)
 * ```
 * @public
 */
export function serializeRun<TChecks extends CheckSchema>(run: {
  readonly evidence: Evidence<TChecks>
  readonly verdict: Verdict<TChecks>
}): { readonly evidence: string; readonly verdict: string } {
  const toJson = (value: unknown): string =>
    `${JSON.stringify(value, (_key, item: unknown) => (typeof item === "bigint" ? item.toString() : item), 2)}\n`
  return { evidence: toJson(run.evidence), verdict: toJson(run.verdict) }
}
