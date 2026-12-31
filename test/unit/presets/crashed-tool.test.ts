import type * as FsPromises from "node:fs/promises"
import { afterEach, describe, expect, it, vi } from "vitest"
import * as presets from "../../../src/presets/index.js"
import type { CheckDefinitionConfig, CheckEvidence, PolicyContext } from "../../../src/types.js"
import { fakeCheckEvidence, fakeContext } from "./fixtures.js"

/**
 * A tool that crashes may leave an earlier run's clean report on disk, or print a clean-looking
 * report before it dies. No preset may pass or warn on either.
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
  createAdrGovernanceCheck: {
    check: presets.createAdrGovernanceCheck(),
    stdout: {
      baseRef: "origin/main",
      governedFilesTouched: [],
      adrFilesTouched: [],
      commitsScanned: 0,
      referencedAdrNumbers: [],
      resolvedAdrNumbers: [],
      satisfied: true,
    },
  },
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
  createChangesetCheck: {
    check: presets.createChangesetCheck(),
    stdout: { findings: [], summary: "No problems." },
  },
  createCodeownersCheck: {
    check: presets.createCodeownersCheck(),
    stdout: { findings: [], summary: "No problems." },
  },
  createCommandCheck: { check: presets.createCommandCheck({ id: "tool", run: ["tool"] }) },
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
  createEditorconfigCheck: {
    check: presets.createEditorconfigCheck(),
    stdout: { findings: [], summary: "No problems." },
  },
  createEnginesCheck: {
    check: presets.createEnginesCheck(),
    stdout: { findings: [], summary: "No problems." },
  },
  createFormatCheck: { check: presets.createFormatCheck() },
  createGithubActionsCheck: {
    check: presets.createGithubActionsCheck(),
    stdout: { ok: true, filesScanned: 1, findings: [], skipped: [] },
  },
  createLicenseCheck: { check: presets.createLicenseCheck() },
  createLintCheck: { check: presets.createLintCheck(), stdout: [] },
  createLockfileCheck: {
    check: presets.createLockfileCheck(),
    stdout: { findings: [], summary: "No problems." },
  },
  createMarkdownlintCheck: { check: presets.createMarkdownlintCheck(), file: [] },
  createCspellCheck: { check: presets.createCspellCheck() },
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
  createOpenssfScorecardCheck: {
    check: presets.createOpenssfScorecardCheck(),
    stdout: { result: { score: 10, checks: [] } },
  },
  createPublintCheck: { check: presets.createPublintCheck() },
  createSocketCheck: {
    check: presets.createSocketCheck(),
    stdout: { ok: true, data: { healthy: true } },
  },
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
  createSecurityNetworkCheck: {
    check: presets.createSecurityNetworkCheck(),
    stdout: {
      registryPath: ".repo-contract/exceptions/security-network.json",
      filesScanned: 1,
      findings: [],
      activeExceptions: {},
      staleExceptions: [],
      scaffoldedIds: [],
    },
  },
  createSecuritySecretsCheck: { check: presets.createSecuritySecretsCheck(), file: [] },
  createSizeCheck: {
    check: presets.createSizeCheck({ budgets: [{ file: "dist/a.js", maxGzipBytes: 100 }] }),
    stdout: { entries: [{ file: "dist/a.js", gzipBytes: 50 }] },
  },
  createStylelintCheck: { check: presets.createStylelintCheck(), stdout: [] },
  createSuppressionGovernanceCheck: {
    check: presets.createSuppressionGovernanceCheck(),
    stdout: {
      ok: true,
      registryPath: ".repo-contract/exceptions/disable-comments.json",
      findings: [],
      activeExceptions: {},
      staleExceptions: [],
      scaffoldedIds: [],
    },
  },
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
/** Presets judged without a spawned tool's report. */
const NOT_A_TOOL_REPORT: readonly string[] = []
/** Presets whose report is a file the tool writes. */
const FILE_REPORTS = Object.entries(CASES).filter(([, entry]) => entry.file !== undefined)

async function judge(entry: Case, exitCode: number, mtimeMs: number): Promise<string> {
  files.text = JSON.stringify(entry.file ?? null)
  files.mtimeMs = mtimeMs
  const printed = entry.stdout
  const result: CheckEvidence = fakeCheckEvidence({
    exitCode,
    startedAt: STARTED,
    stdout: printed === undefined ? "" : JSON.stringify(printed),
    ...(printed === undefined
      ? {}
      : { output: { format: "json" as const, success: true as const, value: printed } }),
  })
  const dependencies = { tests: fakeCheckEvidence({ startedAt: STARTED }) }
  const context: PolicyContext = { ...fakeContext(result), dependencies }
  return (await entry.check.policy(context)).outcome
}

const FRESH = Date.parse(STARTED) + 500
const STALE = Date.parse(STARTED) - 60_000

describe("a crashed tool never reads as a pass", () => {
  it("covers every preset this package exports", () => {
    expect([...Object.keys(CASES), ...NOT_A_TOOL_REPORT].sort()).toEqual(
      Object.keys(presets).sort(),
    )
  })

  it.each(Object.entries(CASES))("%s accepts its clean report", async (_name, entry) => {
    expect(await judge(entry, 0, FRESH)).not.toBe("fail")
  })

  it.each(Object.entries(CASES))("%s fails when the tool exits 70", async (_name, entry) => {
    expect(await judge(entry, 70, FRESH)).toBe("fail")
  })

  // Exit 1 is how these say they found something, so it is accepted only beside a finding.
  it.each([
    "createArethetypeswrongCheck",
    "createBrokenLinksCheck",
    "createDeadCodeCheck",
    "createDuplicationCheck",
    "createSecurityDepsCheck",
  ])("%s fails when the tool exits 1 and its report finds nothing", async (name) => {
    expect(await judge(CASES[name]!, 1, FRESH)).toBe("fail")
  })

  it("createArethetypeswrongCheck fails on a report with no problem list", async () => {
    const entry = { check: CASES.createArethetypeswrongCheck!.check, stdout: {} }
    expect(await judge(entry, 0, FRESH)).toBe("fail")
  })

  it.each([1, 2, 139, null])(
    "createAiReviewCheck fails on unreadable output and exit %s",
    async (code) => {
      const result = fakeCheckEvidence({ exitCode: code, stdout: "" })
      expect((await CASES.createAiReviewCheck!.check.policy(fakeContext(result))).outcome).toBe(
        "fail",
      )
    },
  )

  it.each(FILE_REPORTS)("%s fails on a report from an earlier run", async (_name, entry) => {
    expect(await judge(entry, 0, STALE)).toBe("fail")
  })

  // Exit codes these tools end a passing or warning run with, as seen from the real tools:
  // stylelint 2 for warnings past `--max-warnings`, Playwright 1 for a flaky test under
  // `failOnFlakyTests`.
  it.each([
    [
      "createStylelintCheck",
      presets.createStylelintCheck(),
      [
        {
          source: "a.css",
          warnings: [{ line: 1, column: 1, rule: "r", severity: "warning", text: "w" }],
        },
      ],
      2,
    ],
    ["e2e", presets.createE2eCheck(), { stats: { expected: 0, unexpected: 0, flaky: 1 } }, 1],
  ])("%s keeps its warning on the tool's own non-zero exit", async (_name, check, stdout, code) => {
    expect(await judge({ check, stdout }, code, FRESH)).toBe("warn")
  })
})
