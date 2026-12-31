import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { gzipSync } from "node:zlib"
import { afterAll, describe, expect, it } from "vitest"
import { createSizeCheck } from "../../../src/presets/size.js"
import { evaluateSizeBudgets } from "../../../src/presets/rules/size-budgets.js"
import type { CheckEvidence } from "../../../src/types.js"
import { fakeCheckEvidence, fakeContext } from "./fixtures.js"

const evidence = (entries: unknown, overrides: Partial<CheckEvidence> = {}): CheckEvidence =>
  fakeCheckEvidence({ output: { format: "json", success: true, value: { entries } }, ...overrides })

describe("evaluateSizeBudgets", () => {
  const budgets = [{ file: "dist/a.js", maxGzipBytes: 100, label: "a" }]

  it("passes at exactly the budget and names the figures", () => {
    expect(
      evaluateSizeBudgets(budgets, [{ file: "dist/a.js", gzipBytes: 100 }], "npm run build"),
    ).toEqual({ outcome: "pass", rationale: "All gzip size budgets were met (a: 100B / 100B)." })
  })

  it("names every budget it passes, separated by commas", () => {
    const result = evaluateSizeBudgets(
      [...budgets, { file: "dist/b.js", maxGzipBytes: 50 }],
      [
        { file: "dist/a.js", gzipBytes: 100 },
        { file: "dist/b.js", gzipBytes: 7 },
      ],
      "npm run build",
    )
    expect(result.rationale).toBe(
      "All gzip size budgets were met (a: 100B / 100B, dist/b.js: 7B / 50B).",
    )
  })

  it("fails one byte over, with the build command as the fix", () => {
    const result = evaluateSizeBudgets(
      budgets,
      [{ file: "dist/a.js", gzipBytes: 101 }],
      "npm run build",
    )
    expect(result).toEqual({
      outcome: "fail",
      rationale:
        "size found 1 issue(s). Trim the code or raise the budget with a reason:\n- a (dist/a.js): 101B gzip exceeds 100B budget",
      fix: { command: "npm run build" },
    })
  })

  it("labels a budget by its file when it has no label", () => {
    const result = evaluateSizeBudgets(
      [{ file: "dist/b.js", maxGzipBytes: 1 }],
      [{ file: "dist/b.js", gzipBytes: 1 }],
      "x",
    )
    expect(result.rationale).toBe("All gzip size budgets were met (dist/b.js: 1B / 1B).")
  })

  it("fails a missing file and a file the measurement left out", () => {
    const missing = evaluateSizeBudgets(
      budgets,
      [{ file: "dist/a.js", gzipBytes: null }],
      "npm run build",
    )
    expect(missing.rationale).toContain("- a (dist/a.js): missing, run `npm run build` first")
    const absent = evaluateSizeBudgets(budgets, [{ file: "other.js", gzipBytes: 1 }], "b")
    expect(absent.rationale).toContain(
      "- a (dist/a.js): the measurement has no entry for this file",
    )
  })

  it("reports every problem and counts them", () => {
    const result = evaluateSizeBudgets(
      [...budgets, { file: "dist/c.js", maxGzipBytes: 5 }],
      [{ file: "dist/a.js", gzipBytes: 200 }],
      "b",
    )
    expect(result.rationale).toContain("size found 2 issue(s)")
  })
})

describe("size preset: config", () => {
  it("rejects bad options with a message that says what to do", () => {
    expect(() => createSizeCheck(null as never)).toThrow(TypeError)
    expect(() => createSizeCheck({ budgets: "x" as never })).toThrow("budgets must be a list")
    expect(() => createSizeCheck({ budgets: [null as never] })).toThrow(
      "budgets[0] must be an object.",
    )
    expect(() => createSizeCheck({ budgets: [{ file: "", maxGzipBytes: 1 }] })).toThrow(
      "budgets[0].file",
    )
    expect(() => createSizeCheck({ budgets: [{ file: "a", maxGzipBytes: -1 }] })).toThrow(
      "maxGzipBytes",
    )
    expect(() => createSizeCheck({ budgets: [{ file: "a", maxGzipBytes: Number.NaN }] })).toThrow(
      "maxGzipBytes",
    )
    expect(() => createSizeCheck({ buildCommand: "a\nb" })).toThrow("buildCommand")
    expect(() => createSizeCheck({ buildCommand: "" })).toThrow("buildCommand")
    expect(() => createSizeCheck({ chunkPattern: "" })).toThrow("chunkPattern")
  })

  it("accepts a zero budget", () => {
    expect(() => createSizeCheck({ budgets: [{ file: "a", maxGzipBytes: 0 }] })).not.toThrow()
  })

  it("runs the measuring script with the file list and the chunk pattern", () => {
    const run = createSizeCheck({ budgets: [{ file: "dist/a.js", maxGzipBytes: 1 }] })
      .run as string[]
    expect(run.slice(0, 2)).toEqual(["node", "-e"])
    expect(run[3]).toBe('["dist/a.js"]')
    expect(run[4]).toContain("chunk-")
    expect((createSizeCheck({ chunkPattern: "zz" }).run as string[])[4]).toBe("zz")
  })
})

