import { describe, expect, it, vi, beforeEach } from "vitest"
import { createDuplicationCheck } from "../../../src/presets/duplication.js"
import { enoentEvidence, fakeContext, fakeCheckEvidence } from "./fixtures.js"

// `duplication`'s policy reads reports/jscpd/jscpd-report.json from a
// hardcoded relative path (no injectable cwd). Most of this package's tests
// use real files (per CONTRIBUTING.md's real-behavior-over-mocking house
// style). This one can't, for two reasons. First, `process.chdir()` throws
// under Stryker's worker-thread vitest runner ("process.chdir() is not
// supported in workers", confirmed directly). Second, and more important,
// this repository's `duplication` check reads and writes that same path
// during `npm run contract`. That runs concurrently with this test suite
// (via the `test-unit` check). File I/O here raced the check and corrupted
// its evidence, observed directly. Mocking `node:fs/promises` is the only
// way to avoid a collision on the filesystem, which this suite shares with
// the contract that runs it.
const { readFile } = vi.hoisted(() => ({ readFile: vi.fn() }))
// The code reads through a no-follow `open`; its handle serves the `readFile` mock's bytes.
vi.mock("node:fs/promises", async () => {
  const { openOver, realpathOver } = await import("../../helpers/open-over-read-file.js")
  // No report on disk: stat rejects as the file system does for a missing file, with an own ENOENT code.
  const stat = () =>
    Promise.reject(Object.assign(new Error("ENOENT: no such file"), { code: "ENOENT" }))
  return { readFile, stat, open: openOver(readFile), realpath: realpathOver }
})

beforeEach(() => {
  readFile.mockReset()
})

