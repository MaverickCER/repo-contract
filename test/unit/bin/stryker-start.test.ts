import { EventEmitter } from "node:events"
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it, vi } from "vitest"
import { resolveStrykerBin, startStryker } from "../../../bin/mutation-cli.mjs"

const roots: string[] = []

/** The environment the host hands in; no other variable may reach Stryker. */
const HOST_ENV = { HOST: "1", VITEST_MAX_WORKERS: "4" }

/** @param spawn - the fake spawn. @returns a host with it and {@link HOST_ENV}. */
const hostOf = (spawn: Parameters<typeof startStryker>[2]["spawn"]) => ({ spawn, env: HOST_ENV })

/**
 * @param event - what the fake child emits once listened to.
 * @param value - the value it emits.
 * @returns a child that emits it on the next microtask.
 */
function child(event: "close" | "error", value: unknown): EventEmitter {
  const emitter = new EventEmitter()
  queueMicrotask(() => {
    emitter.emit(event, value)
  })
  return emitter
}
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

/**
 * @param bin - the `bin` field of the installed `@stryker-mutator/core`, or `undefined` for no install.
 * @param writeBin - whether the bin file exists on disk.
 * @returns a project root.
 */
function project(bin: unknown, writeBin = true): string {
  // Real path: Node's resolver returns one, and macOS's temp folder sits behind a link.
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "rc-stryker-start-")))
  roots.push(root)
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "demo" }))
  if (bin === undefined) return root
  const core = path.join(root, "node_modules", "@stryker-mutator", "core")
  mkdirSync(path.join(core, "bin"), { recursive: true })
  writeFileSync(
    path.join(core, "package.json"),
    JSON.stringify({ name: "@stryker-mutator/core", version: "9.0.0", bin }),
  )
  if (writeBin) writeFileSync(path.join(core, "bin", "stryker.js"), "")
  return root
}

describe("resolveStrykerBin", () => {
  it.each([
    ["an object bin", { stryker: "./bin/stryker.js" }],
    ["a string bin", "./bin/stryker.js"],
  ])("finds the project's own Stryker binary from %s", (_label, bin) => {
    const root = project(bin)
    expect(resolveStrykerBin(root)).toEqual({
      ok: true,
      file: path.join(root, "node_modules", "@stryker-mutator", "core", "bin", "stryker.js"),
    })
  })

  it("names the fix when @stryker-mutator/core is not installed in the project", () => {
    const result = resolveStrykerBin(project(undefined))
    expect(result.ok).toBe(false)
    expect(result.ok ? "" : result.error).toMatch(
      /^@stryker-mutator\/core is not installed in .+\. Install it as a development dependency: npm install --save-dev @stryker-mutator\/core$/,
    )
  })

  it.each([
    ["no stryker bin entry", { other: "./bin/other.js" }],
    ["a bin that leaves the package", { stryker: "../../../evil.js" }],
    ["a bin of the wrong type", 5],
    ["a null bin", null],
  ])("refuses an install with %s", (_label, bin) => {
    const result = resolveStrykerBin(project(bin))
    expect(result.ok).toBe(false)
    expect(result.ok ? "" : result.error).toMatch(
      /^The installed @stryker-mutator\/core names no stryker binary inside itself\. Reinstall it/,
    )
  })

  it("names a manifest that is not JSON as broken, not as missing", () => {
    const root = project({ stryker: "./bin/stryker.js" })
    writeFileSync(
      path.join(root, "node_modules", "@stryker-mutator", "core", "package.json"),
      '{"bin":',
    )
    const result = resolveStrykerBin(root)
    expect(result.ok ? "" : result.error).toMatch(
      /^The installed @stryker-mutator\/core has a package\.json that cannot be read \(Error.*: Invalid package config .+\)\. Reinstall it: npm install --save-dev @stryker-mutator\/core$/s,
    )
  })

  // Older versions of Node's resolver find an unreadable manifest without reading it, and only the read fails.
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "names a manifest this process cannot read, with the reason",
    () => {
      const root = project({ stryker: "./bin/stryker.js" })
      const manifest = path.join(root, "node_modules", "@stryker-mutator", "core", "package.json")
      chmodSync(manifest, 0o000)
      try {
        const result = resolveStrykerBin(root)
        expect(result.ok ? "" : result.error).toMatch(
          /^The installed @stryker-mutator\/core has a package\.json that cannot be read \(.*(?:EACCES|permission denied).*\)\. Reinstall it/,
        )
      } finally {
        chmodSync(manifest, 0o644)
      }
    },
  )

  it("refuses an install whose binary file is missing", () => {
    const result = resolveStrykerBin(project({ stryker: "./bin/stryker.js" }, false))
    expect(result.ok ? "" : result.error).toMatch(
      /^The installed @stryker-mutator\/core has no .+stryker\.js\. Reinstall it/,
    )
  })
})

