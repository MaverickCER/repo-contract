/**
 * Threat model row 4 (SECURITY.md, Report files, tampering). The attacker controls the repository a check runs in
 * and knows the `createTestCheck()` preset judges `reports/vitest/vitest-report.json`. They plant a passing report and try to
 * have it judged instead of the run's own: an old file left in place, a link to a file they wrote, or a FIFO that
 * hangs the reader. The promise: a report is opened without following a link, checked as a regular file through
 * the same handle, and must be from this run.
 */
import { mkdirSync, symlinkSync, utimesSync, writeFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { createTestCheck as testPreset } from "../../../src/presets/test.js"
import { plantFifo } from "../../helpers/plant-fifo.js"
import { fakeCheckEvidence, fakeContext } from "../../unit/presets/fixtures.js"
import { attackFolder } from "./helpers.js"

const root = attackFolder("report")
const REPORT = "reports/vitest/vitest-report.json"
const PASSING = JSON.stringify({
  numTotalTests: 3,
  numTotalTestSuites: 1,
  numFailedTests: 0,
  numFailedTestSuites: 0,
  numPassedTests: 3,
  testResults: [],
})
const posix = process.platform !== "win32"

let counter = 0
/** @returns A fresh project folder with an empty reports/vitest/ folder. */
function project(): string {
  const cwd = path.join(root, `case-${String(counter++)}`)
  mkdirSync(path.join(cwd, "reports", "vitest"), { recursive: true })
  return cwd
}

/**
 * @param cwd - The project folder.
 * @returns The `createTestCheck()` preset's verdict for a run that started now and exited 0.
 */
async function judge(cwd: string) {
  const startedAt = new Date().toISOString()
  return testPreset().policy(fakeContext(fakeCheckEvidence({ cwd, startedAt, exitCode: 0 })))
}

describe("attack: a planted test report", () => {
  it("judges this run's own report, as the control", async () => {
    const cwd = project()
    writeFileSync(path.join(cwd, REPORT), PASSING)
    expect((await judge(cwd)).outcome).toBe("pass")
  })

  it("fails a passing report left from an earlier run", async () => {
    const cwd = project()
    const file = path.join(cwd, REPORT)
    writeFileSync(file, PASSING)
    const hourAgo = new Date(Date.now() - 3_600_000)
    utimesSync(file, hourAgo, hourAgo)
    expect((await judge(cwd)).outcome).toBe("fail")
  })

  it.runIf(posix)(
    "fails when the report is a link to a passing file the attacker wrote",
    async () => {
      const cwd = project()
      const planted = path.join(cwd, "planted.json")
      writeFileSync(planted, PASSING)
      symlinkSync(planted, path.join(cwd, REPORT))
      expect((await judge(cwd)).outcome).toBe("fail")
    },
  )

  it.runIf(posix)("fails, without hanging, when the report is a FIFO", async () => {
    const cwd = project()
    plantFifo(path.join(cwd, REPORT))
    const started = Date.now()
    expect((await judge(cwd)).outcome).toBe("fail")
    expect(Date.now() - started).toBeLessThan(5000)
  })

  it("fails when the report is a folder", async () => {
    const cwd = project()
    mkdirSync(path.join(cwd, REPORT))
    expect((await judge(cwd)).outcome).toBe("fail")
  })
})
