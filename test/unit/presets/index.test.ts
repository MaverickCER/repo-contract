import { describe, expect, it } from "vitest"
import { defineRepoContract, runRepoContract } from "../../../src/index.js"
import * as presets from "../../../src/presets/index.js"
import type { CheckDefinitionConfig, CheckStatus, PolicyResult } from "../../../src/types.js"
import { testEnv } from "../../helpers/test-env.js"
import { testSpawn } from "../../helpers/test-spawn.js"
import { fakeCheckEvidence, fakeContext } from "./fixtures.js"

/**
 * A smoke test of the presets barrel itself: every other test file in
 * test/unit/presets/ imports directly from an individual preset module for
 * precision, but nothing else exercises src/presets/index.ts's actual
 * re-exports.
 */
describe("presets barrel (src/presets/index.ts)", () => {
  // Every preset is a factory. These eight take no options; the rest take an options object.
  const NO_OPTIONS = new Set([
    "createSocketCheck",
    "createBundledDependenciesCheck",
    "createE2eCheck",
    "createFormatCheck",
    "createLicenseCheck",
    "createPublintCheck",
    "createSecuritySecretsCheck",
    "createTestCheck",
    "createTypecheckCheck",
  ])

  const factoryPresets: Record<string, () => CheckDefinitionConfig> = {
    createFormatCheck: () => presets.createFormatCheck(),
    createTypecheckCheck: () => presets.createTypecheckCheck(),
    createTestCheck: () => presets.createTestCheck(),
    createE2eCheck: () => presets.createE2eCheck(),
    createSecuritySecretsCheck: () => presets.createSecuritySecretsCheck(),
    createLicenseCheck: () => presets.createLicenseCheck(),
    createPublintCheck: () => presets.createPublintCheck(),
    createBundledDependenciesCheck: () => presets.createBundledDependenciesCheck(),
    createAiReviewCheck: () => presets.createAiReviewCheck({ agent: ["agent"] }),
    createLintCheck: () => presets.createLintCheck(),
    createDeadCodeCheck: () => presets.createDeadCodeCheck(),
    createDuplicationCheck: () => presets.createDuplicationCheck(),
    createStylelintCheck: () => presets.createStylelintCheck(),
    createMarkdownlintCheck: () => presets.createMarkdownlintCheck(),
    createCspellCheck: () => presets.createCspellCheck(),
    createBrokenLinksCheck: () => presets.createBrokenLinksCheck(),
    createDistNoUrlsCheck: () => presets.createDistNoUrlsCheck(),
    createCommitlintCheck: () => presets.createCommitlintCheck(),
    createQuickStartCheck: () => presets.createQuickStartCheck(),
    createSbomCheck: () => presets.createSbomCheck(),
    createArethetypeswrongCheck: () => presets.createArethetypeswrongCheck(),
    createSecurityDepsCheck: () => presets.createSecurityDepsCheck(),
    createCoverageCheck: () => presets.createCoverageCheck(),
    createCrapCheck: () => presets.createCrapCheck(),
    createMutationCheck: () => presets.createMutationCheck(),
    createNpmScriptCheck: () => presets.createNpmScriptCheck({ script: "build" }),
    createAdrGovernanceCheck: () => presets.createAdrGovernanceCheck(),
    createChangesetCheck: () => presets.createChangesetCheck(),
    createCodeownersCheck: () => presets.createCodeownersCheck(),
    createCommandCheck: () => presets.createCommandCheck({ id: "x", run: ["x"] }),
    createEditorconfigCheck: () => presets.createEditorconfigCheck(),
    createEnginesCheck: () => presets.createEnginesCheck(),
    createGithubActionsCheck: () => presets.createGithubActionsCheck(),
    createLockfileCheck: () => presets.createLockfileCheck(),
    createOpenssfScorecardCheck: () => presets.createOpenssfScorecardCheck(),
    createSocketCheck: () => presets.createSocketCheck(),
    createSizeCheck: () => presets.createSizeCheck(),
    createSecurityNetworkCheck: () => presets.createSecurityNetworkCheck(),
    createSuppressionGovernanceCheck: () => presets.createSuppressionGovernanceCheck(),
  }

  it("exports exactly the documented preset names", () => {
    const names = Object.keys(factoryPresets).sort()
    expect(Object.keys(presets).sort()).toEqual(names)
  })

  // Every function the barrel exports is a factory that takes options. A parameter default
  // replaces only undefined, so null must reach the factory's own check, not a property read.
  const factories = Object.entries(presets).filter(
    (entry): entry is [string, (options: unknown) => CheckDefinitionConfig] =>
      typeof entry[1] === "function",
  )

  it("lists every exported factory among the factory presets", () => {
    expect(factories.map(([name]) => name).sort()).toEqual(Object.keys(factoryPresets).sort())
  })

  it("exports only factories", () => {
    expect(factories.length).toBe(Object.keys(presets).length)
  })

  it.each(factories.filter(([name]) => !NO_OPTIONS.has(name)))(
    "%s(null) throws a TypeError naming the preset",
    (name, factory) => {
      expect(() => factory(null)).toThrow(
        new TypeError(`${name}: options must be an object, got null.`),
      )
    },
  )

  it("exports every factory preset as a function returning a { run, policy } shape when called with defaults", () => {
    for (const [name, factory] of Object.entries(factoryPresets)) {
      const preset = factory()
      expect(typeof preset.run === "string" || Array.isArray(preset.run), name).toBe(true)
      expect(typeof preset.policy, name).toBe("function")
    }
  })

  it("does not export internal shared helpers", () => {
    expect("checkDependencyInstalled" in presets).toBe(false)
    expect("evaluateVitestJsonPolicy" in presets).toBe(false)
  })

  it("supports the import + spread + override pattern end to end through defineRepoContract/runRepoContract", async () => {
    const config = defineRepoContract({
      checks: {
        // Spread a preset and override `run` (the documented escape hatch)
        // and `policy`: exactly the pattern the README documents.
        ok: {
          ...presets.createFormatCheck(),
          run: [process.execPath, "-e", "process.exit(0)"],
          policy: ({ result }) =>
            result.exitCode === 0
              ? { outcome: "pass", rationale: "overridden policy: exited 0" }
              : { outcome: "fail", rationale: "overridden policy: expected exit 0" },
        },
      },
      spawn: testSpawn,
      env: testEnv,
    })

    const { verdict } = await runRepoContract(config)

    expect(verdict.passed).toBe(true)
    expect(verdict.checks.ok).toEqual({ outcome: "pass", rationale: "overridden policy: exited 0" })
  })

  it.each([
    ["format", presets.createFormatCheck(), "prettier"],
    ["typecheck", presets.createTypecheckCheck(), "typescript"],
    ["lint", presets.createLintCheck(), "eslint"],
    ["test", presets.createTestCheck(), "vitest"],
    ["e2e", presets.createE2eCheck(), "@playwright/test"],
    ["license", presets.createLicenseCheck(), "licensee"],
    ["publint", presets.createPublintCheck(), "publint"],
    ["arethetypeswrong", presets.createArethetypeswrongCheck(), "@arethetypeswrong/cli"],
    ["deadCode", presets.createDeadCodeCheck(), "knip"],
    ["duplication", presets.createDuplicationCheck(), "jscpd"],
    ["stylelint", presets.createStylelintCheck(), "stylelint"],
    ["markdownlint", presets.createMarkdownlintCheck(), "markdownlint-cli2"],
    ["cspell", presets.createCspellCheck(), "cspell"],
    ["brokenLinks", presets.createBrokenLinksCheck(), "linkinator"],
    ["commitlint", presets.createCommitlintCheck(), "@commitlint/cli"],
    ["securitySecrets", presets.createSecuritySecretsCheck(), "secretlint"],
    ["quickStart", presets.createQuickStartCheck(), "repo-contract"],
  ] as const)(
    "%s reports an actionable missing-dependency failure through a real ENOENT spawn, not just fabricated evidence",
    async (_name, preset, packageName) => {
      const config = defineRepoContract({
        checks: {
          missing: { ...preset, run: ["definitely-not-a-real-binary-repo-contract-preset-test"] },
        },
        spawn: testSpawn,
        env: testEnv,
      })

      const { verdict } = await runRepoContract(config)

      expect(verdict.passed).toBe(false)
      expect(verdict.checks.missing.outcome).toBe("fail")
      expect(verdict.checks.missing.rationale).toContain(`\`${packageName}\``)
    },
  )

  // --- Robustness: no preset policy may ever throw ---
  //
  // A policy that throws is rethrown by run-policies.ts as `PolicyThrewError`
  // and rejects the whole `runRepoContract()` promise; one preset choking on
  // an unexpected tool-output shape (or an abnormal process termination) takes
  // the entire contract run down with it. Every preset must instead classify
  // that as a clean `fail` verdict. These tables drive both checks over every
  // preset the barrel exports, so a new preset is covered the moment it is
  // added to the maps above.
  const ALL_PRESETS: readonly { name: string; config: CheckDefinitionConfig }[] = Object.entries(
    factoryPresets,
  ).map(([name, factory]) => ({ name, config: factory() }))

  function expectWellFormedFail(result: PolicyResult): void {
    expect(["pass", "warn", "fail"]).toContain(result.outcome)
    expect(typeof result.rationale).toBe("string")
    expect(result.rationale.length).toBeGreaterThan(0)
  }

  const ABNORMAL_STATUSES: readonly CheckStatus[] = [
    "timed_out",
    "aborted",
    "host_terminated",
    "signaled",
    "spawn_error",
  ]

  describe.each(ALL_PRESETS)("$name preset: abnormal process termination", ({ config }) => {
    it.each(ABNORMAL_STATUSES)(
      "reports %s as a termination failure, never a fabricated tool verdict or a throw",
      async (status) => {
        const result = await config.policy(
          fakeContext(
            fakeCheckEvidence({ status, exitCode: null, signal: null, stdout: "", stderr: "" }),
          ),
        )
        expect(result.outcome).toBe("fail")
        // The rationale must name the termination cause, not interpret absent
        // output as a tool verdict ("could not be parsed as JSON", etc.).
        expect(result.rationale).toMatch(/did not finish|was terminated|could not be started/i)
      },
    )
  })

  const ADVERSARIAL_JSON: readonly { label: string; value: unknown }[] = [
    { label: "null", value: null },
    { label: "a number", value: 42 },
    { label: "a string", value: "unexpected" },
    { label: "a boolean", value: true },
    { label: "an empty array", value: [] },
    { label: "an array containing null", value: [null] },
    { label: "an array of empty objects", value: [{}] },
    { label: "an empty object", value: {} },
    { label: "an object with unexpected keys", value: { totally: "different" } },
  ]

  const JSON_OUTPUT_PRESETS = ALL_PRESETS.filter(({ config }) => config.output?.format === "json")

  describe.each(JSON_OUTPUT_PRESETS)("$name preset: adversarial parsed output", ({ config }) => {
    it.each(ADVERSARIAL_JSON)(
      "returns a well-formed PolicyResult (never throws) when output.value is $label",
      async ({ value }) => {
        const result = await config.policy(
          fakeContext(
            fakeCheckEvidence({
              exitCode: 0,
              output: { format: "json", success: true, value },
            }),
          ),
        )
        expectWellFormedFail(result)
      },
    )

    it("fails cleanly (never throws) when the requested parse itself failed", async () => {
      const result = await config.policy(
        fakeContext(
          fakeCheckEvidence({
            exitCode: 1,
            output: { format: "json", success: false, error: "Unexpected end of JSON input" },
          }),
        ),
      )
      expect(result.outcome).toBe("fail")
    })

    it("fails cleanly (never throws) when output is absent despite requesting a format", async () => {
      const result = await config.policy(
        fakeContext(fakeCheckEvidence({ exitCode: 0, output: undefined })),
      )
      expect(result.outcome).toBe("fail")
    })
  })

  it("createSecurityDepsCheck has no missing-dependency check: it shells out to npm itself, which cannot be missing in this environment", async () => {
    const config = defineRepoContract({
      checks: {
        missing: {
          ...presets.createSecurityDepsCheck(),
          run: ["definitely-not-a-real-binary-repo-contract-preset-test"],
        },
      },
      spawn: testSpawn,
      env: testEnv,
    })

    const { verdict } = await runRepoContract(config)

    expect(verdict.passed).toBe(false)
    // Falls through to the generic "no vulnerability summary" fail, not an
    // "is required by this preset" message: there's no package name to
    // report installing since `npm` itself is what's assumed present.
    expect(verdict.checks.missing.rationale).not.toContain("is required by this preset")
  })
})
