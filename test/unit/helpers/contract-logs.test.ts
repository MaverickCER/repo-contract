import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import {
  mkdir,
  readdir,
  readFile as readFileAsync,
  rm,
  writeFile as writeFileAsync,
} from "node:fs/promises"
import { spawnSync } from "node:child_process"
import { hostname, tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  createEvidenceLogHandler,
  createVerdictLogHandler,
  REPO_CONTRACT_LOG_DIRECTORY,
  REPO_CONTRACT_LOG_EVIDENCE_MARKER,
  createRepoContractLogs,
} from "../../../src/helpers/index.js"
import type { RepoContractLogsOptions } from "../../../src/helpers/index.js"
import type { CheckEvidence } from "../../../src/types.js"

let dir: string
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "rc-logs-"))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const evidence = (over: Partial<CheckEvidence> = {}): CheckEvidence => ({
  command: "eslint",
  args: [".", "--format", "a b"],
  status: "completed",
  exitCode: 1,
  signal: null,
  startedAt: "2026-10-12T00:00:00.000Z",
  completedAt: "2026-10-12T00:00:01.000Z",
  durationMs: 1234,
  stdout: "out text\n",
  stderr: "",
  ...over,
})
const folder = () => path.join(dir, REPO_CONTRACT_LOG_DIRECTORY)
const read = (id: string) => readFileSync(path.join(folder(), `${id}.log`), "utf8")
const settle = (options: RepoContractLogsOptions) => createRepoContractLogs(options).flush()

describe("the evidence hook", () => {
  it("writes the command as typed, how it ended, the timing and both streams", async () => {
    const options = { cwd: dir, mode: "all" as const }
    createEvidenceLogHandler(options)("Lint", evidence())
    await settle(options)
    expect(read("Lint")).toBe(
      [
        REPO_CONTRACT_LOG_EVIDENCE_MARKER,
        "Check: Lint",
        'Command: eslint . --format "a b"',
        "Ended: completed (exit code 1)",
        "Started: 2026-10-12T00:00:00.000Z",
        "Duration: 1234 ms",
        "",
        "--- stdout ---",
        "out text",
        "",
        "--- stderr ---",
        "(nothing)",
        "",
      ].join("\n"),
    )
  })

  it("says how a run that did not complete ended, and why it could not start", async () => {
    const options = { cwd: dir, mode: "all" as const }
    const save = createEvidenceLogHandler(options)
    save("A", evidence({ status: "timed_out", signal: "SIGTERM" }))
    save("B", evidence({ status: "aborted" }))
    save("C", evidence({ status: "spawn_error", spawnError: "spawn x ENOENT" }))
    await settle(options)
    expect(read("A")).toContain("Ended: timed_out (SIGTERM)")
    expect(read("B")).toContain("Ended: aborted\n")
    expect(read("C")).toContain("Could not start: spawn x ENOENT")
  })

  it("removes the logs of an earlier run when it is created, and keeps other files", async () => {
    mkdirSync(folder(), { recursive: true })
    writeFileSync(path.join(folder(), "Old.log"), "stale")
    writeFileSync(path.join(folder(), "notes.txt"), "keep")
    const options = { cwd: dir, mode: "all" as const }
    createEvidenceLogHandler(options)
    await settle(options)
    expect(readdirSync(folder())).toEqual(["notes.txt"])
  })

  it("overwrites a log that is already there", async () => {
    const options = { cwd: dir, mode: "all" as const }
    const save = createEvidenceLogHandler(options)
    await settle(options)
    writeFileSync(path.join(folder(), "Lint.log"), "previous")
    save("Lint", evidence())
    await settle(options)
    expect(read("Lint")).not.toContain("previous")
  })

  it("writes into a folder of the caller's choosing", async () => {
    const options = { cwd: dir, directory: "out/logs", mode: "all" as const }
    createEvidenceLogHandler(options)("Lint", evidence())
    await settle(options)
    expect(existsSync(path.join(dir, "out/logs/Lint.log"))).toBe(true)
  })

  it("writes nothing at all when off", async () => {
    const options = { cwd: dir, mode: "off" as const }
    createEvidenceLogHandler(options)("Lint", evidence())
    await settle(options)
    expect(existsSync(folder())).toBe(false)
    expect(createRepoContractLogs(options).count()).toBe(0)
  })
})

