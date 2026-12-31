import type * as FsPromises from "node:fs/promises"
import { afterEach, describe, expect, it, vi } from "vitest"
import * as presets from "../../../src/presets/index.js"
import type { CheckDefinitionConfig, CheckEvidence, PolicyContext } from "../../../src/types.js"
import { enoentEvidence, fakeCheckEvidence, fakeContext } from "./fixtures.js"

/**
 * Every failure a preset reports names a next step: `fix.command` or `fix.docs`. The list is
 * the presets that exist in src/presets, so a preset added later brings its own test.
 */
const files = vi.hoisted(() => ({ text: "", mtimeMs: 0 }))
vi.mock("node:fs/promises", async (original) => {
  const { openOver, realpathOver } = await import("../../helpers/open-over-read-file.js")
  const readFile = () => Promise.resolve(files.text)
  return {
    ...(await original<typeof FsPromises>()),
    readFile,
    open: openOver(readFile),
    realpath: realpathOver,
    stat: () => Promise.resolve({ mtimeMs: files.mtimeMs }),
  }
})
afterEach(() => {
  files.text = ""
})

const STARTED = "2026-01-01T00:00:00.000Z"
const metric = { total: 10, covered: 10, skipped: 0, pct: 100 }

interface Case {
  readonly check: CheckDefinitionConfig
  /** A report a clean run writes to disk. */
  readonly file?: unknown
  /** A report a clean run prints. */
  readonly stdout?: unknown
}

const CASES: Readonly<Record<string, Case>> = {
  createAiReviewCheck: {
    check: presets.createAiReviewCheck({ agent: ["agent"] }),
    stdout: { findings: [], summary: { score: 1 } },
  },
  createArethetypeswrongCheck: {
    check: presets.createArethetypeswrongCheck(),
    stdout: { problems: {} },
  },
  createBrokenLinksCheck: {
    check: presets.createBrokenLinksCheck(),
    stdout: { passed: true, links: [] },
  },
  createBundledDependenciesCheck: {
    check: presets.createBundledDependenciesCheck(),
    stdout: { readable: true, fields: {}, dependencies: [] },
  },
  createCommitlintCheck: { check: presets.createCommitlintCheck() },
  createCoverageCheck: {
    check: presets.createCoverageCheck(),
    stdout: {
      total: { lines: metric, statements: metric, functions: metric, branches: metric },
      modifiedAt: Date.parse(STARTED),
    },
  },
  createCrapCheck: { check: presets.createCrapCheck(), file: { functions: [] } },
  createDeadCodeCheck: { check: presets.createDeadCodeCheck(), stdout: { issues: [] } },
  createDistNoUrlsCheck: {
    check: presets.createDistNoUrlsCheck(),
    stdout: { dirExists: true, filesScanned: 1, findings: [] },
  },
  createDuplicationCheck: {
    check: presets.createDuplicationCheck(),
    file: { duplicates: [], statistics: { total: { percentage: 0, lines: 9, sources: 1 } } },
  },
  createE2eCheck: {
    check: presets.createE2eCheck(),
    stdout: { stats: { expected: 1, unexpected: 0, flaky: 0 } },
  },
  createFormatCheck: { check: presets.createFormatCheck() },
  createLicenseCheck: { check: presets.createLicenseCheck() },
  createLintCheck: { check: presets.createLintCheck(), stdout: [] },
  createMarkdownlintCheck: { check: presets.createMarkdownlintCheck(), file: [] },
  createMutationCheck: {
    check: presets.createMutationCheck(),
    stdout: {
      schemaVersion: 1,
      state: "nothing-to-mutate",
      message: "Mutation: nothing to mutate.",
      report: "",
      exitCode: null,
      shard: null,
      mutate: null,
      timeouts: { rerun: 0, caught: 0 },
      survivors: { rerun: 0, killed: 0, failed: 0 },
      inputs: null,
      tree: null,
    },
  },
  createNpmScriptCheck: {
    check: presets.createNpmScriptCheck({ script: "x" }),
    stdout: {
      schemaVersion: 1,
      script: "x",
      state: "ran",
      exitCode: 0,
      timedOut: false,
      changed: [],
      output: "",
    },
  },
  createPublintCheck: { check: presets.createPublintCheck() },
  createQuickStartCheck: {
    check: presets.createQuickStartCheck(),
    stdout: { schemaVersion: 1, state: "passed", readme: "README.md", commands: [] },
  },
  createSbomCheck: {
    check: presets.createSbomCheck({ write: true }),
    stdout: { ok: true, documents: [] },
  },
  createSecurityDepsCheck: {
    check: presets.createSecurityDepsCheck(),
    stdout: {
      metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0 } },
      vulnerabilities: {},
    },
  },
  createSecuritySecretsCheck: { check: presets.createSecuritySecretsCheck(), file: [] },
  createStylelintCheck: { check: presets.createStylelintCheck(), stdout: [] },
  createTestCheck: {
    check: presets.createTestCheck(),
    file: {
      numFailedTests: 0,
      numFailedTestSuites: 0,
      numPassedTests: 1,
      numTotalTests: 1,
      numTotalTestSuites: 1,
      testResults: [],
    },
  },
  createTypecheckCheck: { check: presets.createTypecheckCheck() },
}

