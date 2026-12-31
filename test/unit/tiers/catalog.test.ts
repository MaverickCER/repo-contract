import { describe, expect, it } from "vitest"
import {
  LIBRARY_ONLY_CHECKS,
  getPlannedChecks,
  TIER_NAMES,
  getTierChecks,
  getTierDefinition,
  getTierSettings,
  getTierFactoryName,
} from "../../../src/tiers/catalog.js"
import * as tierExports from "../../../src/tiers/index.js"
import type { TierName } from "../../../src/tiers/types.js"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

const BASIC = ["Format", "Lint", "Typecheck", "Tests", "SecuritySecrets", "SecurityDeps"]
const APP = [...BASIC, "Build", "DeadCode", "Duplication", "Licenses", "DocsLinks", "Coverage"]
const LIBRARY = [...APP, "Packaging", "TypeResolution", "BundledDependencies", "QuickStart"]
// Mutation is declared last: it is an isolated barrier, so every other check finishes first.
const STRICT = [...LIBRARY, "Crap", "DistNoUrls", "DocsMarkdown", "Commits", "Mutation"]

const PRESET_SETTINGS = {
  Coverage: { lines: 80, statements: 80 },
  Duplication: { maxPercentage: 0 },
  Crap: { threshold: 30, maxComplexity: 20 },
  Mutation: { minScore: 80 },
  // Below strict a rate-limited link warns, so no limit is set.
  DocsLinks: {},
}

const APP_SETTINGS = { ...PRESET_SETTINGS, Duplication: { maxPercentage: 2 } }

describe("R1 tier catalog", () => {
  it("TIER_NAMES lists basic, app, library, strict in that order", () => {
    expect(TIER_NAMES).toEqual(["basic", "app", "library", "strict"])
  })

  it("getTierChecks(name) is the checks of every lower tier, then the tier's own", () => {
    expect(getTierChecks("basic")).toEqual(BASIC)
    expect(getTierChecks("app")).toEqual(APP)
    expect(getTierChecks("library")).toEqual(LIBRARY)
    expect(getTierChecks("strict")).toEqual(STRICT)
  })

  it("getTierDefinition(name) names the tier it extends and only its own additions", () => {
    expect(getTierDefinition("basic")).toMatchObject({
      name: "basic",
      extends: undefined,
      adds: BASIC,
    })
    expect(getTierDefinition("app")).toMatchObject({
      name: "app",
      extends: "basic",
      adds: APP.slice(BASIC.length),
    })
    expect(getTierDefinition("library")).toMatchObject({
      name: "library",
      extends: "app",
      adds: LIBRARY.slice(APP.length),
    })
    expect(getTierDefinition("strict")).toMatchObject({
      name: "strict",
      extends: "library",
      adds: STRICT.slice(LIBRARY.length),
    })
  })

  it("getTierDefinition(name) carries only the planned checks of that tier", () => {
    expect(getTierDefinition("basic").planned).toEqual([])
    expect(getTierDefinition("library").planned.map((check) => check.id)).toEqual([
      "PackedConsumer",
      "EngineMatrix",
    ])
  })

  it("getTierSettings(name) gives the documented defaults for each tier", () => {
    expect(getTierSettings("basic")).toEqual(PRESET_SETTINGS)
    expect(getTierSettings("app")).toEqual(APP_SETTINGS)
    expect(getTierSettings("library")).toEqual(APP_SETTINGS)
    expect(getTierSettings("strict")).toEqual({
      Coverage: { lines: 80, statements: 80, functions: 80, branches: 80 },
      Duplication: { maxPercentage: 0.75 },
      Crap: { threshold: 30, maxComplexity: 20 },
      Mutation: { minScore: 80 },
      DocsLinks: { maxRateLimited: 0 },
    })
    for (const name of expectNonEmpty(TIER_NAMES, "TIER_NAMES")) {
      expect(getTierDefinition(name).settings).toEqual(getTierSettings(name))
    }
  })

  it("getPlannedChecks(name) lists nothing at basic", () => {
    expect(getPlannedChecks("basic")).toEqual([])
  })

  it("getPlannedChecks(name) lists DocsFragments, GithubActions and GitHygiene at app", () => {
    expect(getPlannedChecks("app").map(({ id, tier }) => [id, tier])).toEqual([
      ["DocsFragments", "app"],
      ["GithubActions", "app"],
      ["GitHygiene", "app"],
    ])
  })

  it("getPlannedChecks(name) adds PackedConsumer and EngineMatrix at library", () => {
    expect(getPlannedChecks("library").map(({ id, tier }) => [id, tier])).toEqual([
      ["DocsFragments", "app"],
      ["GithubActions", "app"],
      ["GitHygiene", "app"],
      ["PackedConsumer", "library"],
      ["EngineMatrix", "library"],
    ])
  })

  it("getPlannedChecks(name) adds Suppressions, SecurityDevDeps and CleanCheckout at strict", () => {
    expect(getPlannedChecks("strict").map(({ id }) => id)).toEqual([
      "DocsFragments",
      "GithubActions",
      "GitHygiene",
      "PackedConsumer",
      "EngineMatrix",
      "Suppressions",
      "SecurityDevDeps",
      "CleanCheckout",
    ])
    expect(
      getPlannedChecks("strict")
        .slice(5)
        .every(({ tier }) => tier === "strict"),
    ).toBe(true)
  })

  it("gives every planned check a reason of one sentence, 25 words or fewer", () => {
    for (const { id, reason } of expectNonEmpty(
      getPlannedChecks("strict"),
      'getPlannedChecks("strict")',
    )) {
      expect(reason, id).toMatch(/^[A-Z`].*\.$/)
      expect(reason.slice(0, -1), id).not.toMatch(/\.\s/)
      expect(reason.split(/\s+/).length, id).toBeLessThanOrEqual(25)
      expect(reason, id).not.toMatch(/—| -- /)
    }
  })

  it("LIBRARY_ONLY_CHECKS names Packaging, TypeResolution, BundledDependencies and QuickStart", () => {
    expect(LIBRARY_ONLY_CHECKS).toEqual([
      "Packaging",
      "TypeResolution",
      "BundledDependencies",
      "QuickStart",
    ])
    expect(getTierDefinition("library").adds).toEqual(LIBRARY_ONLY_CHECKS)
  })

  it("no planned check id is also a tier check id", () => {
    const tierIds = new Set<string>(getTierChecks("strict"))
    expect(getPlannedChecks("strict").filter(({ id }) => tierIds.has(id))).toEqual([])
  })

  it("rejects a tier name it does not know, naming the four it does", () => {
    for (const lookup of [getTierDefinition, getTierChecks, getTierSettings, getPlannedChecks]) {
      expect(() => lookup("fleet" as TierName)).toThrow(
        new TypeError('Unknown tier "fleet". The tiers are basic, app, library, strict.'),
      )
    }
    // An inherited property name must not pass for a tier.
    expect(() => getTierChecks("toString" as TierName)).toThrow(TypeError)
  })
})

describe("getTierFactoryName", () => {
  it("names the factory repo-contract/tiers exports for each tier", () => {
    const tiers: Record<string, unknown> = { ...tierExports }
    expect(TIER_NAMES.map(getTierFactoryName)).toEqual([
      "createBasicTier",
      "createAppTier",
      "createLibraryTier",
      "createStrictTier",
    ])
    for (const name of expectNonEmpty(TIER_NAMES, "TIER_NAMES"))
      expect(typeof tiers[getTierFactoryName(name)], name).toBe("function")
  })
})
