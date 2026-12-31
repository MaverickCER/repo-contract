import { describe, expect, it } from "vitest"
import {
  groupSarifRuns,
  renderSarif,
  SARIF_RESULTS_PER_RUN,
} from "../../../src/report/render-sarif.js"
import type { PolicyResult, Verdict } from "../../../src/types.js"

interface Run {
  automationDetails?: { id: string }
  results: { ruleId: string }[]
}

const runOf = (text: string): Run | undefined => (JSON.parse(text) as { runs: Run[] }).runs.at(0)

const verdictOf = (checks: Record<string, PolicyResult>): Verdict => ({
  version: 2,
  passed: false,
  checks,
})

const location = "repo-contract.config.mts"

/**
 * @param count - How many distinct places the rationale names.
 * @returns A rationale naming `src/f.ts` lines 1 to `count`.
 */
const manyPlaces = (count: number): string =>
  Array.from({ length: count }, (_, index) => `src/f.ts:${String(index + 1)} problem`).join("\n")

describe("renderSarif category", () => {
  it("writes the category as the run's automationDetails id, ending in /, so all of it is the category", () => {
    const run = runOf(
      renderSarif(verdictOf({ lint: { outcome: "fail", rationale: "x" } }), {
        location,
        category: "repo-contract/lint",
      }),
    )
    expect(run?.automationDetails).toEqual({ id: "repo-contract/lint/" })
  })

  it("writes no automationDetails by default", () => {
    const run = runOf(
      renderSarif(verdictOf({ lint: { outcome: "fail", rationale: "x" } }), { location }),
    )
    expect(run).not.toHaveProperty("automationDetails")
  })

  it.each(["", "  ", "a\nb", "a\rb", 7 as never])(
    "refuses a category that is not one line of text: %j",
    (category) => {
      expect(() =>
        renderSarif(verdictOf({ lint: { outcome: "fail", rationale: "x" } }), {
          location,
          category,
        }),
      ).toThrow(
        new TypeError(
          `renderSarif: category must be one line of text, such as "repo-contract/lint", got ${JSON.stringify(category)}.`,
        ),
      )
    },
  )
})

describe("groupSarifRuns", () => {
  const checks = {
    tests: { outcome: "fail", rationale: "2 failing" },
    lint: { outcome: "fail", rationale: "src/a.ts:1 x\nsrc/b.ts:2 y" },
    types: { outcome: "pass", rationale: "fine" },
  } satisfies Record<string, PolicyResult>
  const waived = [
    { check: "SecurityDeps", id: "GHSA-1", justification: "not reachable" },
    { check: "lint", id: "rule-x", justification: "generated file" },
  ]

  it("makes one group per reported or waived check, by id, each with its own category, check and waivers", () => {
    const groups = groupSarifRuns(verdictOf(checks), { location, waived })
    expect(
      groups.map((group) => [
        group.category,
        Object.keys(group.verdict.checks),
        group.waived.map((finding) => finding.id),
      ]),
    ).toEqual([
      ["repo-contract/SecurityDeps", [], ["GHSA-1"]],
      ["repo-contract/lint", ["lint"], ["rule-x"]],
      ["repo-contract/tests", ["tests"], []],
    ])
  })

  it("includes passed checks only with includePassed", () => {
    const groups = groupSarifRuns(verdictOf(checks), { location, includePassed: true })
    expect(groups.map((group) => group.category)).toEqual([
      "repo-contract/lint",
      "repo-contract/tests",
      "repo-contract/types",
    ])
  })

  it("keeps a group's category when another group grows, so its alerts keep their identity", () => {
    const small = groupSarifRuns(verdictOf(checks), { location })
    const grown = groupSarifRuns(
      verdictOf({ ...checks, lint: { outcome: "fail", rationale: manyPlaces(25_000) } }),
      { location },
    )
    expect(grown.map((group) => group.category)).toEqual(small.map((group) => group.category))
  })

  it("renders every group within the cap when the whole log would be over it", () => {
    const big = verdictOf({ ...checks, lint: { outcome: "fail", rationale: manyPlaces(25_000) } })
    expect(() => renderSarif(big, { location })).toThrow(RangeError)
    const groups = groupSarifRuns(big, { location })
    expect(groups.length).toBeGreaterThan(1)
    for (const group of groups) {
      const run = runOf(
        renderSarif(group.verdict, { location, category: group.category, waived: group.waived }),
      )
      expect(run?.automationDetails).toEqual({ id: `${group.category}/` })
      expect(run?.results.length ?? 0).toBeLessThanOrEqual(SARIF_RESULTS_PER_RUN)
    }
  })

  it("counts a check's waived findings with its places", () => {
    const lint = { outcome: "fail", rationale: manyPlaces(24_999) } as const
    const one = [{ check: "lint", id: "rule-1", justification: "generated file" }]
    const two = [...one, { check: "lint", id: "rule-2", justification: "generated file" }]
    expect(groupSarifRuns(verdictOf({ lint }), { location, waived: one })).toHaveLength(1)
    expect(() => groupSarifRuns(verdictOf({ lint }), { location, waived: two })).toThrow(
      /check "lint" alone would hold 25001 results/,
    )
  })

  it("names itself when a places function does not return a list", () => {
    expect(() =>
      groupSarifRuns(verdictOf(checks), { location, places: (() => 7) as never }),
    ).toThrow(
      new TypeError('groupSarifRuns: places must return a list of places for check "lint", got 7.'),
    )
  })

  it("refuses a single check that alone holds more results than a run, naming it", () => {
    expect(() =>
      groupSarifRuns(verdictOf({ lint: { outcome: "fail", rationale: manyPlaces(25_001) } }), {
        location,
      }),
    ).toThrow(
      new RangeError(
        'groupSarifRuns: check "lint" alone would hold 25001 results, and GitHub code scanning accepts at most 25000 in a run. Its whole rationale is still in the verdict and the other reports.',
      ),
    )
  })
})
