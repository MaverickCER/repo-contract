/**
 * Threat model row 3 (SECURITY.md, Spawned tool, spoofing and denial of service). The attacker knows the library
 * reads no environment of its own, so they try the process's `PATH` to plant a binary of the same name, and they
 * try a tool that forks a child to outlive `timeoutMs`. The promise, on POSIX and Windows alike: the command
 * resolves through the `PATH` given in `env`, and `timeoutMs` kills the tool and the processes it started (on
 * Windows, through the `killProcessTree` the config passes).
 */
import { spawnSync } from "node:child_process"
import {
  chmodSync,
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { runRepoContract } from "../../../src/run-repo-contract.js"
import { testSpawn } from "../../helpers/test-spawn.js"
import { attackFolder } from "./helpers.js"

const folder = attackFolder("tool")
const posix = process.platform !== "win32"

/**
 * Plants a tool named `rc-attack-tool` that prints the folder it was started from. On POSIX it is a shell script;
 * on Windows, where a command resolves to an `.exe` through `PATH` without a shell, it is a link to this Node.
 * @param dir - Where to write it.
 */
function plantTool(dir: string): void {
  if (posix) {
    const file = path.join(dir, "rc-attack-tool")
    writeFileSync(file, `#!/bin/sh\nprintf '%s' '${dir}'\n`)
    chmodSync(file, 0o755)
    return
  }
  const file = path.join(dir, "rc-attack-tool.exe")
  try {
    linkSync(process.execPath, file)
  } catch {
    // Another volume: a copy runs the same way.
    copyFileSync(process.execPath, file)
  }
}

/** The arguments that make the Windows tool, a Node, print its own folder; the POSIX script takes none. */
const PRINT_FOLDER = posix
  ? []
  : ["-e", "process.stdout.write(require('node:path').dirname(process.execPath))"]

/**
 * @param pid - A process id.
 * @returns Whether that process still exists.
 */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe("attack: the spawned tool", () => {
  it("resolves the command through the PATH the config gives, never the process's own", async () => {
    const planted = path.join(folder, "planted")
    const trusted = path.join(folder, "trusted")
    for (const dir of [planted, trusted]) {
      mkdirSync(dir, { recursive: true })
      plantTool(dir)
    }
    const before = process.env.PATH
    process.env.PATH = `${planted}${path.delimiter}${before ?? ""}`
    try {
      const { evidence } = await runRepoContract({
        checks: {
          tool: {
            run: ["rc-attack-tool", ...PRINT_FOLDER],
            policy: () => ({ outcome: "pass", rationale: "ran" }),
          },
        },
        spawn: testSpawn,
        // Windows needs SystemRoot to start most programs; it names no folder a tool is found in.
        env: posix ? { PATH: trusted } : { PATH: trusted, SystemRoot: process.env.SystemRoot },
      })
      expect(evidence.checks.tool.stdout).toBe(trusted)
    } finally {
      process.env.PATH = before
    }
  })

  // On Windows the tree is killed through `killProcessTree`, which a config passes there; POSIX kills the group.
  it("kills a tool and the child it forked when timeoutMs passes", async () => {
    const pidFile = path.join(folder, "grandchild.pid")
    const script = [
      "const { spawn } = require('node:child_process')",
      "const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })",
      `require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(child.pid))`,
      "setInterval(() => {}, 1000)",
    ].join(";")
    const started = Date.now()
    const { evidence, verdict } = await runRepoContract({
      checks: {
        hang: {
          run: [process.execPath, "-e", script],
          // Long enough to start two node processes on a loaded machine, so the pid file exists.
          timeoutMs: 4000,
          policy: ({ result }) =>
            result.status === "completed"
              ? { outcome: "pass", rationale: "finished" }
              : { outcome: "fail", rationale: `ended ${result.status}` },
        },
      },
      spawn: testSpawn,
      killProcessTree: spawnSync,
      env: process.env,
    })
    expect(Date.now() - started).toBeLessThan(15_000)
    expect(evidence.checks.hang.status).toBe("timed_out")
    expect(verdict.passed).toBe(false)
    expect(existsSync(pidFile)).toBe(true)
    const pid = Number(readFileSync(pidFile, "utf8"))
    await expect.poll(() => alive(pid), { timeout: 5000 }).toBe(false)
  })
})
