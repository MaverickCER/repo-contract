import type { CheckSchema, Evidence, PolicyResult, Verdict } from "../types.js"
import { getShownOutcome } from "./format-common.js"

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
  /**
   * The most UTF-8 bytes the summary may take. A longer summary is shortened: each check's text is
   * cut to an equal share, and if that is not enough the list stops at a whole line. Either way it
   * ends with a note saying so, and every code fence it opens is closed. `Infinity` turns the cap
   * off. Must be a whole number of at least 1024, or `Infinity`.
   * @defaultValue {@link DEFAULT_SUMMARY_MAX_BYTES}
   */
  readonly maxBytes?: number
  /**
   * Where the whole summary is, such as `"reports/contract-summary.md"`, for a summary that is shortened. Each cut
   * mark and the closing note then name it, so a reader always knows where the rest is. One line of text. Without
   * it the marks point to the run's evidence.
   * @defaultValue `undefined`: the marks point to the run's evidence
   */
  readonly fullTextAt?: string
}

/**
 * The default {@link RenderMarkdownSummaryOptions.maxBytes}: 1,000,000 bytes. GitHub's runner
 * refuses a step summary larger than 1,048,576 bytes (`AttachmentSizeLimit = 1024 * 1024` in
 * actions/runner, src/Runner.Worker/FileCommandManager.cs) and then shows none of it. The default
 * stays 48,576 bytes under that, so the same step can still add a few lines of its own.
 * @public
 */
export const DEFAULT_SUMMARY_MAX_BYTES = 1_000_000

/** The smallest cap allowed: room for the heading, the totals and the note that says it was cut. */
const MIN_SUMMARY_MAX_BYTES = 1024

const encoder = new TextEncoder()

/**
 * @param text - Any text.
 * @returns Its length in UTF-8 bytes, the unit GitHub's limit counts.
 */
function sizeOf(text: string): number {
  return encoder.encode(text).length
}

/**
 * The longest start of a text that fits in a number of UTF-8 bytes, never splitting a character.
 * @param text - Any text.
 * @param bytes - The most bytes the result may take.
 * @returns The text itself when it fits, otherwise its longest start that does.
 */
function cutToBytes(text: string, bytes: number): string {
  // encodeInto stops before the first character that does not fit whole, and says how much it read.
  return text.slice(0, encoder.encodeInto(text, new Uint8Array(bytes)).read)
}

/**
 * @param maxBytes - The cap the summary was shortened to.
 * @param fullTextAt - Where the whole summary is, when the caller said.
 * @returns The last line of a shortened summary.
 */
function shortenedNote(maxBytes: number, fullTextAt: string | undefined): string {
  const where =
    fullTextAt === undefined
      ? "Each check's full rationale is in the run's evidence."
      : `The whole summary is in ${fullTextAt}.`
  return `_This summary was shortened to fit in ${String(maxBytes)} bytes. ${where}_`
}

/**
 * Stops a summary at the last whole line that leaves room for the note, closing a code fence left
 * open. The last resort when cutting each check's text to its share is not enough.
 * @param lines - The summary's lines.
 * @param maxBytes - The most UTF-8 bytes the result may take.
 * @param fullTextAt - Where the whole summary is, when the caller said.
 * @returns The shortened summary, ending in the note and a newline.
 */
