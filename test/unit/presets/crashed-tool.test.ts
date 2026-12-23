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
  const { openOver } = await import("../../helpers/open-over-read-file.js")
  const readFile = () => Promise.resolve(files.text)
  return {
    ...(await original<typeof FsPromises>()),
    readFile,
    open: openOver(readFile),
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
  aiReview: {
    check: presets.aiReview({ agent: ["agent"] }),
    stdout: { findings: [], summary: { score: 1 } },
  },
  arethetypeswrong: { check: presets.arethetypeswrong(), stdout: { problems: {} } },
  brokenLinks: { check: presets.brokenLinks(), stdout: { passed: true, links: [] } },
  bundledDependencies: {
    check: presets.bundledDependencies,
    stdout: { readable: true, fields: {}, dependencies: [] },
  },
  commitlint: { check: presets.commitlint() },
  coverage: {
    check: presets.coverage(),
    stdout: {
      total: { lines: metric, statements: metric, functions: metric, branches: metric },
      modifiedAt: Date.parse(STARTED),
    },
  },
  crap: { check: presets.crap(), file: { functions: [] } },
  deadCode: { check: presets.deadCode(), stdout: { issues: [] } },
  distNoUrls: {
    check: presets.distNoUrls(),
    stdout: { dirExists: true, filesScanned: 1, findings: [] },
  },
  duplication: {
    check: presets.duplication(),
    file: { duplicates: [], statistics: { total: { percentage: 0, lines: 9, sources: 1 } } },
  },
  e2e: { check: presets.e2e, stdout: { stats: { expected: 1, unexpected: 0, flaky: 0 } } },
  format: { check: presets.format },
  license: { check: presets.license },
  lint: { check: presets.lint(), stdout: [] },
  markdownlint: { check: presets.markdownlint(), file: [] },
  mutation: {
    check: presets.mutation(),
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
  npmScript: {
    check: presets.npmScript({ script: "x" }),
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
  publint: { check: presets.publint },
  quickStart: {
    check: presets.quickStart(),
    stdout: { schemaVersion: 1, state: "passed", readme: "README.md", commands: [] },
  },
  sbom: { check: presets.sbom({ write: true }), stdout: { ok: true, documents: [] } },
  securityDeps: {
    check: presets.securityDeps(),
    stdout: {
      metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0 } },
      vulnerabilities: {},
    },
  },
  securitySecrets: { check: presets.securitySecrets, file: [] },
  stylelint: { check: presets.stylelint(), stdout: [] },
  test: {
    check: presets.test,
    file: {
      numFailedTests: 0,
      numFailedTestSuites: 0,
      numPassedTests: 1,
      numTotalTests: 1,
      numTotalTestSuites: 1,
      testResults: [],
    },
  },
  typecheck: { check: presets.typecheck },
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
  it.each(["arethetypeswrong", "brokenLinks", "deadCode", "duplication", "securityDeps"])(
    "%s fails when the tool exits 1 and its report finds nothing",
    async (name) => {
      expect(await judge(CASES[name]!, 1, FRESH)).toBe("fail")
    },
  )

  it("arethetypeswrong fails on a report with no problem list", async () => {
    const entry = { check: CASES.arethetypeswrong!.check, stdout: {} }
    expect(await judge(entry, 0, FRESH)).toBe("fail")
  })

  it.each([1, 2, 139, null])("aiReview fails on unreadable output and exit %s", async (code) => {
    const result = fakeCheckEvidence({ exitCode: code, stdout: "" })
    expect((await CASES.aiReview!.check.policy(fakeContext(result))).outcome).toBe("fail")
  })

  it.each(FILE_REPORTS)("%s fails on a report from an earlier run", async (_name, entry) => {
    expect(await judge(entry, 0, STALE)).toBe("fail")
  })

  // Exit codes these tools end a passing or warning run with, as seen from the real tools:
  // stylelint 2 for warnings past `--max-warnings`, Playwright 1 for a flaky test under
  // `failOnFlakyTests`.
  it.each([
    [
      "stylelint",
      presets.stylelint(),
      [{ source: "a.css", warnings: [{ line: 1, column: 1, severity: "warning", text: "w" }] }],
      2,
    ],
    ["e2e", presets.e2e, { stats: { expected: 0, unexpected: 0, flaky: 1 } }, 1],
  ])("%s keeps its warning on the tool's own non-zero exit", async (_name, check, stdout, code) => {
    expect(await judge({ check, stdout }, code, FRESH)).toBe("warn")
  })
})
