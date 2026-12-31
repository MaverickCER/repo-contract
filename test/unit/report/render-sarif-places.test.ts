import { readFileSync } from "node:fs"
import Ajv from "ajv-draft-04"
import addFormats from "ajv-formats"
import { describe, expect, it } from "vitest"
import { getPlacesIn, type SarifPlace } from "../../../src/report/read-places.js"
import { renderReport } from "../../../src/report/render-report.js"
import {
  renderSarif,
  SARIF_RESULTS_PER_RUN,
  type RenderSarifOptions,
} from "../../../src/report/render-sarif.js"
import type { Evidence, PolicyResult, Verdict } from "../../../src/types.js"

const schema = JSON.parse(
  readFileSync(
    new URL("../../fixtures/standards/sarif-schema-2.1.0.json", import.meta.url),
    "utf8",
  ),
) as object
const ajv = new Ajv({ allErrors: true, strict: false })
addFormats(ajv)
const validate = ajv.compile(schema)

interface Location {
  physicalLocation: {
    artifactLocation: { uri: string; uriBaseId?: string }
    region: { startLine: number; startColumn?: number }
  }
}
interface Result {
  ruleId: string
  message: { text: string }
  locations?: Location[]
}

const resultsOf = (text: string): Result[] =>
  (JSON.parse(text) as { runs: { results: Result[] }[] }).runs.at(0)?.results ?? []

/**
 * @param results - A log's results.
 * @param index - Which one.
 * @returns That result; a missing one fails the test.
 */
const nth = (results: readonly Result[], index: number): Result => {
  const result = results.at(index)
  if (result === undefined) throw new Error(`no result ${String(index)}`)
  return result
}

const verdictOf = (checks: Record<string, PolicyResult>): Verdict => ({
  version: 2,
  passed: false,
  checks,
})

const placed = (uri: string, line: number, column?: number): Location => ({
  physicalLocation: {
    artifactLocation: { uri, uriBaseId: "%SRCROOT%" },
    region: column === undefined ? { startLine: line } : { startLine: line, startColumn: column },
  },
})

const AT_CONFIG: Location = {
  physicalLocation: {
    artifactLocation: { uri: "repo-contract.config.mts" },
    region: { startLine: 1 },
  },
}

const location = "repo-contract.config.mts"

/**
 * @param count - How many distinct places the rationale names.
 * @returns A rationale naming `src/f.ts` lines 1 to `count`.
 */
const manyPlaces = (count: number): string =>
  Array.from({ length: count }, (_, index) => `src/f.ts:${String(index + 1)} problem`).join("\n")

describe("getPlacesIn", () => {
  it("reads each file:line and file:line:column a rationale line starts with, in order", () => {
    expect(
      getPlacesIn("2 problems\nsrc/a.ts:3:5 error one\n- src/b.ts:7 warning two\nno place here"),
    ).toStrictEqual([
      { uri: "src/a.ts", line: 3, column: 5, message: "error one" },
      { uri: "src/b.ts", line: 7, message: "warning two" },
    ])
  })

  it("keeps each place and message once, where it first appears", () => {
    expect(
      getPlacesIn("src/b.ts:2 x\nsrc/a.ts:1 y\nsrc/b.ts:2 x\nsrc/b.ts:2:4 col\nsrc/a.ts:1 z"),
    ).toEqual([
      { uri: "src/b.ts", line: 2, message: "x" },
      { uri: "src/a.ts", line: 1, message: "y" },
      { uri: "src/b.ts", line: 2, column: 4, message: "col" },
      { uri: "src/a.ts", line: 1, message: "z" },
    ])
  })

  it("drops a place outside the repository, at line 0 or at column 0", () => {
    expect(
      getPlacesIn(
        "../outside.ts:3 x\nsrc/../../up.ts:4 x\n/abs/a.ts:1 x\nsrc/a.ts:0 x\nsrc/a.ts:2:0 x\nsrc/ok.ts:9 x",
      ),
    ).toEqual([{ uri: "src/ok.ts", line: 9, message: "x" }])
  })

  it("places an absolute path inside root relative to it, written with /", () => {
    expect(
      getPlacesIn("/repo/src/a.ts:3 x\nC:\\repo\\src\\b.ts:4 x\n/elsewhere/c.ts:5 x", {
        root: "/repo/",
      }),
    ).toEqual([{ uri: "src/a.ts", line: 3, message: "x" }])
    expect(getPlacesIn("C:\\repo\\src\\b.ts:4 x", { root: "C:\\repo" })).toEqual([
      { uri: "src/b.ts", line: 4, message: "x" },
    ])
  })
})

