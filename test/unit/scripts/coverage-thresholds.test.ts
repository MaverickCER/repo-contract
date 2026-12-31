import { describe, expect, it } from "vitest"
import { COVERAGE_THRESHOLDS } from "../../../scripts/coverage-thresholds.mjs"

// The `coverage` check and scripts/report-coverage.mjs both read these, and the declaration
// promises four read-only percentages. These tests hold the module to that promise.
describe("COVERAGE_THRESHOLDS", () => {
  it("has exactly the four metrics its declaration names", () => {
    expect(Object.keys(COVERAGE_THRESHOLDS).sort()).toEqual([
      "branches",
      "functions",
      "lines",
      "statements",
    ])
  })

  it.each(Object.entries(COVERAGE_THRESHOLDS))("sets %s to a percentage", (_, value) => {
    expect(typeof value).toBe("number")
    expect(value).toBeGreaterThanOrEqual(0)
    expect(value).toBeLessThanOrEqual(100)
  })

  it("is frozen, so no importer can lower a threshold for the others", () => {
    expect(Object.isFrozen(COVERAGE_THRESHOLDS)).toBe(true)
  })
})
