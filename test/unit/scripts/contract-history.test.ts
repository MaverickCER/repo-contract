import { spawnSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  formatCompactEntry,
  DEFAULT_HISTORY_MAX_BYTES,
  MAX_HISTORY_ENTRIES,
  OMITTED_STDOUT,
  readHistoryMaxBytes,
  appendLine,
  trimHistory,
  updateHistory,
} from "../../../scripts/contract-history.mjs"

/** An entry that takes exactly `bytes` bytes as history.json writes it (compact JSON). */
function entryOf(id: number, bytes: number): { id: number; pad: string } {
  const empty = Buffer.byteLength(JSON.stringify({ id, pad: "" }), "utf8")
  return { id, pad: "x".repeat(bytes - empty) }
}

const idsOf = (entries: unknown[]): unknown[] =>
  entries.map((entry): unknown =>
    typeof entry === "object" && entry !== null && "id" in entry ? entry.id : entry,
  )

describe("trimHistory, the bound on npm run contract's local run log", () => {
  it("keeps the newest runs up to the run count, oldest first", () => {
    const history = Array.from({ length: 25 }, (_, id) => ({ id }))
    expect(idsOf(trimHistory(history, 20, Number.MAX_SAFE_INTEGER))).toEqual(
      Array.from({ length: 20 }, (_, index) => index + 5),
    )
  })

  it("drops the oldest runs once the kept ones would pass the byte budget", () => {
    const history = [entryOf(1, 400), entryOf(2, 400), entryOf(3, 400)]
    expect(idsOf(trimHistory(history, 20, 800))).toEqual([2, 3])
    expect(idsOf(trimHistory(history, 20, 799))).toEqual([3])
  })

  it("always keeps the newest run, even when it alone is over the budget", () => {
    expect(idsOf(trimHistory([entryOf(1, 100), entryOf(2, 5000)], 20, 1000))).toEqual([2])
  })

  it("returns an empty log for an empty one", () => {
    expect(trimHistory([], 20, 1000)).toEqual([])
  })

  it("defaults to 20 runs and 50 MiB", () => {
    expect([MAX_HISTORY_ENTRIES, DEFAULT_HISTORY_MAX_BYTES]).toEqual([20, 50 * 1024 * 1024])
    const history = Array.from({ length: 21 }, (_, id) => ({ id }))
    expect(trimHistory(history)).toHaveLength(20)
  })
})

describe("formatCompactEntry, one run as the log stores it", () => {
  const parsed = { format: "json", success: true, value: { numTotalTests: 3 } }
  const failed = { format: "json", success: false, error: "Unexpected token" }

  it("drops the stdout of a check whose stdout parsed, and keeps the parsed value", () => {
    const entry = {
      evidence: {
        version: 1,
        checks: { tests: { stdout: '{"numTotalTests":3}', output: parsed } },
      },
      verdict: { passed: true },
    }
    expect(formatCompactEntry(entry)).toEqual({
      evidence: { version: 1, checks: { tests: { stdout: OMITTED_STDOUT, output: parsed } } },
      verdict: { passed: true },
    })
  })

  it("keeps the stdout of a check with no parse, or a failed one", () => {
    const entry = {
      evidence: {
        checks: { lint: { stdout: "2 problems" }, broken: { stdout: "not json", output: failed } },
      },
      verdict: {},
    }
    expect(formatCompactEntry(entry)).toEqual(entry)
  })
})

describe("readHistoryMaxBytes, the REPO_CONTRACT_HISTORY_MAX_BYTES setting", () => {
  it("uses the default when the variable is unset or empty", () => {
    expect(readHistoryMaxBytes({})).toBe(DEFAULT_HISTORY_MAX_BYTES)
    expect(readHistoryMaxBytes({ REPO_CONTRACT_HISTORY_MAX_BYTES: "" })).toBe(
      DEFAULT_HISTORY_MAX_BYTES,
    )
  })

  it("reads a positive whole number of bytes", () => {
    expect(readHistoryMaxBytes({ REPO_CONTRACT_HISTORY_MAX_BYTES: "1048576" })).toBe(1_048_576)
  })

  it.each([["0"], ["-5"], ["1.5"], ["10MB"], [" 9"]])("refuses %j, naming the variable", (raw) => {
    expect(() => readHistoryMaxBytes({ REPO_CONTRACT_HISTORY_MAX_BYTES: raw })).toThrow(
      new RangeError(
        `REPO_CONTRACT_HISTORY_MAX_BYTES must be a positive whole number of bytes, got "${raw}".`,
      ),
    )
  })
})