describe("duplication preset", () => {
  it("defaults to path '.'", () => {
    expect(createDuplicationCheck().run).toEqual([
      "jscpd",
      ".",
      "--reporters",
      "json",
      "--output",
      "reports/jscpd",
      "--silent",
    ])
  })

  it("threads a custom path option into the run command", () => {
    expect(createDuplicationCheck({ path: "src" }).run).toEqual([
      "jscpd",
      "src",
      "--reporters",
      "json",
      "--output",
      "reports/jscpd",
      "--silent",
    ])
  })

  it("fails with an actionable message when jscpd is not installed", async () => {
    const result = await createDuplicationCheck().policy(fakeContext(enoentEvidence("jscpd")))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("`jscpd`")
  })

  it("reads the report from reports/jscpd/jscpd-report.json", async () => {
    readFile.mockResolvedValue(
      JSON.stringify({
        duplicates: [],
        statistics: { total: { sources: 1, lines: 1, percentage: 0 } },
      }),
    )
    await createDuplicationCheck().policy(fakeContext(fakeCheckEvidence()))
    expect(readFile).toHaveBeenCalledWith("reports/jscpd/jscpd-report.json", "utf8")
  })

  it("fails when the report file was never written", async () => {
    readFile.mockRejectedValue(new Error("ENOENT"))
    const result = await createDuplicationCheck().policy(fakeContext(fakeCheckEvidence()))
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "jscpd did not produce its expected JSON report.",
    })
  })

  it("fails when the report file contains invalid JSON", async () => {
    readFile.mockResolvedValue("not json")
    const result = await createDuplicationCheck().policy(fakeContext(fakeCheckEvidence()))
    expect(result).toEqual({
      outcome: "fail",
      rationale: "jscpd produced invalid JSON evidence.",
      fix: expect.anything() as unknown,
    })
  })

  it("fails when duplicates is not an array, even if statistics.total is present", async () => {
    readFile.mockResolvedValue(
      JSON.stringify({
        duplicates: "not-an-array",
        statistics: { total: { sources: 1, lines: 1 } },
      }),
    )
    const result = await createDuplicationCheck().policy(fakeContext(fakeCheckEvidence()))
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "jscpd produced invalid JSON report data.",
    })
  })

  it("fails when statistics.total is missing entirely, even if duplicates is a valid array", async () => {
    readFile.mockResolvedValue(JSON.stringify({ duplicates: [] }))
    const result = await createDuplicationCheck().policy(fakeContext(fakeCheckEvidence()))
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "jscpd produced invalid JSON report data.",
    })
  })

  it.each([
    ["null", "null"],
    ["a primitive", "42"],
  ])("fails cleanly (does not throw) when the report parses to %s", async (_label, raw) => {
    readFile.mockResolvedValue(raw)
    const result = await createDuplicationCheck().policy(fakeContext(fakeCheckEvidence()))
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "jscpd produced invalid JSON report data.",
    })
  })

  const total = { clones: 1, duplicatedLines: 5, lines: 42, percentage: 1, sources: 3 }
  const block = {
    format: "typescript",
    lines: 5,
    tokens: 40,
    firstFile: { name: "a.ts", start: 1, end: 5 },
    secondFile: { name: "b.ts", start: 9, end: 13 },
  }
  it.each([
    ["a block is null", { duplicates: [null], statistics: { total } }],
    [
      "a block has no lines",
      { duplicates: [{ ...block, lines: undefined }], statistics: { total } },
    ],
    [
      "a block's tokens is text",
      { duplicates: [{ ...block, tokens: "40" }], statistics: { total } },
    ],
    [
      "a block has no firstFile",
      { duplicates: [{ ...block, firstFile: null }], statistics: { total } },
    ],
    [
      "a block's secondFile has no name",
      { duplicates: [{ ...block, secondFile: { start: 9 } }], statistics: { total } },
    ],
    [
      "a block's firstFile start is text",
      {
        duplicates: [{ ...block, firstFile: { name: "a.ts", start: "1" } }],
        statistics: { total },
      },
    ],
    [
      "the total has no lines",
      { duplicates: [], statistics: { total: { ...total, lines: undefined } } },
    ],
    [
      "the total's sources is text",
      { duplicates: [], statistics: { total: { ...total, sources: "3" } } },
    ],
    ["statistics is not an object", { duplicates: [], statistics: 5 }],
  ])("fails cleanly (does not throw) when %s", async (_label, report) => {
    readFile.mockResolvedValue(JSON.stringify(report))
    const result = await createDuplicationCheck().policy(fakeContext(fakeCheckEvidence()))
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "jscpd produced invalid JSON report data.",
    })
  })

  it("passes when there are 0 duplicates", async () => {
    readFile.mockResolvedValue(
      JSON.stringify({
        duplicates: [],
        statistics: {
          total: { clones: 0, duplicatedLines: 0, lines: 42, percentage: 0, sources: 3 },
        },
      }),
    )

    const result = await createDuplicationCheck().policy(fakeContext(fakeCheckEvidence()))
    expect(result).toEqual({
      outcome: "pass",
      rationale: "jscpd found 0 duplicated block(s) across 3 file(s) (42 lines).",
    })
  })

  it("fails and lists each duplicated block, joined by newline, with the exact header", async () => {
    readFile.mockResolvedValue(
      JSON.stringify({
        duplicates: [
          {
            format: "typescript",
            lines: 10,
            tokens: 50,
            firstFile: { name: "src/a.ts", start: 1, end: 10 },
            secondFile: { name: "src/b.ts", start: 20, end: 30 },
          },
          {
            format: "typescript",
            lines: 5,
            tokens: 25,
            firstFile: { name: "src/c.ts", start: 2, end: 6 },
            secondFile: { name: "src/d.ts", start: 40, end: 44 },
          },
        ],
        statistics: {
          total: { clones: 2, duplicatedLines: 15, lines: 100, percentage: 10, sources: 2 },
        },
      }),
    )

    const result = await createDuplicationCheck().policy(fakeContext(fakeCheckEvidence()))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toBe(
      [
        "jscpd found 2 duplicated block(s) (10.00% of 100 lines across 2 file(s)):",
        "- src/a.ts:1 duplicates src/b.ts:20 (10 lines / 50 tokens)",
        "- src/c.ts:2 duplicates src/d.ts:40 (5 lines / 25 tokens)",
      ].join("\n"),
    )
  })
})
