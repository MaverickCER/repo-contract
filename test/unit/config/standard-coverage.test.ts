import { createStandardChecks } from "@maverickcer/internal-package-contract/checks/standard"
import { describe, expect, it } from "vitest"
import { STANDARD_COVERAGE } from "../../../checks/standard-coverage.js"
import config from "../../../repo-contract.config.js"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

describe("checks/standard-coverage.ts: every standard check is run here or left out with a reason", () => {
  it("names exactly the checks of the standard", () => {
    // The environment changes how a check judges, never which checks there are, so an empty one is enough.
    expect(Object.keys(STANDARD_COVERAGE).sort()).toEqual(
      Object.keys(createStandardChecks({})).sort(),
    )
  })

  it("names only check ids this repository's config declares", () => {
    const ids = new Set(Object.keys(config.checks))
    for (const [name, coverage] of expectNonEmpty(
      Object.entries(STANDARD_COVERAGE),
      "Object.entries(STANDARD_COVERAGE)",
    )) {
      if ("runs" in coverage)
        expect(ids.has(coverage.runs), `${name} -> ${coverage.runs}`).toBe(true)
      else expect(coverage.omitted.length, `${name} reason`).toBeGreaterThan(20)
    }
  })
})
