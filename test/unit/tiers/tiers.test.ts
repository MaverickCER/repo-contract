import { describe, expect, it, vi } from "vitest"
import { createCommitlintCheck } from "../../../src/presets/commitlint.js"
import { COVERAGE_VITEST_ARGS } from "../../../src/presets/coverage.js"
import { createFormatCheck } from "../../../src/presets/format.js"
import { createTestCheck as testPreset } from "../../../src/presets/test.js"
import {
  getPlannedChecks,
  TIER_NAMES,
  getTierChecks,
  getTierFactoryName,
} from "../../../src/tiers/catalog.js"
import {
  createAppTier,
  createBasicTier,
  createLibraryTier,
  createStrictTier,
  createTier,
} from "../../../src/tiers/tiers.js"
import type { TierName, TierOverrides } from "../../../src/tiers/types.js"
import type { CheckDefinitionConfig, PolicyResult } from "../../../src/types.js"
import { fakeCheckEvidence, fakeContext } from "../presets/fixtures.js"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

// Each factory preset is faked so a test can read back the options the tier passed it. One shared
// policy keeps two builds of the same tier deeply equal.
const { fakePreset } = vi.hoisted(() => {
  const policy = (): PolicyResult => ({ outcome: "pass", rationale: "Fake preset passed." })
  return {
    fakePreset: (preset: string) =>
      vi.fn((options?: unknown) => ({ run: [preset], policy, options })),
  }
})

vi.mock("../../../src/presets/coverage.js", () => ({
  createCoverageCheck: fakePreset("createCoverageCheck"),
  COVERAGE_VITEST_ARGS: ["--coverage.enabled=true"],
}))
vi.mock("../../../src/presets/crap.js", () => ({ createCrapCheck: fakePreset("createCrapCheck") }))
vi.mock("../../../src/presets/mutation.js", () => ({
  createMutationCheck: fakePreset("createMutationCheck"),
}))
vi.mock("../../../src/presets/npm-script.js", () => ({
  createNpmScriptCheck: fakePreset("createNpmScriptCheck"),
}))
vi.mock("../../../src/presets/duplication.js", () => ({
  createDuplicationCheck: fakePreset("createDuplicationCheck"),
}))
vi.mock("../../../src/presets/broken-links.js", () => ({
  createBrokenLinksCheck: fakePreset("createBrokenLinksCheck"),
}))
vi.mock("../../../src/presets/markdownlint.js", () => ({
  createMarkdownlintCheck: fakePreset("createMarkdownlintCheck"),
}))
vi.mock("../../../src/presets/security-deps.js", () => ({
  createSecurityDepsCheck: fakePreset("createSecurityDepsCheck"),
}))
vi.mock("../../../src/presets/arethetypeswrong.js", () => ({
  createArethetypeswrongCheck: fakePreset("createArethetypeswrongCheck"),
}))
vi.mock("../../../src/presets/dist-no-urls.js", () => ({
  createDistNoUrlsCheck: fakePreset("createDistNoUrlsCheck"),
}))
vi.mock("../../../src/presets/quick-start.js", () => ({
  createQuickStartCheck: fakePreset("createQuickStartCheck"),
}))
vi.mock("../../../src/presets/dead-code.js", () => ({
  createDeadCodeCheck: fakePreset("createDeadCodeCheck"),
}))
vi.mock("../../../src/presets/lint.js", () => ({ createLintCheck: fakePreset("createLintCheck") }))
vi.mock("../../../src/presets/commitlint.js", () => ({
  createCommitlintCheck: fakePreset("createCommitlintCheck"),
}))
vi.mock("../../../src/tiers/not-applicable.js", () => ({
  passWhenPrivate: (id: string, check: CheckDefinitionConfig) => ({ ...check, wrappedAs: id }),
}))

/**
 * @param check - a check a fake preset built.
 * @returns the options the tier passed that preset.
 */
function optionsOf(check: unknown): unknown {
  return (check as { options?: unknown }).options
}

/**
 * @param check - a check a tier built.
 * @returns what its policy decides on a clean, completed run.
 */
async function verdictOf(check: CheckDefinitionConfig): Promise<PolicyResult> {
  return check.policy(fakeContext(fakeCheckEvidence({ command: "node" })))
}

