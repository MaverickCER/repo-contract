// A preset script that meets a file it cannot read stops with exit 74 and a marker line, and the preset's policy
// fails naming the file and REPO_CONTRACT_FS_UNREADABLE. Before, each of these read the file as missing: a dropped
// .licensee.json policy, an undercounted bundle, a skipped version-file comparison, or a "missing" verdict.
import { spawnSync } from "node:child_process"
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  READ_IF_PRESENT_SOURCE,
  UNREADABLE_EXIT_CODE,
  UNREADABLE_MARKER,
  checkUnreadableFile,
  unreadableFailure,
} from "../../../../src/presets/shared/unreadable-file.js"
import { createCoverageCheck } from "../../../../src/presets/coverage.js"
import { createDistNoUrlsCheck } from "../../../../src/presets/dist-no-urls.js"
import { createEnginesCheck } from "../../../../src/presets/engines.js"
import { createLicenseCheck } from "../../../../src/presets/license.js"
import { createLockfileCheck } from "../../../../src/presets/lockfile.js"
import { createOpenssfScorecardCheck } from "../../../../src/presets/openssf-scorecard.js"
import { createSbomCheck } from "../../../../src/presets/sbom.js"
import { createSizeCheck } from "../../../../src/presets/size.js"
import type { CheckDefinitionConfig, CheckEvidence, PolicyResult } from "../../../../src/types.js"
import { fakeCheckEvidence, fakeContext } from "../fixtures.js"

const DOCS = "https://maverickcer.github.io/repo-contract/errors/REPO_CONTRACT.FS_UNREADABLE/"

const made: string[] = []
afterEach(() => {
  // Newest first: a locked folder inside another is opened before its parent is removed.
  for (const dir of made.splice(0).reverse()) {
    chmodSync(dir, 0o700)
    rmSync(dir, { recursive: true, force: true })
  }
})

/** @returns a fresh project folder under the OS temp folder, removed after the test. */
function project(files: Readonly<Record<string, string>> = {}): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "rc-unreadable-"))
  made.push(dir)
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    writeFileSync(path.join(dir, file), text)
  }
  return dir
}

/**
 * Runs a preset's `node -e` script for real, in `cwd`, and records it as the runner would.
 * @param check - the preset's check.
 * @param cwd - the project.
 * @returns the evidence its policy reads.
 */
function runScript(check: CheckDefinitionConfig, cwd: string): CheckEvidence {
  const [command, ...args] = check.run
  expect(command).toBe("node")
  const ran = spawnSync(process.execPath, args, { cwd, encoding: "utf8" })
  return fakeCheckEvidence({
    command: "node",
    args,
    exitCode: ran.status,
    stdout: ran.stdout,
    stderr: ran.stderr,
    status: "completed",
  })
}

/**
 * @param check - the preset's check.
 * @param result - its evidence.
 * @returns its verdict.
 */
async function judge(check: CheckDefinitionConfig, result: CheckEvidence): Promise<PolicyResult> {
  return await check.policy(fakeContext(result))
}

/**
 * @param verdict - a preset's verdict.
 * @param file - the file it must name.
 * @param errno - the system code it must name.
 */
function expectRefused(verdict: PolicyResult, file: string, errno: string): void {
  expect(verdict.outcome).toBe("fail")
  expect(verdict.rationale).toBe(
    `REPO_CONTRACT_FS_UNREADABLE: cannot read ${file} (${errno}). It is there, but this run may not read it, so ` +
      `the check cannot judge it. Fix the file's permissions, then run again. ${DOCS}`,
  )
}