function stopAtLine(
  lines: readonly string[],
  maxBytes: number,
  fullTextAt: string | undefined,
): string {
  const note = shortenedNote(maxBytes, fullTextAt)
  const kept: string[] = []
  let used = 0
  let fence: string | undefined
  for (const line of lines) {
    const next = fence === undefined ? /^`{3,}/.exec(line)?.[0] : line === fence ? undefined : fence
    // This line and its newline, the closing fence if one is still open, then a blank line, the note and a newline.
    const after = used + sizeOf(line) + 1
    if (after + (next === undefined ? 0 : sizeOf(next) + 1) + sizeOf(note) + 2 > maxBytes) break
    kept.push(line)
    used = after
    fence = next
  }
  if (fence !== undefined) kept.push(fence)
  return [...kept, "", note, ""].join("\n")
}

const ORDER = ["fail", "warn", "pass", "skip"] as const
const HEADINGS = { fail: "Failed", warn: "Warnings", pass: "Passed", skip: "Skipped" } as const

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
 * see why. Then every warning, passing and skipped check with the first line of its rationale as a code
 * span. Text a check printed therefore shows as written: its HTML, links and mentions are not
 * rendered. When the evidence is supplied, the slowest checks follow: the contract's cost. Pure: it
 * reads nothing and writes nothing.
 * @param verdict - The aggregated verdict of the run.
 * @param evidence - The run's evidence; optional, adds per-check timing.
 * @param options - Heading, list-length and size options.
 * @returns The Markdown document, ending in a newline, at most `options.maxBytes` UTF-8 bytes.
 * @throws {RangeError} When `options.maxBytes` is not a whole number of at least 1024, or
 *   `Infinity`, or when `options.fullTextAt` is not one line of text.
 * @example
 * ```ts
 * import { appendFileSync } from "node:fs"
 * import { spawn } from "node:child_process"
 * import { defineRepoContract, renderMarkdownSummary, runRepoContract } from "repo-contract"
 * import { createTypecheckCheck } from "repo-contract/presets"
 *
 * const config = defineRepoContract({ spawn, env: process.env, checks: { typecheck: createTypecheckCheck() } })
 * const { evidence, verdict } = await runRepoContract(config)
 * const summary = process.env.GITHUB_STEP_SUMMARY
 * if (summary) appendFileSync(summary, renderMarkdownSummary(verdict, evidence))
 * ```
 * @public
 * @remarks
 * Apart from refusing a bad `maxBytes`, it throws nothing of its own: it only formats the verdict
 * and evidence it is given.
 */
export function renderMarkdownSummary<TChecks extends CheckSchema>(
  verdict: Verdict<TChecks>,
  evidence?: Evidence<TChecks>,
  options: RenderMarkdownSummaryOptions = {},
): string {
  const maxBytes = options.maxBytes ?? DEFAULT_SUMMARY_MAX_BYTES
  if (
    maxBytes !== Number.POSITIVE_INFINITY &&
    !(Number.isInteger(maxBytes) && maxBytes >= MIN_SUMMARY_MAX_BYTES)
  ) {
    throw new RangeError(
      `maxBytes must be a whole number of at least ${String(MIN_SUMMARY_MAX_BYTES)}, or Infinity, not ${String(maxBytes)}.`,
    )
  }
  const { fullTextAt } = options
  if (
    fullTextAt !== undefined &&
    (typeof fullTextAt !== "string" || fullTextAt.trim() === "" || /[\r\n]/.test(fullTextAt))
  ) {
    throw new RangeError(
      `fullTextAt must be one line of text naming where the whole summary is, not ${JSON.stringify(fullTextAt)}.`,
    )
  }
  const lines = renderLines(verdict, evidence, options, undefined)
  const whole = lines.join("\n")
  if (sizeOf(whole) <= maxBytes) return whole
  // Each check's text gets an equal share of what is left once each has one byte, with the headings, tables, code
  // marks and note around it. Text full of backticks takes more: its marks grow with it, to three times its length.
  // So a share that overflows is halved, then halved again.
  const checkCount = Math.max(1, Object.keys(verdict.checks).length)
  const note = shortenedNote(maxBytes, fullTextAt)
  const cutTo = (bytes: number): string =>
    `${renderLines(verdict, evidence, options, bytes).join("\n")}${note}\n`
  const room = maxBytes - sizeOf(cutTo(1))
  if (room >= 0) {
    for (const divisor of [1, 2, 4]) {
      const cut = cutTo(1 + Math.floor(room / (checkCount * divisor)))
      if (sizeOf(cut) <= maxBytes) return cut
    }
  }
  return stopAtLine(lines, maxBytes, fullTextAt)
}

/**
 * The table of the checks that took longest, and the time of the whole run.
 * @param evidence - The run's evidence.
 * @param evidence.checks - Each check's evidence, by id.
 * @param evidence.durationMs - How long the run took.
 * @param count - The most checks to list.
 * @returns The lines, none when there is no check to list.
 */
function renderSlowest(
  evidence: {
    readonly checks: Readonly<Record<string, { readonly durationMs: number }>>
    readonly durationMs: number
  },
  count: number,
): string[] {
  const timed = Object.entries(evidence.checks)
    .sort((a, b) => b[1].durationMs - a[1].durationMs)
    .slice(0, count)
  if (timed.length === 0) return []
  return [
    "### Slowest checks",
    "",
    "| Check | Time |",
    "| --- | ---: |",
    ...timed.map(([id, check]) => `| ${id} | ${(check.durationMs / 1000).toFixed(1)}s |`),
    "",
    `Whole run: ${(evidence.durationMs / 1000).toFixed(1)}s.`,
    "",
  ]
}

/**
 * One failing check's heading, its whole text in a code fence, and how to fix it.
 * @param id - The check's id.
 * @param result - The check's result.
 * @param fullTextAt - Where the whole text is, or `undefined` for the evidence.
 * @param share - The most UTF-8 bytes of the text to keep, or `undefined` for all of it.
 * @returns The lines, the last one empty.
 */
function renderFailure(
  id: string,
  result: PolicyResult,
  fullTextAt: string | undefined,
  share: number | undefined,
): string[] {
  const kept = share === undefined ? result.rationale : cutToBytes(result.rationale, share)
  const restAt = fullTextAt ?? "the evidence"
  const text = kept === result.rationale ? kept : `${kept}\n[cut: the rest is in ${restAt}]`
  const fence = fenceFor(text)
  const lines = [`#### ${id}`, "", `${fence}text`, text, fence, ""]
  if (result.fix?.command !== undefined) lines.push(`Fix: ${codeSpan(result.fix.command)}`, "")
  if (result.fix?.docs !== undefined) lines.push(`Docs: ${docsLink(result.fix.docs)}`, "")
  return lines
}

/**
 * The summary's lines, each check's text whole or cut to a share of bytes.
 * @param verdict - The aggregated verdict of the run.
 * @param evidence - The run's evidence, if given.
 * @param options - Heading and list-length options.
 * @param share - The most UTF-8 bytes of each check's text to keep, or `undefined` for all of it.
 * @returns The lines, the last one empty so the joined summary ends in a newline.
 */
function renderLines<TChecks extends CheckSchema>(
  verdict: Verdict<TChecks>,
  evidence: Evidence<TChecks> | undefined,
  options: RenderMarkdownSummaryOptions,
  share: number | undefined,
): string[] {
  const entries = Object.entries<PolicyResult>(verdict.checks)
  const counts = { pass: 0, warn: 0, fail: 0, skip: 0 }
  for (const [, result] of entries) counts[getShownOutcome(result)] += 1

  const lines = [
    `## ${options.title ?? "Contract"}: ${verdict.passed ? "passed" : "FAILED"}`,
    "",
    "| Outcome | Checks |",
    "| --- | ---: |",
    // Most runs skip nothing, so that row appears only when one did.
    ...ORDER.filter((outcome) => outcome !== "skip" || counts.skip > 0).map(
      (outcome) => `| ${HEADINGS[outcome]} | ${String(counts[outcome])} |`,
    ),
    "",
  ]

  for (const outcome of ORDER) {
    const group = entries.filter(([, result]) => getShownOutcome(result) === outcome)
    if (group.length === 0) continue
    lines.push(`### ${HEADINGS[outcome]}`, "")
    for (const [id, result] of group) {
      if (outcome === "fail") {
        lines.push(...renderFailure(id, result, options.fullTextAt, share))
      } else {
        const fix =
          outcome === "warn" && result.fix?.command !== undefined
            ? ` Fix: ${codeSpan(result.fix.command)}`
            : ""
        const first = firstLine(result.rationale)
        const kept = share === undefined ? first : cutToBytes(first, share)
        const cut =
          kept === first
            ? ""
            : options.fullTextAt === undefined
              ? " (cut)"
              : ` (cut: the rest is in ${options.fullTextAt})`
        lines.push(`- **${id}**: ${codeSpan(kept)}${cut}${fix}`)
      }
    }
    if (outcome !== "fail") lines.push("")
  }

  return evidence === undefined
    ? lines
    : [...lines, ...renderSlowest(evidence, options.slowest ?? 5)]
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
 * import { createTypecheckCheck } from "repo-contract/presets"
 *
 * const config = defineRepoContract({ spawn, env: process.env, checks: { typecheck: createTypecheckCheck() } })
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
