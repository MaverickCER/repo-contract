import { describe, expect, it } from "vitest"
import {
  DEFAULT_SUMMARY_MAX_BYTES,
  renderMarkdownSummary,
} from "../../../src/report/render-summary.js"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"
import type { Evidence, PolicyResult, Verdict } from "../../../src/types.js"

const sizeOf = (text: string): number => Buffer.byteLength(text, "utf8")

const verdictOf = (checks: Record<string, PolicyResult>): Verdict => ({
  version: 2,
  passed: !Object.values(checks).some((check) => check.outcome === "fail"),
  checks,
})

/** Each code fence a summary opens is closed: an open fence would swallow the rest of the page. */
function getOpenFence(markdown: string): string | undefined {
  let fence: string | undefined
  for (const line of markdown.split("\n")) {
    if (fence === undefined) fence = /^`{3,}/.exec(line)?.[0]
    else if (line === fence) fence = undefined
  }
  return fence
}

describe("renderMarkdownSummary() size cap", () => {
  it("defaults to a cap below GitHub's 1,048,576-byte step summary limit", () => {
    expect(DEFAULT_SUMMARY_MAX_BYTES).toBeGreaterThan(0)
    expect(DEFAULT_SUMMARY_MAX_BYTES).toBeLessThan(1024 * 1024)
  })

  it("keeps a 3 MB failing rationale under the default cap, with the totals and a note", () => {
    const md = renderMarkdownSummary(
      verdictOf({ tests: { outcome: "fail", rationale: `3 failing\n${"x".repeat(3_000_000)}` } }),
    )
    expect(sizeOf(md)).toBeLessThanOrEqual(DEFAULT_SUMMARY_MAX_BYTES)
    expect(md.startsWith("## Contract: FAILED\n")).toBe(true)
    expect(md).toContain("| Failed | 1 |")
    expect(md).toContain("#### tests")
    expect(md).toContain("3 failing")
    expect(md).toContain("shortened")
    expect(getOpenFence(md)).toBeUndefined()
  })

  it("keeps every failing check's heading when each rationale is cut to share the cap", () => {
    const checks: Record<string, PolicyResult> = {}
    for (const index of Array.from({ length: 50 }, (_, at) => at)) {
      checks[`check-${String(index)}`] = { outcome: "fail", rationale: "y".repeat(5_000) }
    }
    const md = renderMarkdownSummary(verdictOf(checks), undefined, { maxBytes: 20_000 })
    expect(sizeOf(md)).toBeLessThanOrEqual(20_000)
    for (const id of Object.keys(checks)) expect(md).toContain(`#### ${id}\n`)
    expect(getOpenFence(md)).toBeUndefined()
  })

  it("cuts a long single-line warning or pass rationale too", () => {
    const md = renderMarkdownSummary(
      verdictOf({
        docs: { outcome: "warn", rationale: "w".repeat(200_000) },
        lint: { outcome: "pass", rationale: "p".repeat(200_000) },
      }),
      undefined,
      { maxBytes: 10_000 },
    )
    expect(sizeOf(md)).toBeLessThanOrEqual(10_000)
    expect(md).toContain("- **docs**: `w")
    expect(md).toContain("- **lint**: `p")
  })

  it("stops at a whole line when too many checks share the cap, and says so", () => {
    const checks: Record<string, PolicyResult> = {}
    for (const index of Array.from({ length: 30_000 }, (_, at) => at)) {
      checks[`a-check-with-a-long-name-${String(index)}`] = { outcome: "pass", rationale: "ok" }
    }
    const md = renderMarkdownSummary(verdictOf(checks), undefined, { maxBytes: 50_000 })
    expect(sizeOf(md)).toBeLessThanOrEqual(50_000)
    expect(md).toContain("| Passed | 30000 |")
    expect(md.trimEnd().split("\n").at(-1)).toContain("shortened")
    expect(md.endsWith("\n")).toBe(true)
  })

  it("never splits a multi-byte character", () => {
    const md = renderMarkdownSummary(
      verdictOf({ tests: { outcome: "fail", rationale: "é😀".repeat(500_000) } }),
      undefined,
      { maxBytes: 30_001 },
    )
    expect(sizeOf(md)).toBeLessThanOrEqual(30_001)
    expect(md).not.toContain("\uFFFD")
    expect(Buffer.from(md, "utf8").toString("utf8")).toBe(md)
  })

  it("leaves a summary under the cap exactly as it was", () => {
    const verdict = verdictOf({
      tests: { outcome: "fail", rationale: "2 failing\nfoo.test.ts" },
      lint: { outcome: "pass", rationale: "0 errors." },
    })
    const md = renderMarkdownSummary(verdict, undefined, { maxBytes: 2_000 })
    expect(md).toBe(renderMarkdownSummary(verdict, undefined, { maxBytes: Infinity }))
    expect(md).not.toContain("shortened")
  })

  it("names where the whole text is in each cut mark and in the note, when told", () => {
    const md = renderMarkdownSummary(
      verdictOf({
        tests: { outcome: "fail", rationale: `3 failing\n${"x".repeat(200_000)}` },
        docs: { outcome: "warn", rationale: "w".repeat(200_000) },
      }),
      undefined,
      { maxBytes: 10_000, fullTextAt: "reports/contract-summary.md" },
    )
    expect(sizeOf(md)).toBeLessThanOrEqual(10_000)
    expect(md).toContain("\n[cut: the rest is in reports/contract-summary.md]\n")
    expect(md).toContain("` (cut: the rest is in reports/contract-summary.md)")
    expect(md.trimEnd().split("\n").at(-1)).toBe(
      "_This summary was shortened to fit in 10000 bytes. The whole summary is in reports/contract-summary.md._",
    )
    expect(md).not.toContain("in the evidence")
    expect(getOpenFence(md)).toBeUndefined()
  })

  it("names where the whole text is when it stops at a whole line", () => {
    const checks: Record<string, PolicyResult> = {}
    for (const index of Array.from({ length: 30_000 }, (_, at) => at)) {
      checks[`a-check-with-a-long-name-${String(index)}`] = { outcome: "pass", rationale: "ok" }
    }
    const md = renderMarkdownSummary(verdictOf(checks), undefined, {
      maxBytes: 50_000,
      fullTextAt: "the contract-summary artifact",
    })
    expect(sizeOf(md)).toBeLessThanOrEqual(50_000)
    expect(md.trimEnd().split("\n").at(-1)).toBe(
      "_This summary was shortened to fit in 50000 bytes. The whole summary is in the contract-summary artifact._",
    )
  })

  it("keeps a summary that fits exactly as it was, whatever fullTextAt says", () => {
    const verdict = verdictOf({ lint: { outcome: "pass", rationale: "0 errors." } })
    expect(renderMarkdownSummary(verdict, undefined, { fullTextAt: "reports/x.md" })).toBe(
      renderMarkdownSummary(verdict),
    )
  })

  it.each(["", "  ", "a\nb", "a\rb", 5])("refuses a fullTextAt of %j", (fullTextAt) => {
    expect(() =>
      renderMarkdownSummary(verdictOf({}), undefined, { fullTextAt: fullTextAt as string }),
    ).toThrow(
      new RangeError(
        `fullTextAt must be one line of text naming where the whole summary is, not ${JSON.stringify(fullTextAt)}.`,
      ),
    )
  })

  it.each([0, -1, 1023, 1.5, Number.NaN])("refuses a maxBytes of %s", (maxBytes) => {
    expect(() => renderMarkdownSummary(verdictOf({}), undefined, { maxBytes })).toThrow(
      new RangeError(
        `maxBytes must be a whole number of at least 1024, or Infinity, not ${String(maxBytes)}.`,
      ),
    )
  })

  const NOTE = (maxBytes: number): string =>
    `_This summary was shortened to fit in ${String(maxBytes)} bytes. Each check's full rationale is in the run's evidence._`
  const CUT_MARK = "\n[cut: the rest is in the evidence]"

  it("keeps a summary of exactly the cap whole, down to the smallest cap", () => {
    const base = sizeOf(renderMarkdownSummary(verdictOf({ a: { outcome: "fail", rationale: "" } })))
    const verdict = verdictOf({ a: { outcome: "fail", rationale: "x".repeat(1024 - base) } })
    const whole = renderMarkdownSummary(verdict)
    expect(sizeOf(whole)).toBe(1024)
    expect(renderMarkdownSummary(verdict, undefined, { maxBytes: 1024 })).toBe(whole)
  })

  it("stops at the last line that fits, closing an open fence, at every cap", () => {
    const checks: Record<string, PolicyResult> = {}
    for (const at of Array.from({ length: 30 }, (_, index) => index)) {
      checks[`f${String(at)}`] = { outcome: "fail", rationale: at % 2 === 0 ? "no" : "a ````b" }
    }
    // Lines that hold a run of backticks without opening a fence.
    for (const at of Array.from({ length: 30 }, (_, index) => index)) {
      checks[`p${String(at)}`] = { outcome: "pass", rationale: "see ``` here" }
    }
    const verdict = verdictOf(checks)
    const whole = renderMarkdownSummary(verdict, undefined, { maxBytes: Infinity })
    // Every start of the summary at a line end, with its open fence closed.
    const lines = whole.split("\n")
    const starts = lines.map((_, count) => {
      const kept = lines.slice(0, count).join("\n")
      const fence = getOpenFence(kept)
      return fence === undefined ? kept : `${kept}\n${fence}`
    })
    const overs = Array.from({ length: sizeOf(whole) - 1024 }, (_, index) => index)
    for (const over of expectNonEmpty(overs, "the caps")) {
      const maxBytes = 1024 + over
      const end = `\n\n${NOTE(maxBytes)}\n`
      const longest = starts.filter((start) => sizeOf(start) + sizeOf(end) <= maxBytes).at(-1)
      expect(renderMarkdownSummary(verdict, undefined, { maxBytes })).toBe(
        `${String(longest)}${end}`,
      )
    }
  })

  it("gives each check an equal share of what the headings leave, and fills the cap", () => {
    const long = "x".repeat(200_000)
    const checks: Record<string, PolicyResult> = { long: { outcome: "fail", rationale: long } }
    for (const at of Array.from({ length: 9 }, (_, index) => index)) {
      checks[`short${String(at)}`] = { outcome: "fail", rationale: "ok" }
    }
    const md = renderMarkdownSummary(verdictOf(checks), undefined, { maxBytes: 10_000 })
    const kept = /x{2,}/.exec(md)?.[0] ?? ""
    expect(md).toContain(`\`\`\`text\n${kept}${CUT_MARK}\n\`\`\`\n`)
    expect(md.endsWith(`\n${NOTE(10_000)}\n`)).toBe(true)
    // What is left with no text at all, when the nine short ones are cut to nothing too.
    const frame = sizeOf(md) - kept.length + 9 * (CUT_MARK.length - "ok".length)
    expect(kept.length).toBe(Math.floor((10_000 - frame) / 10))
  })

  it("shares the cap from the first byte there is for each check, and stops at a line below that", () => {
    const checks: Record<string, PolicyResult> = {}
    for (const at of Array.from({ length: 20 }, (_, index) => index)) {
      checks[`f${String(at)}`] = { outcome: "fail", rationale: "x".repeat(500) }
    }
    const getMarks = (maxBytes: number): number =>
      renderMarkdownSummary(verdictOf(checks), undefined, { maxBytes }).split(CUT_MARK).length - 1
    const caps = Array.from({ length: 2_000 }, (_, index) => 1024 + index)
    const first = caps.find((maxBytes) => getMarks(maxBytes) > 0) ?? 0
    expect(first).toBeGreaterThan(1024)
    const md = renderMarkdownSummary(verdictOf(checks), undefined, { maxBytes: first })
    expect(md.split(`text\nx${CUT_MARK}\n`)).toHaveLength(21)
    expect(sizeOf(md)).toBe(first)
  })

  it("shrinks the shares when a longer fence takes more room, and keeps every check", () => {
    const run = `${"`".repeat(300)} ${"y".repeat(5_000)}`
    const md = renderMarkdownSummary(
      verdictOf({
        a: { outcome: "fail", rationale: run },
        b: { outcome: "fail", rationale: run },
      }),
      undefined,
      { maxBytes: 4_000 },
    )
    expect(sizeOf(md)).toBeLessThanOrEqual(4_000)
    expect(md.match(/y{100,}/g)).toHaveLength(2)
    expect(md).toContain("#### a\n")
    expect(md).toContain("#### b\n")
    expect(md.split(CUT_MARK)).toHaveLength(3)
  })

  it("keeps every check when their text is all backticks, which take three times their length", () => {
    const checks: Record<string, PolicyResult> = {
      long: { outcome: "fail", rationale: "x".repeat(200_000) },
    }
    for (const at of Array.from({ length: 50 }, (_, index) => index)) {
      checks[`t${String(at)}`] = { outcome: "pass", rationale: "`".repeat(200) }
    }
    const steps = Array.from({ length: 60 }, (_, index) => index)
    for (const step of expectNonEmpty(steps, "the caps")) {
      const maxBytes = 20_000 + step * 250
      const md = renderMarkdownSummary(verdictOf(checks), undefined, { maxBytes })
      expect(sizeOf(md)).toBeLessThanOrEqual(maxBytes)
      for (const id of expectNonEmpty(Object.keys(checks).slice(1), "the checks"))
        expect(md).toContain(`\n- **${id}**: `)
    }
  })

  it("marks a cut one-line rationale, and points to the evidence when not told where the rest is", () => {
    const md = renderMarkdownSummary(
      verdictOf({ docs: { outcome: "warn", rationale: "w".repeat(20_000) } }),
      undefined,
      { maxBytes: 2_000 },
    )
    expect(md).toMatch(/^- \*\*docs\*\*: `w+` \(cut\)$/m)
    expect(md.trimEnd().split("\n").at(-1)).toBe(NOTE(2_000))
  })

  it("lists no slowest checks when the run has none", () => {
    const evidence: Evidence = {
      version: 1,
      startedAt: "2026-01-01T00:00:00.000Z",
      completedAt: "2026-01-01T00:00:01.000Z",
      durationMs: 1_000,
      checks: {},
    }
    expect(renderMarkdownSummary(verdictOf({}), evidence)).toBe(
      renderMarkdownSummary(verdictOf({})),
    )
  })
})