describe("checkUnreadableFile", () => {
  const marked = (file: unknown, code: unknown) =>
    fakeCheckEvidence({
      exitCode: UNREADABLE_EXIT_CODE,
      stderr: `noise\n${UNREADABLE_MARKER}${JSON.stringify({ file, code })}\n`,
    })

  it("fails naming the file and the code when the script stopped on an unreadable file", () => {
    expectRefused(
      checkUnreadableFile(marked("a.json", "EACCES")) ?? unreadableFailure("", ""),
      "a.json",
      "EACCES",
    )
  })

  it("names what the marker leaves out generically", () => {
    expectRefused(
      checkUnreadableFile(marked(1, null)) ?? unreadableFailure("", ""),
      "a file",
      "UNKNOWN",
    )
  })

  it("leaves every other run to the preset", () => {
    const line = `${UNREADABLE_MARKER}${JSON.stringify({ file: "a", code: "EACCES" })}`
    for (const result of [
      fakeCheckEvidence({ exitCode: UNREADABLE_EXIT_CODE, stderr: "no marker" }),
      fakeCheckEvidence({ exitCode: 1, stderr: line }),
      fakeCheckEvidence({
        exitCode: UNREADABLE_EXIT_CODE,
        stderr: `${UNREADABLE_MARKER}{not json`,
      }),
      fakeCheckEvidence({ exitCode: null, status: "timed_out", stderr: line }),
    ]) {
      expect(checkUnreadableFile(result), result.stderr).toBeUndefined()
    }
  })

  it("does not read the marker's fields through a polluted prototype", () => {
    const result = fakeCheckEvidence({
      exitCode: UNREADABLE_EXIT_CODE,
      stderr: `${UNREADABLE_MARKER}${JSON.stringify(Object.create({ file: "inherited" }))}`,
    })
    expectRefused(checkUnreadableFile(result) ?? unreadableFailure("", ""), "a file", "UNKNOWN")
  })
})

describe("READ_IF_PRESENT_SOURCE", () => {
  /**
   * @param program - what to run after the pasted functions.
   * @param target - the path it reads, as `process.argv[1]`.
   * @returns how the script ended.
   */
  const run = (program: string, target: string) =>
    spawnSync(process.execPath, ["-e", `${READ_IF_PRESENT_SOURCE}\n${program}`, target], {
      encoding: "utf8",
    })

  it("answers undefined for a missing file and for a path below a file", () => {
    const dir = project({ plain: "" })
    for (const target of [path.join(dir, "missing"), path.join(dir, "plain", "below")]) {
      const ran = run(
        "process.stdout.write(String(readIfPresent(process.argv[1]) === undefined && statIfPresent(process.argv[1]) === undefined && lstatIfPresent(process.argv[1]) === undefined))",
        target,
      )
      expect(ran.stdout, target).toBe("true")
      expect(ran.status).toBe(0)
    }
  })

  it("stops with exit 74 and the marker for a path that is there but cannot be read as a file", () => {
    const dir = project()
    const ran = run("readIfPresent(process.argv[1]); process.stdout.write('went on')", dir)
    expect(ran.status).toBe(UNREADABLE_EXIT_CODE)
    expect(ran.stdout).toBe("")
    expect(ran.stderr).toBe(
      `${UNREADABLE_MARKER}${JSON.stringify({ file: dir, code: "EISDIR" })}\n`,
    )
  })

  it("does not take a polluted Object.prototype.code as missing", () => {
    const dir = project()
    const ran = run(
      'Object.prototype.code = "ENOENT"; readIfPresent(process.argv[1]); process.stdout.write("went on")',
      dir,
    )
    expect(ran.status).toBe(UNREADABLE_EXIT_CODE)
    expect(ran.stdout).toBe("")
  })
})