/** The presets exported when this test was written. */
const EXISTING = [
  "createAiReviewCheck",
  "createArethetypeswrongCheck",
  "createBrokenLinksCheck",
  "createBundledDependenciesCheck",
  "createCommitlintCheck",
  "createCoverageCheck",
  "createCrapCheck",
  "createDeadCodeCheck",
  "createDistNoUrlsCheck",
  "createDuplicationCheck",
  "createE2eCheck",
  "createFormatCheck",
  "createLicenseCheck",
  "createLintCheck",
  "createMarkdownlintCheck",
  "createMutationCheck",
  "createNpmScriptCheck",
  "createPublintCheck",
  "createQuickStartCheck",
  "createSbomCheck",
  "createSecurityDepsCheck",
  "createSecuritySecretsCheck",
  "createStylelintCheck",
  "createTestCheck",
  "createTypecheckCheck",
]

/** A tool that exits 70 after printing a report that reads clean: a failure every preset reports. */
async function crashed(entry: Case): Promise<ReturnType<CheckDefinitionConfig["policy"]>> {
  files.text = JSON.stringify(entry.file ?? null)
  files.mtimeMs = Date.parse(STARTED) + 500
  const printed = entry.stdout
  const result: CheckEvidence = fakeCheckEvidence({
    exitCode: 70,
    startedAt: STARTED,
    stderr: "tool crashed",
    stdout: printed === undefined ? "" : JSON.stringify(printed),
    ...(printed === undefined
      ? {}
      : { output: { format: "json" as const, success: true as const, value: printed } }),
  })
  const dependencies = { tests: fakeCheckEvidence({ startedAt: STARTED }) }
  const context: PolicyContext = { ...fakeContext(result), dependencies }
  return entry.check.policy(context)
}

describe("every preset failure names a next step", () => {
  it("covers every preset that exists", () => {
    expect(Object.keys(CASES).sort()).toEqual([...EXISTING].sort())
    expect(Object.keys(presets).sort()).toEqual(expect.arrayContaining([...EXISTING].sort()))
  })

  it.each(Object.entries(CASES))("%s: a crashed tool fails with a fix", async (_name, entry) => {
    const result = await crashed(entry)
    expect(result.outcome).toBe("fail")
    expect(result.fix?.command ?? result.fix?.docs).toMatch(/\S/)
  })

  it.each(Object.entries(CASES))("%s: a missing tool fails with a fix", async (_name, entry) => {
    const result = await entry.check.policy(fakeContext(enoentEvidence("tool")))
    expect(result.outcome).toBe("fail")
    expect(result.fix?.command ?? result.fix?.docs).toMatch(/\S/)
  })

  it.each(Object.entries(CASES))(
    "%s: a guide link points at a Guide heading",
    async (_name, entry) => {
      const result = await crashed(entry)
      const docs = result.fix?.docs
      // A failure without a guide link names a command instead, so every case asserts something.
      if (docs === undefined) expect(result.fix?.command ?? "").toMatch(/\S/)
      else {
        expect(docs).toMatch(
          /^https:\/\/github\.com\/MaverickCER\/repo-contract\/blob\/main\/GUIDE\.md#[a-z0-9-]+$/,
        )
      }
    },
  )
})