describe("size preset: policy", () => {
  const check = createSizeCheck({ budgets: [{ file: "dist/a.js", maxGzipBytes: 50 }] })

  it("passes and fails on the measured entries", async () => {
    expect(
      (await check.policy(fakeContext(evidence([{ file: "dist/a.js", gzipBytes: 50 }])))).outcome,
    ).toBe("pass")
    expect(
      (await check.policy(fakeContext(evidence([{ file: "dist/a.js", gzipBytes: 51 }])))).outcome,
    ).toBe("fail")
  })

  it("fails with a fix when there is no budget", async () => {
    const result = await createSizeCheck().policy(fakeContext(evidence([])))
    expect(result).toEqual({
      outcome: "fail",
      rationale:
        "size has no budgets, so it would check nothing. Pass `budgets` to createSizeCheck().",
      fix: { command: "npm run build" },
    })
  })

  it("fails with a fix when the report is missing, unparsed or not a list", async () => {
    for (const result of [
      fakeCheckEvidence(),
      fakeCheckEvidence({ output: { format: "json", success: false, error: "x" } }),
      fakeCheckEvidence({ output: { format: "json", success: true, value: { entries: 3 } } }),
    ]) {
      const verdict = await check.policy(fakeContext(result))
      expect(verdict.outcome).toBe("fail")
      expect(verdict.rationale).toContain("did not print its JSON report")
      expect(verdict.fix).toEqual({ command: "npm run build" })
    }
  })

  it("fails, naming the field, when a measurement is not a file with a byte count", async () => {
    // The measuring step's output is not trusted: an entry without a number must never meet a budget.
    const lead = "The size measurement printed entries[0]"
    for (const [entries, problem] of [
      [[{ file: "dist/a.js" }], ".gzipBytes as undefined, not a byte count or null"],
      [[{ file: "dist/a.js", gzipBytes: "12" }], '.gzipBytes as "12", not a byte count or null'],
      [
        [{ file: "dist/a.js", gzipBytes: Number.NaN }],
        ".gzipBytes as NaN, not a byte count or null",
      ],
      [[{ file: "dist/a.js", gzipBytes: -1 }], ".gzipBytes as -1, not a byte count or null"],
      [[{ file: "dist/a.js", gzipBytes: 1.5 }], ".gzipBytes as 1.5, not a byte count or null"],
      [[null], " as null, not an object"],
      [["dist/a.js"], ' as "dist/a.js", not an object'],
      [[{ file: 7, gzipBytes: 1 }], ".file as 7, not a path"],
    ] as const) {
      const verdict = await check.policy(fakeContext(evidence(entries)))
      expect(verdict).toEqual({
        outcome: "fail",
        rationale: `${lead}${problem}. Run it again.`,
        fix: { command: "npm run build" },
      })
    }
  })

  it("still reads a missing file's null byte count", async () => {
    const verdict = await check.policy(
      fakeContext(evidence([{ file: "dist/a.js", gzipBytes: null }])),
    )
    expect(verdict.outcome).toBe("fail")
    expect(verdict.rationale).toContain("dist/a.js (dist/a.js): missing, run `npm run build` first")
  })

  it("uses the configured build command as the fix", async () => {
    const custom = createSizeCheck({
      budgets: [{ file: "a", maxGzipBytes: 1 }],
      buildCommand: "make",
    })
    const verdict = await custom.policy(fakeContext(evidence([{ file: "a", gzipBytes: 9 }])))
    expect(verdict.fix).toEqual({ command: "make" })
  })

  it("does not trust a clean report from a run that exited non-zero or was killed", async () => {
    const entries = [{ file: "dist/a.js", gzipBytes: 1 }]
    expect((await check.policy(fakeContext(evidence(entries, { exitCode: 2 })))).outcome).toBe(
      "fail",
    )
    const killed = await check.policy(
      fakeContext(evidence(entries, { exitCode: null, status: "timed_out" })),
    )
    expect(killed.outcome).toBe("fail")
  })
})

describe("size preset: measuring script", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "size-preset-"))
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true })
  })
  mkdirSync(path.join(dir, "dist"))
  const entryText = 'import "./chunk-AB.js"\nexport const a = 1\n'
  const chunkText = 'export * from "./chunk-CD.cjs"\n' + "x".repeat(500)
  writeFileSync(path.join(dir, "dist/a.js"), entryText)
  writeFileSync(path.join(dir, "dist/chunk-AB.js"), chunkText)
  writeFileSync(path.join(dir, "dist/chunk-CD.cjs"), "y".repeat(300))
  writeFileSync(path.join(dir, "dist/other.js"), "z")

  function measure(files: string[], pattern?: string): { entries: unknown[] } {
    const check = createSizeCheck({
      budgets: files.map((file) => ({ file, maxGzipBytes: 1 })),
      ...(pattern === undefined ? {} : { chunkPattern: pattern }),
    })
    const [command, ...args] = check.run as string[]
    const spawned = spawnSync(command!, args, { cwd: dir, encoding: "utf8" })
    expect(spawned.status).toBe(0)
    return JSON.parse(spawned.stdout) as { entries: unknown[] }
  }

  it("gzips the entry joined with each chunk it reaches, once each", () => {
    const joined = [entryText, chunkText, "y".repeat(300)].join("\n")
    expect(measure(["dist/a.js"]).entries).toEqual([
      { file: "dist/a.js", gzipBytes: gzipSync(joined).length },
    ])
  })

  it("measures a file with no chunk imports alone and reports a missing file as null", () => {
    const { entries } = measure(["dist/other.js", "dist/none.js", "dist"])
    expect(entries).toEqual([
      { file: "dist/other.js", gzipBytes: gzipSync("z").length },
      { file: "dist/none.js", gzipBytes: null },
      { file: "dist", gzipBytes: null },
    ])
  })

  it("follows only what the chunk pattern finds", () => {
    expect(measure(["dist/a.js"], "no-match-(x)").entries).toEqual([
      { file: "dist/a.js", gzipBytes: gzipSync(entryText).length },
    ])
  })
})