describe("updateHistory, two runs at once", () => {
  const folders: string[] = []
  afterEach(() => {
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
  })
  const createFolder = (): string => {
    const folder = mkdtempSync(path.join(os.tmpdir(), "rc-history-"))
    folders.push(folder)
    return folder
  }
  const push = (id: number) => (history: unknown[]) => [...history, { id }]

  it("keeps every run when twelve update the log at once", async () => {
    const file = path.join(createFolder(), "history.json")
    await Promise.all(
      Array.from({ length: 12 }, (_, id) => updateHistory({ file, update: push(id) })),
    )
    const ids = idsOf(JSON.parse(readFileSync(file, "utf8")) as unknown[])
    expect([...ids].sort((a, b) => Number(a) - Number(b))).toEqual(
      Array.from({ length: 12 }, (_, id) => id),
    )
  })

  it("leaves no lock or temporary file behind", async () => {
    const folder = createFolder()
    const file = path.join(folder, "history.json")
    await Promise.all([
      updateHistory({ file, update: push(1) }),
      updateHistory({ file, update: push(2) }),
    ])
    expect(readdirSync(folder)).toEqual(["history.json"])
  })

  it("breaks a lock whose holder is no longer running", async () => {
    const file = path.join(createFolder(), "history.json")
    const gone = spawnSync(process.execPath, ["-e", ""]).pid
    writeFileSync(`${file}.lock`, JSON.stringify({ pid: gone, host: os.hostname(), owner: "left" }))
    expect(idsOf(await updateHistory({ file, update: push(1) }))).toEqual([1])
  })

  it("waits, then fails naming the lock and its holder, while a running process holds it", async () => {
    const file = path.join(createFolder(), "history.json")
    writeFileSync(`${file}.lock`, JSON.stringify({ pid: process.pid, owner: "held" }))
    await expect(updateHistory({ file, update: push(1), waitMs: 150 })).rejects.toThrow(
      `history.json.lock is held by process ${String(process.pid)}`,
    )
    expect(JSON.parse(readFileSync(`${file}.lock`, "utf8"))).toEqual({
      pid: process.pid,
      owner: "held",
    })
  })

  it.each([
    ["another machine", { host: "another-machine" }],
    ["no machine", {}],
  ])(
    "never breaks a lock from %s, even when its process id is not running here",
    async (_name, host) => {
      const file = path.join(createFolder(), "history.json")
      const gone = spawnSync(process.execPath, ["-e", ""]).pid
      const lock = JSON.stringify({ pid: gone, ...host, owner: "elsewhere" })
      writeFileSync(`${file}.lock`, lock)
      await expect(updateHistory({ file, update: push(1), waitMs: 100 })).rejects.toThrow(
        `history.json.lock is held by process ${String(gone)}`,
      )
      await expect(appendLine({ file, line: "a\n", waitMs: 100 })).rejects.toThrow(
        `history.json.lock is held by process ${String(gone)}`,
      )
      expect(readFileSync(`${file}.lock`, "utf8")).toBe(lock)
    },
  )

  it("never removes a lock another run took over", async () => {
    const file = path.join(createFolder(), "history.json")
    await updateHistory({
      file,
      update: (history) => {
        writeFileSync(`${file}.lock`, JSON.stringify({ pid: process.pid, owner: "other" }))
        return push(1)(history)
      },
    })
    expect(JSON.parse(readFileSync(`${file}.lock`, "utf8"))).toEqual({
      pid: process.pid,
      owner: "other",
    })
  })

  it("resets an unreadable log with a warning, and still records the run", async () => {
    const file = path.join(createFolder(), "history.json")
    writeFileSync(file, "{ not json")
    const warnings: string[] = []
    const written = await updateHistory({
      file,
      update: push(1),
      warn: (line) => warnings.push(line),
    })
    expect([
      idsOf(written),
      warnings.length,
      warnings[0]?.includes("history.json was unreadable"),
    ]).toEqual([[1], 1, true])
  })

  it("leaves the log as it was, and no lock, when the update throws", async () => {
    const folder = createFolder()
    const file = path.join(folder, "history.json")
    await updateHistory({ file, update: push(1) })
    await expect(
      updateHistory({
        file,
        update: () => {
          throw new Error("update failed")
        },
      }),
    ).rejects.toThrow("update failed")
    expect([
      readdirSync(folder),
      idsOf(JSON.parse(readFileSync(file, "utf8")) as unknown[]),
    ]).toEqual([["history.json"], [1]])
  })

  it("starts the log when there is none", async () => {
    const file = path.join(createFolder(), "history.json")
    await updateHistory({ file, update: push(7) })
    expect(idsOf(JSON.parse(readFileSync(file, "utf8")) as unknown[])).toEqual([7])
  })
})

describe("appendLine, two runs at once", () => {
  const folders: string[] = []
  afterEach(() => {
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
  })
  const createFolder = (): string => {
    const folder = mkdtempSync(path.join(os.tmpdir(), "rc-runs-"))
    folders.push(folder)
    return folder
  }

  it("keeps every whole line when twenty runs append at once", async () => {
    const file = path.join(createFolder(), "runs.jsonl")
    const line = (id: number) => `${JSON.stringify({ id, pad: "x".repeat(70_000) })}\n`
    await Promise.all(Array.from({ length: 20 }, (_, id) => appendLine({ file, line: line(id) })))
    const ids = readFileSync(file, "utf8")
      .split("\n")
      .filter((text) => text !== "")
      .map((text) => (JSON.parse(text) as { id: number }).id)
    expect([...ids].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, id) => id))
  })

  it("leaves no lock behind", async () => {
    const folder = createFolder()
    const file = path.join(folder, "runs.jsonl")
    await Promise.all([appendLine({ file, line: "a\n" }), appendLine({ file, line: "b\n" })])
    expect(readdirSync(folder)).toEqual(["runs.jsonl"])
  })

  it("waits, then fails naming the holder, while a running process holds the lock", async () => {
    const file = path.join(createFolder(), "runs.jsonl")
    writeFileSync(`${file}.lock`, JSON.stringify({ pid: process.pid, owner: "held" }))
    await expect(appendLine({ file, line: "a\n", waitMs: 150 })).rejects.toThrow(
      `runs.jsonl.lock is held by process ${String(process.pid)}: another run is writing runs.jsonl`,
    )
    expect(() => readFileSync(file, "utf8")).toThrow(/ENOENT/)
  })

  it("breaks a lock whose holder is no longer running", async () => {
    const file = path.join(createFolder(), "runs.jsonl")
    const gone = spawnSync(process.execPath, ["-e", ""]).pid
    writeFileSync(`${file}.lock`, JSON.stringify({ pid: gone, host: os.hostname(), owner: "left" }))
    await appendLine({ file, line: "a\n" })
    expect(readFileSync(file, "utf8")).toBe("a\n")
  })
})