/**
 * A preset factory returns a new check, and a new policy, on every call, so a tier's check cannot be the same object
 * as the preset's. It must judge the same way: this runs both policies on a passing and a failing run.
 * @param check - a check a tier built.
 * @param preset - the preset check it should judge like.
 * @returns each policy's verdict on exit 0 and on exit 1, the tier's first.
 */
async function verdictsOf(
  check: CheckDefinitionConfig,
  preset: CheckDefinitionConfig,
): Promise<[PolicyResult[], PolicyResult[]]> {
  const runs = [0, 1].map((exitCode) =>
    fakeContext(fakeCheckEvidence({ command: "node", exitCode })),
  )
  return [
    await Promise.all(runs.map((run) => Promise.resolve(check.policy(run)))),
    await Promise.all(runs.map((run) => Promise.resolve(preset.policy(run)))),
  ]
}

const BUILDERS = {
  basic: createBasicTier,
  app: createAppTier,
  library: createLibraryTier,
  strict: createStrictTier,
} as const satisfies Record<TierName, () => unknown>

describe("R1 tiers: basic, app, library, strict", () => {
  it("createBasicTier() returns Format, Lint, Typecheck, Tests, SecuritySecrets and SecurityDeps in that order", () => {
    expect(Object.keys(createBasicTier().checks)).toEqual([
      "Format",
      "Lint",
      "Typecheck",
      "Tests",
      "SecuritySecrets",
      "SecurityDeps",
    ])
  })

  it("createAppTier() returns basic's checks then Build, DeadCode, Duplication, Licenses, DocsLinks and Coverage", () => {
    expect(Object.keys(createAppTier().checks)).toEqual([
      ...Object.keys(createBasicTier().checks),
      "Build",
      "DeadCode",
      "Duplication",
      "Licenses",
      "DocsLinks",
      "Coverage",
    ])
  })

  it("createLibraryTier() returns app's checks then Packaging, TypeResolution, BundledDependencies and QuickStart", () => {
    expect(Object.keys(createLibraryTier().checks)).toEqual([
      ...Object.keys(createAppTier().checks),
      "Packaging",
      "TypeResolution",
      "BundledDependencies",
      "QuickStart",
    ])
  })

  it("createStrictTier() returns library's checks then Crap, DistNoUrls, DocsMarkdown, Commits and Mutation", () => {
    expect(Object.keys(createStrictTier().checks)).toEqual([
      ...Object.keys(createLibraryTier().checks),
      "Crap",
      "DistNoUrls",
      "DocsMarkdown",
      "Commits",
      "Mutation",
    ])
  })

  it("each tier's checks match getTierChecks(name) and tier.checks", () => {
    for (const name of expectNonEmpty(TIER_NAMES, "TIER_NAMES")) {
      const config = BUILDERS[name]()
      expect(Object.keys(config.checks)).toEqual(getTierChecks(name))
      expect(config.tier.checks).toEqual(getTierChecks(name))
      expect(config.tier.name).toBe(name)
    }
  })

  it("createAppTier() sets Duplication to 2% and Coverage to 80 on lines and statements", () => {
    for (const config of [createAppTier(), createLibraryTier()]) {
      expect(optionsOf(config.checks.Duplication)).toEqual({ maxPercentage: 2 })
      expect(optionsOf(config.checks.Coverage)).toEqual({
        thresholds: { lines: 80, statements: 80 },
      })
    }
  })

  it("createStrictTier() sets Coverage to 80 on all four metrics, Duplication to 0.75%, Crap to 30 and 20, Mutation to 80", () => {
    const { checks } = createStrictTier()
    expect(optionsOf(checks.Coverage)).toEqual({
      thresholds: { lines: 80, statements: 80, functions: 80, branches: 80 },
    })
    expect(optionsOf(checks.Duplication)).toEqual({ maxPercentage: 0.75 })
    expect(optionsOf(checks.Crap)).toEqual({ threshold: 30, maxComplexity: 20 })
    expect(optionsOf(checks.Mutation)).toEqual({ minScore: 80 })
  })

  it("createStrictTier() fails DocsLinks on any link left rate-limited; createAppTier() and createLibraryTier() let them warn", () => {
    expect(optionsOf(createStrictTier().checks.DocsLinks)).toMatchObject({ maxRateLimited: 0 })
    for (const config of [createAppTier(), createLibraryTier()]) {
      expect(optionsOf(config.checks.DocsLinks)).not.toHaveProperty("maxRateLimited")
    }
    expect(createStrictTier({ DocsLinks: { maxRateLimited: 3 } }).tier.settings.DocsLinks).toEqual({
      maxRateLimited: 3,
    })
    expect(
      createStrictTier({ DocsLinks: { maxRateLimited: undefined } }).tier.settings.DocsLinks,
    ).toStrictEqual({})
    expect(createAppTier().tier.settings.DocsLinks).toEqual({})
  })

  it("passes the documented defaults to the other configurable checks", () => {
    const { checks } = createStrictTier()
    expect(optionsOf(checks.SecurityDeps)).toEqual({
      registry: ".repo-contract/exceptions/security-deps.json",
    })
    expect(optionsOf(checks.Build)).toEqual({ script: "build", whenMissing: "skip" })
    expect(optionsOf(checks.DocsLinks)).toEqual({
      start: [
        { path: "README.md", mode: "markdown" },
        { path: "docs", mode: "html" },
      ],
      maxRateLimited: 0,
    })
    expect(optionsOf(checks.DocsMarkdown)).toEqual({
      globs: ["*.md", "docs/**/*.md"],
      verdict: "exit-code",
    })
    // TypeResolution judges every resolution unless told otherwise.
    for (const id of [
      "Lint",
      "DeadCode",
      "TypeResolution",
      "QuickStart",
      "DistNoUrls",
      "Commits",
    ]) {
      expect(optionsOf(checks[id as keyof typeof checks]), id).toEqual({})
    }
  })

  it("Format checks formatting with prettier --check and keeps the format preset's policy", async () => {
    const { Format } = createBasicTier().checks
    expect(Format.run).toEqual(["prettier", "--check", "."])
    const [tier, preset] = await verdictsOf(Format, createFormatCheck())
    expect(tier).toEqual(preset)
    expect(tier.map((verdict) => verdict.outcome)).toEqual(["pass", "fail"])
  })

  it("adds the coverage flags to Tests alone, never to another fixed check", () => {
    const { checks } = createStrictTier()
    expect(checks.Format.run).toEqual(["prettier", "--check", "."])
    for (const id of ["Typecheck", "SecuritySecrets", "Licenses"] as const) {
      expect(checks[id].run, id).not.toEqual(expect.arrayContaining([...COVERAGE_VITEST_ARGS]))
    }
  })

  it("Tests writes the coverage reports Coverage and Crap read (COVERAGE_VITEST_ARGS) from app upward", async () => {
    expect(createBasicTier().checks.Tests.run).toEqual(testPreset().run)
    for (const config of [createAppTier(), createLibraryTier(), createStrictTier()]) {
      expect(config.checks.Tests.run).toEqual([
        ...(testPreset().run as readonly string[]),
        "--coverage.enabled=true",
      ])
      expect(config.checks.Tests.run).toEqual(expect.arrayContaining([...COVERAGE_VITEST_ARGS]))
      const [tier, preset] = await verdictsOf(config.checks.Tests, testPreset())
      expect(tier).toEqual(preset)
    }
  })

  it("Coverage depends on Tests, and Crap depends on Coverage", () => {
    const { checks } = createStrictTier()
    const dependencies = Object.entries(checks)
      .filter(([, check]) => check.dependsOn !== undefined)
      .map(([id, check]) => [id, check.dependsOn])
    expect(dependencies).toEqual([
      ["Coverage", ["Tests"]],
      ["Crap", ["Coverage"]],
    ])
    for (const [id, check] of expectNonEmpty(Object.entries(checks), "the checks")) {
      expect("dependsOn" in check, id).toBe(id === "Coverage" || id === "Crap")
    }
  })

  it("Mutation is isolated and declared last; Build is isolated too", () => {
    const { checks } = createStrictTier()
    expect(Object.keys(checks).at(-1)).toBe("Mutation")
    const isolated = Object.entries(checks)
      .filter(([, check]) => check.isolated === true)
      .map(([id]) => id)
    expect(isolated).toEqual(["Build", "Mutation"])
  })

  it("wraps only the four library-only checks to pass on a private package", () => {
    const wrapped = Object.entries(createStrictTier().checks)
      .filter(([, check]) => "wrappedAs" in check)
      .map(([id, check]) => [id, (check as { wrappedAs?: string }).wrappedAs])
    expect(wrapped).toEqual([
      ["Packaging", "Packaging"],
      ["TypeResolution", "TypeResolution"],
      ["BundledDependencies", "BundledDependencies"],
      ["QuickStart", "QuickStart"],
    ])
  })

  it("an options override merges over the tier's options for that check and is recorded in tier.overrides", () => {
    const overrides = {
      DocsLinks: { start: "docs" },
      TypeResolution: { ignoreResolutions: ["node10"] },
    } as const
    const config = createStrictTier(overrides)
    // A key the override names replaces the tier's value for that key whole; the others stay.
    expect(optionsOf(config.checks.DocsLinks)).toEqual({ start: "docs", maxRateLimited: 0 })
    expect(optionsOf(config.checks.TypeResolution)).toEqual({ ignoreResolutions: ["node10"] })
    expect(config.tier.overrides).toBe(overrides)
    expect(config.tier.off).toEqual([])
  })

  it("keeps the tier's duplication budget when an override only narrows the path", () => {
    expect(
      optionsOf(createStrictTier({ Duplication: { path: "src" } }).checks.Duplication),
    ).toEqual({
      maxPercentage: 0.75,
      path: "src",
    })
    expect(optionsOf(createAppTier({ Duplication: { path: "src" } }).checks.Duplication)).toEqual({
      maxPercentage: 2,
      path: "src",
    })
    expect(createStrictTier({ Duplication: { path: "src" } }).tier.settings.Duplication).toEqual({
      maxPercentage: 0.75,
    })
  })

  it("keeps the tier's markdown globs and verdict when an override only names a config", () => {
    expect(
      optionsOf(
        createStrictTier({ DocsMarkdown: { config: ".markdownlint.jsonc" } }).checks.DocsMarkdown,
      ),
    ).toEqual({
      globs: ["*.md", "docs/**/*.md"],
      verdict: "exit-code",
      config: ".markdownlint.jsonc",
    })
  })

  it("keeps the tier's registry when a SecurityDeps override is empty, and drops it on registry: false", () => {
    expect(optionsOf(createBasicTier({ SecurityDeps: {} }).checks.SecurityDeps)).toEqual({
      registry: ".repo-contract/exceptions/security-deps.json",
    })
    expect(
      optionsOf(createBasicTier({ SecurityDeps: { registry: false } }).checks.SecurityDeps),
    ).toEqual({
      registry: false,
    })
  })

  it("keeps the tier's Crap and Mutation settings an override leaves out", () => {
    const { checks } = createStrictTier({ Crap: { src: "lib" }, Mutation: { shard: "1/4" } })
    expect(optionsOf(checks.Crap)).toEqual({ threshold: 30, maxComplexity: 20, src: "lib" })
    expect(optionsOf(checks.Mutation)).toEqual({ minScore: 80, shard: "1/4" })
  })

  it("merges a Coverage override's thresholds per metric and its other options over the tier's", () => {
    expect(
      optionsOf(
        createStrictTier({
          Coverage: { thresholds: { branches: 70 }, summary: "out/summary.json" },
        }).checks.Coverage,
      ),
    ).toEqual({
      summary: "out/summary.json",
      thresholds: { lines: 80, statements: 80, functions: 80, branches: 70 },
    })
    expect(
      optionsOf(createAppTier({ Coverage: { summary: "out/summary.json" } }).checks.Coverage),
    ).toEqual({
      summary: "out/summary.json",
      thresholds: { lines: 80, statements: 80 },
    })
  })

  // Each value sits in its own row: a bare [] row would spread to no argument at all.
  // The coverage preset is mocked in this file; define-tier.test.ts runs the real one, which refuses these.
  it.each([[5], ["x"], [null], [[]]])(
    "hands Coverage thresholds that are not an object (%j) to the preset unmerged",
    (thresholds) => {
      expect(
        optionsOf(createAppTier({ Coverage: { thresholds } as never }).checks.Coverage),
      ).toEqual({
        thresholds,
      })
    },
  )

  it("keeps the tier's thresholds when a Coverage override sets them to undefined", () => {
    expect(
      optionsOf(createAppTier({ Coverage: { thresholds: undefined } }).checks.Coverage),
    ).toEqual({
      thresholds: { lines: 80, statements: 80 },
    })
  })

  it("lays a Build override over the build script defaults, since createNpmScriptCheck needs a script", () => {
    expect(optionsOf(createAppTier({ Build: { timeoutMs: 60_000 } }).checks.Build)).toEqual({
      script: "build",
      whenMissing: "skip",
      timeoutMs: 60_000,
    })
    expect(
      optionsOf(createAppTier({ Build: { script: "compile", whenMissing: "fail" } }).checks.Build),
    ).toEqual({
      script: "compile",
      whenMissing: "fail",
    })
    expect(createAppTier({ Build: { script: "compile" } }).checks.Build.isolated).toBe(true)
  })

  it("keeps Mutation isolated and Coverage and Crap ordered under an options override", () => {
    const { checks } = createStrictTier({
      Mutation: { minScore: 100 },
      Coverage: { summary: "x.json" },
      Crap: { threshold: 15 },
    })
    expect(checks.Mutation.isolated).toBe(true)
    expect(checks.Coverage.dependsOn).toEqual(["Tests"])
    expect(checks.Crap.dependsOn).toEqual(["Coverage"])
  })

  it("a false override keeps the check in checks and makes it pass with a rationale naming the override", async () => {
    vi.mocked(createCommitlintCheck).mockClear()
    const { checks } = createStrictTier({ Commits: false })
    expect(Object.keys(checks)).toEqual(getTierChecks("strict"))
    expect(createCommitlintCheck).not.toHaveBeenCalled()
    expect(checks.Commits.run).toEqual(["node", "-e", ""])
    expect(await verdictOf(checks.Commits)).toEqual({
      outcome: "pass",
      skipped: true,
      rationale:
        "Commits is off: the createStrictTier() overrides set Commits: false, so its tool did not run.",
    })
  })

  it("a turned-off check still fails when even its no-op process ends abnormally", async () => {
    const { checks } = createBasicTier({ Lint: false })
    const result = await checks.Lint.policy(
      fakeContext(fakeCheckEvidence({ command: "node", exitCode: null, status: "timed_out" })),
    )
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toMatch(/^node did not finish/)
  })

  it("a turned-off check drops its scheduling, and checks that depend on it keep their dependsOn", () => {
    const { checks } = createStrictTier({ Coverage: false, Mutation: false, Build: false })
    expect(checks.Coverage.dependsOn).toBeUndefined()
    expect(checks.Crap.dependsOn).toEqual(["Coverage"])
    expect(checks.Mutation.isolated).toBeUndefined()
    expect(checks.Build.isolated).toBeUndefined()
  })

  it("a false override lists the id in tier.off, in schedule order", () => {
    expect(createStrictTier({ Mutation: false, Commits: false, Lint: false }).tier.off).toEqual([
      "Lint",
      "Commits",
      "Mutation",
    ])
    expect(createBasicTier().tier.off).toEqual([])
  })

  it("treats an override left undefined as no override", () => {
    const config = createStrictTier({ Commits: undefined, Duplication: undefined })
    expect(config.tier.off).toEqual([])
    expect(optionsOf(config.checks.Duplication)).toEqual({ maxPercentage: 0.75 })
  })

  it("an override for a check the tier does not contain is rejected", () => {
    expect(() =>
      createBasicTier({ Coverage: { thresholds: {} } } as TierOverrides<"Format">),
    ).toThrow(
      new TypeError(
        'createBasicTier() has no check "Coverage". Its checks are Format, Lint, Typecheck, Tests, SecuritySecrets, SecurityDeps.',
      ),
    )
    expect(() => createAppTier({ Mutation: false } as TierOverrides<"Format">)).toThrow(
      /^createAppTier\(\) has no check "Mutation"\./,
    )
    expect(() => createStrictTier({ Fleet: false } as TierOverrides)).toThrow(TypeError)
  })

  it("rejects an override that is neither false nor an options object", () => {
    for (const value of [true, null, "off", 0, ["src"]]) {
      expect(
        () => createStrictTier({ Lint: value } as unknown as TierOverrides),
        String(value),
      ).toThrow(new TypeError("The Lint override must be an options object or false."))
    }
  })

  it("rejects options for a check that takes none", () => {
    for (const id of [
      "Format",
      "Typecheck",
      "Tests",
      "SecuritySecrets",
      "Licenses",
      "Packaging",
      "BundledDependencies",
    ]) {
      expect(() => createStrictTier({ [id]: {} }), id).toThrow(
        new TypeError(`${id} takes no options. Pass ${id}: false to turn it off.`),
      )
    }
  })

  it("tier.settings is the tier's defaults with the overrides applied", () => {
    expect(createStrictTier().tier.settings).toEqual({
      Coverage: { lines: 80, statements: 80, functions: 80, branches: 80 },
      Duplication: { maxPercentage: 0.75 },
      Crap: { threshold: 30, maxComplexity: 20 },
      Mutation: { minScore: 80 },
      DocsLinks: { maxRateLimited: 0 },
    })
    expect(
      createStrictTier({
        Coverage: { thresholds: { branches: 70 } },
        Duplication: { maxPercentage: 1 },
        Crap: { threshold: 40 },
        Mutation: { minScore: 100 },
      }).tier.settings,
    ).toEqual({
      Coverage: { lines: 80, statements: 80, functions: 80, branches: 70 },
      Duplication: { maxPercentage: 1 },
      Crap: { threshold: 40, maxComplexity: 20 },
      Mutation: { minScore: 100 },
      DocsLinks: { maxRateLimited: 0 },
    })
  })

  it("tier.settings keeps the tier's value for a setting an override leaves out", () => {
    const { settings } = createStrictTier({
      Duplication: { path: "src" },
      Crap: { src: "lib", maxComplexity: 10 },
      Mutation: { shard: "1/4" },
    }).tier
    expect(settings.Duplication).toEqual({ maxPercentage: 0.75 })
    expect(settings.Crap).toEqual({ threshold: 30, maxComplexity: 10 })
    expect(settings.Mutation).toEqual({ minScore: 80 })
  })

  it("tier.settings reports the preset's own default for a setting an override sets to undefined", () => {
    const { settings } = createStrictTier({
      Duplication: { maxPercentage: undefined },
      Crap: { threshold: undefined, maxComplexity: undefined },
      Mutation: { minScore: undefined },
      Coverage: { thresholds: { functions: undefined } },
    }).tier
    // The preset reads an undefined option as its own default, so the settings must too.
    expect(settings.Duplication).toEqual({ maxPercentage: 0 })
    expect(settings.Crap).toEqual({ threshold: 30, maxComplexity: 20 })
    expect(settings.Mutation).toEqual({ minScore: 80 })
    // Coverage judges no metric left undefined, so the metric is simply absent.
    expect(settings.Coverage.functions).toBeUndefined()
    expect(settings.Coverage.branches).toBe(80)
  })

  it("tier.settings keeps the defaults for a check turned off", () => {
    expect(createStrictTier({ Coverage: false, Mutation: false }).tier.settings).toEqual(
      createStrictTier().tier.settings,
    )
  })

  it("tier.planned lists the phase-2 checks at this tier and below", () => {
    for (const name of expectNonEmpty(TIER_NAMES, "TIER_NAMES")) {
      expect(BUILDERS[name]().tier.planned).toEqual(getPlannedChecks(name))
    }
  })

  it("createTier(name) builds the same config as the named function", () => {
    const overrides = { Coverage: { thresholds: { branches: 70 } }, Duplication: { path: "src" } }
    expect(createTier("strict", overrides)).toEqual(createStrictTier(overrides))
    expect(createTier("app", overrides)).toEqual(createAppTier(overrides))
    expect(createTier("library")).toEqual(createLibraryTier())
    expect(createTier("basic")).toEqual(createBasicTier())
  })

  it("every tier rejects overrides that are not an object, naming the tier", () => {
    for (const name of expectNonEmpty(TIER_NAMES, "TIER_NAMES")) {
      for (const value of [null, 42, "Lint", ["Lint"]]) {
        const message = new TypeError(
          `${getTierFactoryName(name)}() takes an object of overrides keyed by check id.`,
        )
        expect(() => BUILDERS[name](value as unknown as TierOverrides<"Format">), name).toThrow(
          message,
        )
        expect(() => createTier(name, value as unknown as TierOverrides), name).toThrow(message)
      }
    }
  })

  it("createTier(name) rejects a tier it does not know", () => {
    expect(() => createTier("fleet" as TierName)).toThrow(
      new TypeError('Unknown tier "fleet". The tiers are basic, app, library, strict.'),
    )
  })
})