describe("the verdict hook", () => {
  it("leads the log with the verdict and keeps the evidence under it", async () => {
    const options = { cwd: dir, mode: "all" as const }
    createEvidenceLogHandler(options)("Lint", evidence())
    createVerdictLogHandler(options)("Lint", { outcome: "fail", rationale: "3 errors" })
    await settle(options)
    expect(
      read("Lint").startsWith("Verdict: FAIL\n\n3 errors\n\n=== evidence ===\nCheck: Lint"),
    ).toBe(true)
    expect(read("Lint")).toContain("out text")
  })

  it("replaces a verdict already there and never repeats the evidence", async () => {
    const options = { cwd: dir, mode: "all" as const }
    createEvidenceLogHandler(options)("Lint", evidence())
    const logs = createRepoContractLogs(options)
    logs.insertVerdict({ checkId: "Lint", label: "FAIL", rationale: "first", passed: false })
    logs.insertVerdict({
      checkId: "Lint",
      label: "FAIL (advisory)",
      rationale: "second",
      passed: false,
    })
    await logs.flush()
    const text = read("Lint")
    expect(text.startsWith("Verdict: FAIL (advisory)\n\nsecond\n\n")).toBe(true)
    expect(text.split(REPO_CONTRACT_LOG_EVIDENCE_MARKER)).toHaveLength(2)
    expect(text).not.toContain("first")
  })

  it("keeps, by default, the log of what did not pass and removes the one of what did", async () => {
    const options = { cwd: dir }
    const save = createEvidenceLogHandler(options)
    const prepend = createVerdictLogHandler(options)
    save("Lint", evidence())
    save("Tests", evidence())
    save("Docs", evidence())
    prepend("Lint", { outcome: "fail", rationale: "r" })
    prepend("Tests", { outcome: "pass", rationale: "ok" })
    prepend("Docs", { outcome: "warn", rationale: "hm" })
    await settle(options)
    expect(existsSync(path.join(folder(), "Tests.log"))).toBe(false)
    expect(read("Lint").startsWith("Verdict: FAIL")).toBe(true)
    expect(read("Docs").startsWith("Verdict: WARN")).toBe(true)
    expect(createRepoContractLogs(options).count()).toBe(2)
    expect(createRepoContractLogs(options).getHasLogs("Tests")).toBe(false)
  })

  it("keeps the log of a check that passed with mode all", async () => {
    const options = { cwd: dir, mode: "all" as const }
    const save = createEvidenceLogHandler(options)
    const prepend = createVerdictLogHandler(options)
    save("Tests", evidence())
    save("Docs", evidence())
    prepend("Tests", { outcome: "pass", rationale: "ok" })
    prepend("Docs", { outcome: "pass", skipped: true, rationale: "off" })
    await settle(options)
    expect(read("Tests").startsWith("Verdict: PASS")).toBe(true)
    expect(read("Docs").startsWith("Verdict: SKIP\n\noff\n")).toBe(true)
  })

  it("ignores a verdict for a check that has no evidence", async () => {
    const options = { cwd: dir, mode: "all" as const }
    createEvidenceLogHandler(options)
    createVerdictLogHandler(options)("Ghost", { outcome: "fail", rationale: "r" })
    await settle(options)
    expect(existsSync(path.join(folder(), "Ghost.log"))).toBe(false)
  })
})

describe("a disk problem", () => {
  it("is told once through onProblem and never thrown, and later writes still run", async () => {
    const problems: string[] = []
    let calls = 0
    const options = {
      cwd: dir,
      mode: "all" as const,
      onProblem: (message: string) => problems.push(message),
      fs: {
        writeFile: () => {
          calls += 1
          return Promise.reject(new Error("disk full"))
        },
      },
    }
    const logs = createRepoContractLogs(options)
    logs.saveEvidence("A", evidence())
    logs.saveEvidence("B", evidence())
    await logs.flush()
    expect(problems).toEqual(["could not write a log: disk full"])
    expect(calls).toBe(2)
  })

  it("is ignored when no one is listening, and a non-error reason is still told", async () => {
    const quiet = createRepoContractLogs({
      cwd: dir,
      fs: { makeDirectory: () => Promise.reject(new Error("no")) },
    })
    quiet.saveEvidence("A", evidence())
    await expect(quiet.flush()).resolves.toBeUndefined()
    const problems: string[] = []
    const odd = createRepoContractLogs({
      cwd: dir,
      onProblem: (m) => problems.push(m),
      fs: { makeDirectory: () => Promise.reject(JSON.parse('"just a string"') as Error) },
    })
    odd.saveEvidence("A", evidence())
    await odd.flush()
    expect(problems).toEqual(["could not write a log: just a string"])
  })
})

