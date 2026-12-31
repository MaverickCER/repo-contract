import { readFileSync } from "node:fs"
import { Ajv } from "ajv"
import addFormats from "ajv-formats"
import { describe, expect, it } from "vitest"
import { renderCtrf } from "../../../src/report/render-ctrf.js"
import { evidence, verdict } from "./_fixture.js"

// The published CTRF schema (draft-07, MIT), copied from github.com/ctrf-io/ctrf.
const schema = JSON.parse(
  readFileSync(new URL("../../fixtures/ctrf/ctrf.schema.json", import.meta.url), "utf8"),
) as object
const ajv = new Ajv({ allErrors: true, strict: false })
addFormats(ajv)
const validate = ajv.compile(schema)

describe("renderCtrf", () => {
  it("writes a CTRF report with summary and sorted tests", () => {
    const report = JSON.parse(renderCtrf(verdict, evidence)) as unknown
    expect(report).toEqual({
      reportFormat: "CTRF",
      specVersion: "0.4.0",
      generatedBy: "repo-contract",
      results: {
        tool: { name: "repo-contract" },
        summary: {
          tests: 3,
          passed: 1,
          failed: 1,
          skipped: 0,
          pending: 0,
          other: 1,
          start: Date.parse("2026-01-01T00:00:00.000Z"),
          stop: Date.parse("2026-01-01T00:00:05.000Z"),
        },
        tests: [
          { name: "docs", status: "other", duration: 10, message: "1 link unreachable" },
          { name: "lint", status: "passed", duration: 1234, message: "0 errors." },
          {
            name: "tests",
            status: "failed",
            duration: 4000,
            message: "2 failing\nfoo.test.ts\n\nFix: npm test\nDocs: https://example.com/tests",
          },
        ],
      },
    })
  })

  it("uses zero times without evidence", () => {
    const report = JSON.parse(renderCtrf(verdict)) as {
      results: { summary: { start: number; stop: number }; tests: { duration: number }[] }
    }
    expect(report.results.summary.start).toBe(0)
    expect(report.results.summary.stop).toBe(0)
    expect(report.results.tests.map((t) => t.duration)).toEqual([0, 0, 0])
  })

  it("records the tool version when given", () => {
    const report = JSON.parse(renderCtrf(verdict, undefined, { toolVersion: "0.17.0" })) as {
      results: { tool: { version?: string } }
    }
    expect(report.results.tool.version).toBe("0.17.0")
  })

  it("rejects an empty tool version", () => {
    expect(() => renderCtrf(verdict, undefined, { toolVersion: "" })).toThrow(
      /renderCtrf: toolVersion must be a non-empty string/,
    )
  })

  it("ends with a newline", () => {
    expect(renderCtrf(verdict).endsWith("}\n")).toBe(true)
  })

  it.each([
    ["with evidence and a tool version", renderCtrf(verdict, evidence, { toolVersion: "0.17.0" })],
    ["without evidence", renderCtrf(verdict)],
  ])("passes the published CTRF schema %s", (_, text) => {
    expect(validate(JSON.parse(text)), JSON.stringify(validate.errors)).toBe(true)
  })
})
