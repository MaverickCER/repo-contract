import { describe, expect, it } from "vitest"
import { renderAnnotations } from "../../../src/report/render-annotations.js"
import { renderBadge } from "../../../src/report/render-badge.js"
import { renderCtrf } from "../../../src/report/render-ctrf.js"
import { renderJunit } from "../../../src/report/render-junit.js"
import { REPORT_FORMATS, renderReport } from "../../../src/report/render-report.js"
import { renderSarif } from "../../../src/report/render-sarif.js"
import { renderMarkdownSummary, serializeRun } from "../../../src/report/render-summary.js"
import { evidence, verdict } from "./_fixture.js"

const run = { evidence, verdict }
const location = "repo-contract.config.mts"

describe("renderReport", () => {
  it("lists the formats it writes", () => {
    expect(REPORT_FORMATS).toEqual([
      "json",
      "markdown",
      "sarif",
      "junit",
      "ctrf",
      "annotations",
      "badge",
    ])
  })

  it.each([
    ["sarif", renderSarif(verdict, { location, toolVersion: "1.2.3" })],
    ["junit", renderJunit(verdict, evidence)],
    ["ctrf", renderCtrf(verdict, evidence, { toolVersion: "1.2.3" })],
    ["annotations", renderAnnotations(verdict)],
    ["badge", renderBadge(verdict)],
    ["markdown", renderMarkdownSummary(verdict, evidence)],
  ])("writes %s exactly as its own writer does", (format, expected) => {
    expect(renderReport(run, format, { location, toolVersion: "1.2.3" })).toBe(expected)
  })

  it.each([
    ["sarif", renderSarif(verdict, { location })],
    ["ctrf", renderCtrf(verdict, evidence)],
    ["annotations", renderAnnotations(verdict)],
  ])(
    "writes %s byte for byte as its own writer does when toolVersion and root are left out",
    (format, expected) => {
      expect(renderReport(run, format, { location })).toBe(expected)
    },
  )

  it("leaves the tool version out of SARIF and CTRF when none is given", () => {
    const sarif = JSON.parse(renderReport(run, "sarif", { location })) as {
      runs: [{ tool: { driver: Record<string, unknown> } }]
    }
    expect(Object.keys(sarif.runs[0].tool.driver)).not.toContain("version")
    const ctrf = JSON.parse(renderReport(run, "ctrf", { location })) as {
      results: { tool: Record<string, unknown> }
    }
    expect(ctrf.results.tool).toStrictEqual({ name: "repo-contract" })
  })

  it("passes root to annotations, so an absolute path in a rationale lands on the diff", () => {
    const placed = {
      ...run,
      verdict: {
        version: 2 as const,
        passed: false,
        checks: { lint: { outcome: "fail" as const, rationale: "/repo/src/a.ts:2:3 bad" } },
      } as typeof verdict,
    }
    expect(renderReport(placed, "annotations", { location, root: "/repo" })).toBe(
      renderAnnotations(placed.verdict, { root: "/repo" }),
    )
    expect(renderReport(placed, "annotations", { location, root: "/repo" })).toContain(
      "file=src/a.ts",
    )
    expect(renderReport(placed, "annotations", { location })).not.toContain("file=")
  })

  it("writes json as the evidence and verdict documents together, as the runner's --json does", () => {
    const { evidence: e, verdict: v } = serializeRun(run)
    expect(renderReport(run, "json", { location })).toBe(
      `{ "evidence": ${e.trim()}, "verdict": ${v.trim()} }\n`,
    )
    expect(JSON.parse(renderReport(run, "json", { location }))).toEqual({
      evidence: JSON.parse(e) as unknown,
      verdict: JSON.parse(v) as unknown,
    })
  })

  it("rejects a format it does not write, naming the ones it does", () => {
    expect(() => renderReport(run, "html", { location })).toThrow(
      new TypeError(
        'renderReport: format must be one of json, markdown, sarif, junit, ctrf, annotations or badge, got "html".',
      ),
    )
  })
})