// chmod has no effect on Windows and root reads through it; Windows makes no symbolic links without a privilege.
describe.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
  "a preset that meets an unreadable file",
  () => {
    /**
     * @param dir - the project.
     * @param file - a file in it to lock.
     */
    const lock = (dir: string, file: string): void => {
      chmodSync(path.join(dir, file), 0o000)
    }

    it("engines: refuses an unreadable .nvmrc instead of skipping the version comparison", async () => {
      const dir = project({ "package.json": '{"engines":{"node":">=22"}}', ".nvmrc": "20" })
      lock(dir, ".nvmrc")
      const check = createEnginesCheck()
      expectRefused(await judge(check, runScript(check, dir)), ".nvmrc", "EACCES")
    })

    it("engines: refuses an unreadable package.json instead of calling it missing", async () => {
      const dir = project({ "package.json": '{"engines":{"node":">=22"}}' })
      lock(dir, "package.json")
      const check = createEnginesCheck()
      expectRefused(await judge(check, runScript(check, dir)), "package.json", "EACCES")
    })

    it("lockfile: refuses an unreadable package-lock.json instead of calling it missing", async () => {
      const dir = project({
        "package.json": "{}",
        "package-lock.json": '{"lockfileVersion":3,"packages":{}}',
      })
      lock(dir, "package-lock.json")
      const check = createLockfileCheck()
      expectRefused(await judge(check, runScript(check, dir)), "package-lock.json", "EACCES")
    })

    it("license: refuses a .licensee.json it cannot inspect instead of falling back to --osi", async () => {
      const dir = project({
        "node_modules/licensee/package.json": '{"name":"licensee","bin":"cli.js"}',
        "node_modules/licensee/cli.js": 'process.stdout.write("licensee ran")',
      })
      const policy = path.join(dir, ".licensee.json")
      symlinkSync(policy, policy)
      const check = createLicenseCheck()
      const result = runScript(check, dir)
      expect(result.stdout).toBe("")
      // The launcher names it from process.cwd(), the real path of the project.
      expectRefused(
        await judge(check, result),
        path.join(realpathSync(dir), ".licensee.json"),
        "ELOOP",
      )
    })

    it("size: refuses an unreadable chunk instead of leaving it out of the measured size", async () => {
      const dir = project({
        "dist/index.js": 'import "./chunk-a.js"\n',
        "dist/chunk-a.js": "export const a = 1\n",
      })
      lock(dir, "dist/chunk-a.js")
      const check = createSizeCheck({ budgets: [{ file: "dist/index.js", maxGzipBytes: 10_000 }] })
      expectRefused(await judge(check, runScript(check, dir)), "dist/chunk-a.js", "EACCES")
    })

    it("coverage: refuses an unreadable summary instead of calling it missing", async () => {
      const dir = project({ "coverage/coverage-summary.json": '{"total":{}}' })
      lock(dir, "coverage/coverage-summary.json")
      const check = createCoverageCheck()
      expectRefused(
        await judge(check, runScript(check, dir)),
        "coverage/coverage-summary.json",
        "EACCES",
      )
    })

    it("openssf-scorecard: refuses an unreadable report instead of calling it missing", async () => {
      const dir = project({ "reports/scorecard.json": '{"score":10,"checks":[]}' })
      lock(dir, "reports/scorecard.json")
      const check = createOpenssfScorecardCheck()
      expectRefused(await judge(check, runScript(check, dir)), "reports/scorecard.json", "EACCES")
    })

    const LOCK = '{"name":"x","lockfileVersion":3,"packages":{"":{"name":"x","version":"1.0.0"}}}'

    it("sbom: refuses an unreadable committed SBOM instead of calling it missing", async () => {
      const dir = project({ "package-lock.json": LOCK, "docs/sbom.cdx.json": "{}" })
      lock(dir, "docs/sbom.cdx.json")
      const check = createSbomCheck({ productionOutput: null })
      expectRefused(await judge(check, runScript(check, dir)), "docs/sbom.cdx.json", "EACCES")
    })

    it("sbom: refuses, writing nothing, a write target it cannot inspect", async () => {
      const dir = project({ "package-lock.json": LOCK, "docs/keep.txt": "" })
      chmodSync(path.join(dir, "docs"), 0o000)
      made.push(path.join(dir, "docs"))
      const check = createSbomCheck({ productionOutput: null, write: true })
      expectRefused(
        await judge(check, runScript(check, dir)),
        // The generator names the target through the real path of its folder.
        path.join(realpathSync(dir), "docs", "sbom.cdx.json"),
        "EACCES",
      )
    })

    it("dist-no-urls: refuses a dist folder it cannot inspect instead of calling it absent", async () => {
      const dir = project()
      const dist = path.join(dir, "dist")
      symlinkSync(dist, dist)
      const check = createDistNoUrlsCheck()
      expectRefused(await judge(check, runScript(check, dir)), "dist", "ELOOP")
    })
  },
)