describe("createRepoContractLogs", () => {
  it("gives the same store for the same folder and mode, and a different one otherwise", () => {
    expect(createRepoContractLogs({ cwd: dir })).toBe(createRepoContractLogs({ cwd: dir }))
    expect(createRepoContractLogs({ cwd: dir })).not.toBe(
      createRepoContractLogs({ cwd: dir, mode: "all" }),
    )
    expect(createRepoContractLogs({ cwd: dir }).directory).toBe(REPO_CONTRACT_LOG_DIRECTORY)
  })

  it("does not share a store that has its own file operations", () => {
    const own = createRepoContractLogs({ cwd: dir, fs: {} })
    expect(own).not.toBe(createRepoContractLogs({ cwd: dir }))
  })
})

describe("details that are easy to get subtly wrong", () => {
  it("trims the end of what a tool printed, and calls a whitespace-only stream nothing", async () => {
    const options = { cwd: dir, mode: "all" as const }
    const save = createEvidenceLogHandler(options)
    save("Padded", evidence({ stdout: "text   \n\n", stderr: "  \n" }))
    await settle(options)
    expect(read("Padded")).toContain("--- stdout ---\ntext\n\n--- stderr ---\n(nothing)\n")
  })

  it("does not share a store that has its own file operations even when one is already cached", () => {
    const shared = createRepoContractLogs({ cwd: dir })
    expect(createRepoContractLogs({ cwd: dir, fs: {} })).not.toBe(shared)
  })

  it("does not complain when the log it is about to remove is already gone", async () => {
    const problems: string[] = []
    const options = { cwd: dir, onProblem: (m: string) => problems.push(m) }
    createEvidenceLogHandler(options)("Tests", evidence())
    await settle(options)
    rmSync(path.join(folder(), "Tests.log"))
    createVerdictLogHandler(options)("Tests", { outcome: "pass", rationale: "ok" })
    await settle(options)
    expect(problems).toEqual([])
  })

  it("forgets what an earlier run wrote when a new run begins", async () => {
    const options = { cwd: dir, mode: "all" as const }
    createEvidenceLogHandler(options)("A", evidence())
    expect(createRepoContractLogs(options).getHasLogs("A")).toBe(true)
    createEvidenceLogHandler(options)
    expect(createRepoContractLogs(options).getHasLogs("A")).toBe(false)
    expect(createRepoContractLogs(options).count()).toBe(0)
    await settle(options)
  })

  it("quietly ignores a verdict for a check with no log, in every mode", async () => {
    for (const mode of ["off", "all", "failing"] as const) {
      const problems: string[] = []
      const options = { cwd: dir, mode, onProblem: (m: string) => problems.push(m) }
      createEvidenceLogHandler(options)
      createVerdictLogHandler(options)("Ghost", { outcome: "fail", rationale: "r" })
      await settle(options)
      expect(problems).toEqual([])
      expect(existsSync(path.join(folder(), "Ghost.log"))).toBe(false)
    }
  })

  it("does not write anything for a verdict in off mode even for a check that was saved elsewhere", async () => {
    const problems: string[] = []
    const store = createRepoContractLogs({
      cwd: dir,
      mode: "off",
      onProblem: (m) => problems.push(m),
    })
    store.insertVerdict({ checkId: "A", label: "FAIL", rationale: "r", passed: false })
    await store.flush()
    expect(problems).toEqual([])
    expect(existsSync(folder())).toBe(false)
  })

  it("puts the whole reason, with its trailing blank lines removed, above the evidence", async () => {
    const options = { cwd: dir, mode: "all" as const }
    createEvidenceLogHandler(options)("A", evidence())
    createVerdictLogHandler(options)("A", { outcome: "fail", rationale: "reason\n\n\n" })
    await settle(options)
    expect(read("A").startsWith("Verdict: FAIL\n\nreason\n\n=== evidence ===")).toBe(true)
  })

  it("tells the first problem of each run, not only of the first run", async () => {
    const problems: string[] = []
    const store = createRepoContractLogs({
      cwd: dir,
      mode: "all",
      onProblem: (m) => problems.push(m),
      fs: { writeFile: () => Promise.reject(new Error("disk full")) },
    })
    store.saveEvidence("A", evidence())
    store.saveEvidence("B", evidence())
    await store.flush()
    store.begin()
    store.saveEvidence("A", evidence())
    await store.flush()
    expect(problems).toEqual([
      "could not write a log: disk full",
      "could not write a log: disk full",
    ])
  })

  it("encodes a check id into one file name, so it cannot leave the folder or nest", async () => {
    const options = { cwd: dir, mode: "all" as const }
    const hook = createEvidenceLogHandler(options)
    hook("../escape", evidence())
    hook("a/b", evidence())
    hook("plain-id", evidence())
    await settle(options)
    expect(readdirSync(folder()).sort()).toEqual(["..%2Fescape.log", "a%2Fb.log", "plain-id.log"])
    expect(existsSync(path.join(dir, "escape.log"))).toBe(false)
  })

  it("keeps the whole log when it has no evidence marker to cut at", async () => {
    mkdirSync(folder(), { recursive: true })
    writeFileSync(path.join(folder(), "A.log"), "written by someone else\n")
    const store = createRepoContractLogs({ cwd: dir, mode: "all" })
    store.saveEvidence("A", evidence())
    await store.flush()
    writeFileSync(path.join(folder(), "A.log"), "written by someone else\n")
    store.insertVerdict({ checkId: "A", label: "FAIL", rationale: "r", passed: false })
    await store.flush()
    expect(read("A")).toBe("Verdict: FAIL\n\nr\n\nwritten by someone else\n")
  })
})

