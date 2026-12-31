// An organization's standard is built on a tier the way each tier is built on the one before it: the
// repository's overrides merge over the standard's, and explain says which layer set each check.
import { describe, expect, it } from "vitest"
import { defineRepoContract } from "../../../src/config/define-repo-contract.js"
import { defineTier } from "../../../src/tiers/define-tier.js"
import { explainTier, renderExplain } from "../../../src/tiers/explain.js"
import { createLibraryTier } from "../../../src/tiers/tiers.js"
import type { CheckDefinitionConfig } from "../../../src/types.js"

const licenses: CheckDefinitionConfig = {
  run: ["node", "-e", ""],
  policy: () => ({ outcome: "pass", rationale: "Every license is allowed." }),
}

const acme = defineTier({
  name: "acme",
  extends: "library",
  overrides: { Coverage: { thresholds: { lines: 90, branches: 85 } } },
  checks: { OrgLicenses: licenses },
})

describe("defineTier", () => {
  it("builds the tier's checks, then the standard's, in that order", () => {
    const ids = Object.keys(acme().checks)
    expect(ids.slice(0, -1)).toEqual(Object.keys(createLibraryTier().checks))
    expect(ids.at(-1)).toBe("OrgLicenses")
  })

  it("applies the standard's overrides and merges the repository's over them, key by key", () => {
    expect(acme().tier.settings.Coverage).toMatchObject({ lines: 90, branches: 85 })
    const merged = acme({ Coverage: { thresholds: { lines: 95 } } }).tier.settings.Coverage
    expect(merged).toMatchObject({ lines: 95, branches: 85 })
  })

  it("records the layer that set each check and the standard's name", () => {
    const { tier } = acme({ Duplication: { path: "src" }, OrgLicenses: false })
    expect(tier.name).toBe("library")
    expect(tier.standard).toBe("acme")
    expect(tier.setBy.Lint).toBe("tier")
    expect(tier.setBy.Coverage).toBe("standard")
    expect(tier.setBy.Duplication).toBe("repository")
    expect(tier.setBy.OrgLicenses).toBe("repository")
    expect(tier.off).toContain("OrgLicenses")
  })

  it("turns an added check off with false, so it passes and says who turned it off", async () => {
    const off = acme({ OrgLicenses: false }).checks.OrgLicenses
    expect(off.run).toEqual(["node", "-e", ""])
    const result = await off.policy({} as never)
    expect(result).toEqual({
      outcome: "pass",
      skipped: true,
      rationale:
        "OrgLicenses is off: the repository's overrides of the acme standard set OrgLicenses: false, so its tool did not run.",
    })
  })

  it("keeps an added check as the standard wrote it when the repository leaves it alone", () => {
    // The tier reads a copy with own fields only, so the check is equal to, not the same object as, the one given.
    expect(acme().checks.OrgLicenses).toEqual(licenses)
    expect(acme().tier.setBy.OrgLicenses).toBe("standard")
  })

  it("spreads into defineRepoContract like a tier", () => {
    const config = defineRepoContract({ spawn: (() => undefined) as never, env: {}, ...acme() })
    expect(Object.keys(config.checks)).toContain("OrgLicenses")
  })

  it.each([
    [{ name: "", extends: "library" }, "defineTier() needs a non-empty name."],
    [{ name: "  ", extends: "library" }, "defineTier() needs a non-empty name."],
    [{ name: 5, extends: "library" }, "defineTier() needs a non-empty name."],
    [
      { name: "x", extends: "gold" },
      'Unknown tier "gold". The tiers are basic, app, library, strict.',
    ],
    [
      { name: "x", extends: "basic", checks: { Lint: licenses } },
      'defineTier() "x" adds "Lint", which createBasicTier() already builds.',
    ],
  ])("rejects a bad definition: %j", (definition, message) => {
    expect(() => defineTier(definition as never)).toThrow(new TypeError(message))
  })

  it("rejects overrides that are not an object, and options for an added check", () => {
    expect(() => acme("x" as never)).toThrow(
      new TypeError("acme() takes an object of overrides keyed by check id."),
    )
    expect(() => acme({ OrgLicenses: {} as never })).toThrow(
      new TypeError(
        "acme() adds OrgLicenses, which takes no options. Pass OrgLicenses: false to turn it off.",
      ),
    )
  })

  it("replaces a nested option when the repository's value is not an object, instead of merging into it", () => {
    expect(acme({ Coverage: { thresholds: undefined } }).tier.settings.Coverage).toEqual({
      lines: 80,
      statements: 80,
    })
  })

  it.each([[5], ["x"], [null], [[]]])(
    "fails with the coverage preset's own error when a Coverage thresholds override is %j",
    (thresholds) => {
      expect(() => createLibraryTier({ Coverage: { thresholds } as never })).toThrow(
        new RangeError("createCoverageCheck: thresholds must be an object keyed by metric."),
      )
      expect(() => acme({ Coverage: { thresholds } as never })).toThrow(
        new RangeError("createCoverageCheck: thresholds must be an object keyed by metric."),
      )
    },
  )

  it("turns a check the standard configured off when the repository passes false", () => {
    const { tier } = acme({ Coverage: false })
    expect(tier.off).toEqual(["Coverage"])
    expect(tier.setBy.Coverage).toBe("repository")
    expect(tier.settings.Coverage).toEqual({ lines: 80, statements: 80 })
  })

  it("treats an override left undefined as no override at all", () => {
    const { tier } = acme({ Coverage: undefined, OrgLicenses: undefined })
    expect(tier.setBy.Coverage).toBe("standard")
    expect(tier.setBy.OrgLicenses).toBe("standard")
    expect(tier.off).toEqual([])
    expect(tier.settings.Coverage).toEqual({ lines: 90, statements: 80, branches: 85 })
  })

  it("passes a bad tier override to the tier, which rejects it as it always does", () => {
    expect(() => acme({ Nope: {} } as never)).toThrow(TypeError)
  })
})

describe("explain on a standard", () => {
  it("names the standard, compares with the tier, and says which layer set each check", () => {
    const explanation = explainTier(acme({ Duplication: { path: "src" } }))
    expect(explanation.standard).toBe("acme")
    expect(explanation.baseline).toBe("library")
    const byId = Object.fromEntries(explanation.checks.map((check) => [check.id, check]))
    expect(byId.Lint?.setBy).toBe("tier")
    expect(byId.Coverage?.setBy).toBe("standard")
    expect(byId.Duplication?.setBy).toBe("repository")
    expect(byId.OrgLicenses).toMatchObject({ source: "added", setBy: "standard" })

    const text = renderExplain(explanation)
    expect(text).toContain("Standard acme on tier library, compared with library.")
    expect(text).toMatch(/Coverage\s+.*set by standard/)
    expect(text).toMatch(/OrgLicenses\s+added; set by standard/)
    expect(text).not.toMatch(/Lint\s+.*set by/)
  })

  it("adds nothing for a plain tier, so its output is unchanged", () => {
    const explanation = explainTier(createLibraryTier())
    expect(explanation).not.toHaveProperty("standard")
    expect(explanation.checks.every((check) => !("setBy" in check))).toBe(true)
  })

  it("ignores a setBy layer it does not know", () => {
    const config = acme()
    const forged = { ...config, tier: { ...config.tier, setBy: { Lint: "someone" } } }
    const lint = explainTier(forged).checks.find((check) => check.id === "Lint")
    expect(lint).not.toHaveProperty("setBy")
  })
})