describe("renderSarif places", () => {
  it("is 25,000, the most results GitHub code scanning accepts in one run", () => {
    expect(SARIF_RESULTS_PER_RUN).toBe(25_000)
  })

  it("points a check with one place at it, keeping the whole message", () => {
    const text = renderSarif(
      verdictOf({
        lint: {
          outcome: "fail",
          rationale: "1 problem\nsrc/a.ts:3:5 bad",
          fix: { command: "fix it" },
        },
      }),
      { location },
    )
    expect(validate(JSON.parse(text))).toBe(true)
    expect(resultsOf(text)).toEqual([
      expect.objectContaining({
        ruleId: "lint",
        message: { text: "1 problem\nsrc/a.ts:3:5 bad\n\nFix: fix it" },
        locations: [placed("src/a.ts", 3, 5)],
      }),
    ])
  })

  it("makes one result per place, each with one location, because code scanning shows only the first", () => {
    const text = renderSarif(
      verdictOf({
        lint: {
          outcome: "fail",
          rationale: "3 problems\nsrc/a.ts:3:5 bad\nsrc/b.ts:7 worse\nsrc/c.ts:1:2 worst",
          fix: { command: "fix it" },
        },
      }),
      { location },
    )
    expect(validate(JSON.parse(text))).toBe(true)
    const results = resultsOf(text)
    expect(results.map((result) => [result.ruleId, result.message.text, result.locations])).toEqual(
      [
        ["lint", "bad (place 1 of 3)\n\nFix: fix it", [placed("src/a.ts", 3, 5)]],
        ["lint", "worse (place 2 of 3)\n\nFix: fix it", [placed("src/b.ts", 7)]],
        ["lint", "worst (place 3 of 3)\n\nFix: fix it", [placed("src/c.ts", 1, 2)]],
      ],
    )
  })

  it("keeps two findings at one place when their messages differ, and one when they repeat", () => {
    const results = resultsOf(
      renderSarif(
        verdictOf({
          lint: {
            outcome: "fail",
            rationale: "src/a.ts:3:5 rule one\nsrc/a.ts:3:5 rule two\nsrc/a.ts:3:5 rule one",
          },
        }),
        { location },
      ),
    )
    expect(results.map((result) => result.message.text)).toEqual([
      "rule one (place 1 of 2)",
      "rule two (place 2 of 2)",
    ])
  })

  it("points a check that names no place at location, as before", () => {
    const text = renderSarif(verdictOf({ tests: { outcome: "fail", rationale: "2 failing" } }), {
      location,
    })
    expect(nth(resultsOf(text), 0).locations).toEqual([AT_CONFIG])
  })

  it("places absolute paths under root", () => {
    const text = renderSarif(
      verdictOf({ lint: { outcome: "fail", rationale: "/repo/src/a.ts:3 bad" } }),
      { location, root: "/repo" },
    )
    expect(nth(resultsOf(text), 0).locations).toEqual([placed("src/a.ts", 3)])
  })

  it("gives every result, placed, unplaced, passed or waived, at least one location", () => {
    const text = renderSarif(
      verdictOf({
        lint: { outcome: "fail", rationale: "src/a.ts:1 x\nsrc/b.ts:2 y" },
        tests: { outcome: "warn", rationale: "no place" },
        docs: { outcome: "pass", rationale: "src/d.md:4 ok" },
        types: { outcome: "pass", rationale: "fine" },
      }),
      {
        location,
        includePassed: true,
        waived: [{ check: "SecurityDeps", id: "GHSA-1", justification: "not reachable" }],
      },
    )
    const results = resultsOf(text)
    expect(results).toHaveLength(6)
    for (const result of results) expect(result.locations?.length ?? 0).toBeGreaterThanOrEqual(1)
  })

  it("keeps every distinct place as its own result, however many there are", () => {
    const results = resultsOf(
      renderSarif(verdictOf({ lint: { outcome: "fail", rationale: manyPlaces(1001) } }), {
        location,
      }),
    )
    expect(
      results.map((result) => result.locations?.[0]?.physicalLocation.region.startLine),
    ).toEqual(Array.from({ length: 1001 }, (_, index) => index + 1))
    expect(results.every((result) => result.locations?.length === 1)).toBe(true)
    expect(nth(results, 1000).message.text).toBe("problem (place 1001 of 1001)")
  })

  it("refuses more results than one run holds, rather than drop a place or write a file GitHub rejects", () => {
    expect(() =>
      renderSarif(
        verdictOf({
          lint: { outcome: "fail", rationale: manyPlaces(25_000) },
          tests: { outcome: "fail", rationale: "no place" },
        }),
        { location },
      ),
    ).toThrow(
      new RangeError(
        "renderSarif: the log would hold 25001 results, and GitHub code scanning accepts at most 25000 in a run. Nothing is dropped and a second run of the same tool is rejected, so render the checks in groups with groupSarifRuns(), each uploaded with its own category.",
      ),
    )
  })

  it("points every result at location when places is false", () => {
    const text = renderSarif(
      verdictOf({ lint: { outcome: "fail", rationale: "src/a.ts:3 bad" } }),
      { location, places: false },
    )
    expect(nth(resultsOf(text), 0).locations).toEqual([AT_CONFIG])
  })

  it("takes places from a function, given each check's id and result, and drops the unsafe ones", () => {
    const seen: string[] = []
    const text = renderSarif(
      verdictOf({
        lint: { outcome: "fail", rationale: "anything" },
        docs: { outcome: "warn", rationale: "other" },
      }),
      {
        location,
        places: (id, result) => {
          seen.push(`${id}:${result.rationale}`)
          return id === "lint"
            ? [
                { uri: "src/a.ts", line: 2 },
                { uri: "src/a.ts", line: 2 },
                { uri: "/etc/passwd", line: 1 },
                { uri: "src/../../x.ts", line: 1 },
                { uri: "C:/x.ts", line: 1 },
                { uri: "src\\x.ts", line: 1 },
                { uri: "", line: 1 },
                { uri: "src/b.ts", line: 0 },
                { uri: "src/b.ts", line: 1.5 },
                { uri: "src/b.ts", line: 3, column: 0 },
                { uri: "src/b.ts", line: 4, column: 2 },
              ]
            : []
        },
      },
    )
    expect(seen).toEqual(["docs:other", "lint:anything"])
    const results = resultsOf(text)
    expect(results.map((result) => [result.ruleId, result.message.text, result.locations])).toEqual(
      [
        ["docs", "other", [AT_CONFIG]],
        ["lint", "anything (place 1 of 2)", [placed("src/a.ts", 2)]],
        ["lint", "anything (place 2 of 2)", [placed("src/b.ts", 4, 2)]],
      ],
    )
  })

  it("drops what is no place, and a position that is no whole number from 1", () => {
    const text = renderSarif(verdictOf({ lint: { outcome: "fail", rationale: "x" } }), {
      location,
      places: () =>
        [
          null,
          undefined,
          "src/a.ts:1",
          { uri: "src/a.ts", line: "1" },
          { uri: "src/a.ts", line: 1, column: "1" },
          { uri: "src/a.ts", line: 1, column: 1.5 },
          { uri: "src/a.ts", line: 7, column: 1 },
        ] as unknown as SarifPlace[],
    })
    expect(resultsOf(text).map((result) => result.locations)).toEqual([[placed("src/a.ts", 7, 1)]])
  })

  it("uses the rationale's first line for a place whose message is blank or no text", () => {
    const text = renderSarif(
      verdictOf({ lint: { outcome: "fail", rationale: "first line\nsecond line" } }),
      {
        location,
        places: () =>
          [
            { uri: "a.ts", line: 1, message: " " },
            { uri: "a.ts", line: 2, message: "" },
            { uri: "a.ts", line: 3, message: 7 },
            { uri: "a.ts", line: 4, message: " said " },
          ] as unknown as SarifPlace[],
      },
    )
    expect(resultsOf(text).map((result) => result.message.text)).toEqual([
      "first line (place 1 of 4)",
      "first line (place 2 of 4)",
      "first line (place 3 of 4)",
      " said  (place 4 of 4)",
    ])
  })

  it("reads only a place's own fields, so an inherited column or uri is ignored", () => {
    const inherited = Object.assign(Object.create({ column: 0, uri: "/etc/passwd" }) as object, {
      line: 4,
    })
    const own = Object.assign(Object.create({ column: 0 }) as object, { uri: "src/a.ts", line: 4 })
    const text = renderSarif(verdictOf({ lint: { outcome: "fail", rationale: "x" } }), {
      location,
      places: () => [inherited, own] as unknown as SarifPlace[],
    })
    expect(nth(resultsOf(text), 0).locations).toEqual([placed("src/a.ts", 4)])
  })

  it("refuses a places function that does not return a list", () => {
    expect(() =>
      renderSarif(verdictOf({ lint: { outcome: "fail", rationale: "x" } }), {
        location,
        // A JavaScript caller can return anything.
        places: (() => "src/a.ts:1") as unknown as RenderSarifOptions["places"],
      }),
    ).toThrow(
      new TypeError(
        'renderSarif: places must return a list of places for check "lint", got "src/a.ts:1".',
      ),
    )
  })

  it("renderReport passes root on, so sarif places absolute paths", () => {
    const evidence: Evidence = {
      version: 2,
      startedAt: "2026-12-28T00:00:00.000Z",
      durationMs: 1,
      checks: {},
    } as unknown as Evidence
    const text = renderReport(
      {
        evidence,
        verdict: verdictOf({ lint: { outcome: "fail", rationale: "/repo/src/a.ts:3 bad" } }),
      },
      "sarif",
      { location, root: "/repo" },
    )
    expect(nth(resultsOf(text), 0).locations).toEqual([placed("src/a.ts", 3)])
  })
})