describe("startStryker", () => {
  it("runs the resolved binary with this Node, no shell, whatever PATH holds", async () => {
    const root = project({ stryker: "./bin/stryker.js" })
    const calls: { command: string; args: readonly string[]; options: Record<string, unknown> }[] =
      []
    const result = await startStryker(
      ["run", "stryker.config.json"],
      { cwd: root, quiet: true, env: { PATH: "" } },
      hostOf((command, args, options) => {
        calls.push({ command, args, options })
        return child("close", 0)
      }),
    )
    expect(result).toEqual({ exitCode: 0 })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.command).toBe(process.execPath)
    expect(calls[0]?.args).toEqual([
      path.join(root, "node_modules", "@stryker-mutator", "core", "bin", "stryker.js"),
      "run",
      "stryker.config.json",
    ])
    expect(calls[0]?.options).toMatchObject({
      cwd: root,
      shell: false,
      stdio: ["ignore", "ignore", "ignore"],
    })
  })

  it("forwards Stryker's output when not quiet and returns its last 4,000 characters", async () => {
    const forwarded: string[] = []
    const options: Record<string, unknown>[] = []
    const result = await startStryker(
      ["run"],
      { cwd: project({ stryker: "./bin/stryker.js" }), quiet: false },
      hostOf((_command, _args, given) => {
        options.push(given)
        const emitter = Object.assign(new EventEmitter(), {
          stdout: new EventEmitter(),
          stderr: new EventEmitter(),
        })
        queueMicrotask(() => {
          emitter.stdout.emit("data", Buffer.from(`start\n${"a".repeat(5_000)}`))
          emitter.stderr.emit("data", Buffer.from("\nError: initial run failed\n"))
          emitter.emit("close", 1)
        })
        return emitter
      }),
      (text) => forwarded.push(text),
    )
    const whole = `start\n${"a".repeat(5_000)}\nError: initial run failed\n`
    expect(options[0]).toMatchObject({ stdio: ["ignore", "pipe", "pipe"] })
    expect(forwarded.join("")).toBe(whole)
    expect(result).toEqual({ exitCode: 1, output: whole.slice(-4_000) })
  })

  it("lays the given environment over the host's, and passes the host's when none is given", async () => {
    const root = project({ stryker: "./bin/stryker.js" })
    const given: unknown[] = []
    const spawnProcess = (
      _command: string,
      _args: readonly string[],
      options: Record<string, unknown>,
    ) => {
      given.push(options.env)
      return child("close", 0)
    }
    await startStryker(
      ["run"],
      { cwd: root, quiet: true, env: { VITEST_MAX_WORKERS: "1" } },
      { spawn: spawnProcess, env: HOST_ENV },
    )
    await startStryker(["run"], { cwd: root, quiet: true }, { spawn: spawnProcess, env: HOST_ENV })
    expect(given[0]).toEqual({ ...HOST_ENV, VITEST_MAX_WORKERS: "1" })
    expect(given[1]).toBe(HOST_ENV)
  })

  it("returns all of a short output, and forwards it to stderr by default", async () => {
    const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true)
    try {
      const result = await startStryker(
        ["run"],
        { cwd: project({ stryker: "./bin/stryker.js" }), quiet: false },
        hostOf(() => {
          const emitter = Object.assign(new EventEmitter(), {
            stdout: new EventEmitter(),
            stderr: new EventEmitter(),
          })
          queueMicrotask(() => {
            emitter.stdout.emit("data", Buffer.from("short\n"))
            emitter.emit("close", 0)
          })
          return emitter
        }),
      )
      expect(result).toEqual({ exitCode: 0, output: "short\n" })
      expect(write).toHaveBeenCalledWith("short\n")
    } finally {
      write.mockRestore()
    }
  })

  it("never listens to the output when quiet, even from a child that has streams", async () => {
    const forwarded: string[] = []
    const result = await startStryker(
      ["run"],
      { cwd: project({ stryker: "./bin/stryker.js" }), quiet: true },
      hostOf(() => {
        const emitter = Object.assign(new EventEmitter(), {
          stdout: new EventEmitter(),
          stderr: new EventEmitter(),
        })
        queueMicrotask(() => {
          emitter.stdout.emit("data", Buffer.from("noise"))
          emitter.emit("close", 0)
        })
        return emitter
      }),
      (text) => forwarded.push(text),
    )
    expect(forwarded).toEqual([])
    expect(result).toEqual({ exitCode: 0 })
  })

  it("reports the resolution problem without spawning when Stryker is not installed", async () => {
    let spawned = false
    const result = await startStryker(
      ["run"],
      { cwd: project(undefined), quiet: false },
      hostOf(() => {
        spawned = true
        return new EventEmitter()
      }),
    )
    expect(spawned).toBe(false)
    expect(result.exitCode).toBeNull()
    expect(result.error).toMatch(/^@stryker-mutator\/core is not installed in /)
  })

  it("reports a spawn error as the start failure", async () => {
    const result = await startStryker(
      ["run"],
      { cwd: project({ stryker: "./bin/stryker.js" }), quiet: false },
      hostOf(() => child("error", new Error("EACCES"))),
    )
    expect(result).toEqual({ exitCode: null, error: "EACCES" })
  })
})