/** An `fs` override under a name the type does not allow, as a 0.16 caller in plain JavaScript would pass it. */
function withFileOperation(name: string): object {
  return { [name]: () => Promise.resolve() }
}

describe("two runs on one folder", () => {
  /** The real disk, as a custom fs, so the store is not the one cached for the folder: a second run's store. */
  const disk = {
    makeDirectory: async (target: string) => {
      await mkdir(target, { recursive: true })
    },
    listEntries: (target: string) => readdir(target),
    readFile: (target: string) => readFileAsync(target, "utf8"),
    removeFile: (target: string) => rm(target, { force: true }),
    writeFile: (target: string, text: string) => writeFileAsync(target, text),
    createExclusiveFile: (target: string, text: string) =>
      writeFileAsync(target, text, { flag: "wx" }),
  }

  it("lets the second run write no log while the first holds the folder, and says so once", async () => {
    const first = createRepoContractLogs({ cwd: dir, mode: "all" })
    first.begin()
    first.saveEvidence("Lint", evidence({ stdout: "first run\n" }))
    await first.flush()
    first.begin()
    for (let tries = 0; tries < 200 && !existsSync(path.join(folder(), ".lock")); tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    const problems: string[] = []
    const second = createRepoContractLogs({
      cwd: dir,
      mode: "all",
      fs: disk,
      onProblem: (message) => problems.push(message),
    })
    second.begin()
    second.saveEvidence("Lint", evidence({ stdout: "second run\n" }))
    second.insertVerdict({ checkId: "Lint", label: "FAIL", rationale: "second", passed: false })
    await second.flush()
    first.saveEvidence("Lint", evidence({ stdout: "first run again\n" }))
    await first.flush()
    expect([
      problems,
      second.getHasLogs("Lint"),
      read("Lint").includes("first run again"),
      read("Lint").includes("second"),
      readdirSync(folder()),
    ]).toEqual([
      [
        `another run (process ${String(process.pid)}) is writing logs in ${folder()}; this run writes none, so the two never mix`,
      ],
      false,
      true,
      false,
      ["Lint.log"],
    ])
  })

  it("never removes the first run's log for a check that passed in the second", async () => {
    const first = createRepoContractLogs({ cwd: dir, mode: "all" })
    first.begin()
    first.saveEvidence("Lint", evidence({ stdout: "first run\n" }))
    for (let tries = 0; tries < 200 && !existsSync(path.join(folder(), "Lint.log")); tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    const second = createRepoContractLogs({ cwd: dir, mode: "failing", fs: disk })
    second.begin()
    second.saveEvidence("Lint", evidence())
    second.insertVerdict({ checkId: "Lint", label: "PASS", rationale: "ok", passed: true })
    await second.flush()
    await first.flush()
    expect(read("Lint")).toContain("first run")
  })

  it("takes the folder over from a run that is no longer going", async () => {
    mkdirSync(folder(), { recursive: true })
    const gone = spawnSync(process.execPath, ["-e", ""]).pid
    writeFileSync(
      path.join(folder(), ".lock"),
      JSON.stringify({ pid: gone, host: hostname(), owner: "left" }),
    )
    const problems: string[] = []
    const logs = createRepoContractLogs({
      cwd: dir,
      mode: "all",
      fs: disk,
      onProblem: (m) => problems.push(m),
    })
    logs.begin()
    logs.saveEvidence("Lint", evidence())
    await logs.flush()
    expect([problems, readdirSync(folder())]).toEqual([[], ["Lint.log"]])
  })

  it.each([
    ["another machine", { host: "another-machine" }],
    ["no machine", {}],
  ])(
    "never takes over a hold from %s, even when its process id is not running here",
    async (_name, host) => {
      mkdirSync(folder(), { recursive: true })
      const gone = spawnSync(process.execPath, ["-e", ""]).pid
      const hold = JSON.stringify({ pid: gone, ...host, owner: "elsewhere" })
      writeFileSync(path.join(folder(), ".lock"), hold)
      const problems: string[] = []
      const logs = createRepoContractLogs({
        cwd: dir,
        mode: "all",
        fs: disk,
        onProblem: (m) => problems.push(m),
      })
      logs.begin()
      logs.saveEvidence("Lint", evidence())
      await logs.flush()
      expect(problems).toEqual([
        `another run (process ${String(gone)}) is writing logs in ${folder()}; this run writes none, so the two never mix`,
      ])
      expect(readFileSync(path.join(folder(), ".lock"), "utf8")).toBe(hold)
    },
  )

  it("leaves a hold another run took over when it flushes", async () => {
    const logs = createRepoContractLogs({ cwd: dir, mode: "all", fs: disk })
    logs.begin()
    logs.saveEvidence("Lint", evidence())
    for (let tries = 0; tries < 200 && !existsSync(path.join(folder(), "Lint.log")); tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    writeFileSync(
      path.join(folder(), ".lock"),
      JSON.stringify({ pid: process.pid, owner: "other" }),
    )
    await logs.flush()
    expect(JSON.parse(readFileSync(path.join(folder(), ".lock"), "utf8"))).toEqual({
      pid: process.pid,
      owner: "other",
    })
  })

  it("keeps its own hold when the same run begins again", async () => {
    const problems: string[] = []
    const logs = createRepoContractLogs({
      cwd: dir,
      mode: "all",
      fs: disk,
      onProblem: (m) => problems.push(m),
    })
    logs.begin()
    logs.begin()
    logs.saveEvidence("Lint", evidence())
    await logs.flush()
    expect([problems, readdirSync(folder())]).toEqual([[], ["Lint.log"]])
  })

  /**
   * Runs one check's evidence through a store of its own.
   * @param over - The file operations to replace.
   * @returns What the store told its listener, whether it has the log, and the folder's files.
   */
  const runWith = async (over: Partial<typeof disk>) => {
    const problems: string[] = []
    const logs = createRepoContractLogs({
      cwd: dir,
      mode: "all",
      fs: { ...disk, ...over },
      onProblem: (message) => problems.push(message),
    })
    logs.begin()
    logs.saveEvidence("Lint", evidence())
    await logs.flush()
    return {
      problems,
      hasLog: logs.getHasLogs("Lint"),
      count: logs.count(),
      files: readdirSync(folder()),
    }
  }
  const blockedBy = (holder: string) =>
    `another run (process ${holder}) is writing logs in ${folder()}; this run writes none, so the two never mix`
  const writeHold = (text: string) => {
    mkdirSync(folder(), { recursive: true })
    writeFileSync(path.join(folder(), ".lock"), text)
  }

  it("tells why the hold could not be created, when that is not another run's hold", async () => {
    const { problems } = await runWith({
      createExclusiveFile: () =>
        Promise.reject(Object.assign(new Error("EACCES: not allowed"), { code: "EACCES" })),
    })
    expect(problems).toEqual(["could not write a log: EACCES: not allowed"])
  })

  it.each([
    ["is not JSON", "{"],
    ["is empty", ""],
    ["is null", "null"],
    ["is a number", "7"],
  ])("removes a hold that %s and takes the folder", async (_name, text) => {
    writeHold(text)
    expect(await runWith({})).toEqual({ problems: [], hasLog: true, count: 1, files: ["Lint.log"] })
  })

  it("names the holder unknown when the hold gives no process number", async () => {
    writeHold(JSON.stringify({ pid: "12", host: hostname(), owner: "other" }))
    expect(await runWith({})).toEqual({
      problems: [blockedBy("unknown")],
      hasLog: false,
      count: 0,
      files: [".lock"],
    })
  })

  it("tries twice, then writes nothing, when an unreadable hold cannot be removed", async () => {
    writeHold("{")
    let tries = 0
    const result = await runWith({
      createExclusiveFile: (target, text) => {
        tries += 1
        return disk.createExclusiveFile(target, text)
      },
      removeFile: () => Promise.resolve(),
    })
    expect([tries, result]).toEqual([
      2,
      { problems: [blockedBy("unknown")], hasLog: false, count: 0, files: [".lock"] },
    ])
  })

  it("writes nothing and does not reject when blocked with no listener", async () => {
    const hold = JSON.stringify({ pid: process.pid, host: hostname(), owner: "other" })
    writeHold(hold)
    const logs = createRepoContractLogs({ cwd: dir, mode: "all", fs: disk })
    logs.begin()
    logs.saveEvidence("Lint", evidence())
    await expect(logs.flush()).resolves.toBeUndefined()
    expect([logs.count(), readdirSync(folder())]).toEqual([0, [".lock"]])
  })

  it("neither reads nor changes a hold when a custom fs has no createExclusiveFile", async () => {
    const hold = JSON.stringify({ pid: process.pid, host: hostname(), owner: "other" })
    writeHold(hold)
    const readPaths: string[] = []
    const logs = createRepoContractLogs({
      cwd: dir,
      mode: "all",
      fs: {
        makeDirectory: disk.makeDirectory,
        listEntries: disk.listEntries,
        removeFile: disk.removeFile,
        writeFile: disk.writeFile,
        readFile: (target) => {
          readPaths.push(path.basename(target))
          return disk.readFile(target)
        },
      },
    })
    logs.begin()
    logs.saveEvidence("Lint", evidence())
    await logs.flush()
    expect([
      logs.getHasLogs("Lint"),
      readPaths,
      readdirSync(folder()).sort(),
      readFileSync(path.join(folder(), ".lock"), "utf8"),
    ]).toEqual([true, [], [".lock", "Lint.log"], hold])
  })

  it("writes without a hold when a custom fs has no createExclusiveFile", async () => {
    const unlocked = {
      makeDirectory: disk.makeDirectory,
      listEntries: disk.listEntries,
      readFile: disk.readFile,
      removeFile: disk.removeFile,
      writeFile: disk.writeFile,
    }
    const logs = createRepoContractLogs({ cwd: dir, mode: "all", fs: unlocked })
    logs.begin()
    logs.saveEvidence("Lint", evidence())
    await logs.flush()
    expect(readdirSync(folder())).toEqual(["Lint.log"])
  })
})

describe("the fs option", () => {
  it.each([
    ["mkdir", "makeDirectory"],
    ["readdir", "listEntries"],
    ["rm", "removeFile"],
  ])("refuses the 0.16 name %s and names %s instead", (old, current) => {
    const options: RepoContractLogsOptions = { cwd: dir, fs: { ...withFileOperation(old) } }
    expect(() => createRepoContractLogs(options)).toThrow(
      new TypeError(
        `createRepoContractLogs takes no "${old}" file operation; it is now "${current}"`,
      ),
    )
  })

  it("refuses a key that is no file operation, and lists the six it takes", () => {
    const options: RepoContractLogsOptions = { cwd: dir, fs: { ...withFileOperation("copyFile") } }
    expect(() => createRepoContractLogs(options)).toThrow(
      new TypeError(
        'createRepoContractLogs takes no "copyFile" file operation; fs takes makeDirectory, listEntries, readFile, removeFile, writeFile, createExclusiveFile',
      ),
    )
  })

  it("refuses a stale key through both hooks before anything reaches the disk", () => {
    const options: RepoContractLogsOptions = { cwd: dir, fs: { ...withFileOperation("mkdir") } }
    expect(() => createEvidenceLogHandler(options)).toThrow(TypeError)
    expect(() => createVerdictLogHandler(options)).toThrow(TypeError)
    expect(existsSync(path.join(dir, REPO_CONTRACT_LOG_DIRECTORY))).toBe(false)
  })

  it("accepts all five file operations by their names", () => {
    const fs = {
      makeDirectory: () => Promise.resolve(),
      listEntries: () => Promise.resolve([]),
      readFile: () => Promise.resolve(""),
      removeFile: () => Promise.resolve(),
      writeFile: () => Promise.resolve(),
    }
    expect(() => createRepoContractLogs({ cwd: dir, fs })).not.toThrow()
  })
})
