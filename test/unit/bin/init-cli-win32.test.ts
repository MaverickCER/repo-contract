import { existsSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"
import type * as NodeFs from "node:fs"
import { CONFIG_LINES } from "../../helpers/generated-config-lines.js"

// The file system as Windows presents it to init, so a Windows-only break fails here first: no
// O_NOFOLLOW or O_NONBLOCK constants, EINVAL for O_TRUNC without O_CREAT (libuv opens that with
// TRUNCATE_EXISTING, which Windows refuses), and an exclusive create that writes through a dangling
// link.
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof NodeFs>()
  const constants = Object.fromEntries(
    Object.entries(fs.constants).filter(([name]) => name !== "O_NOFOLLOW" && name !== "O_NONBLOCK"),
  )
  const openSync = (file: string, flags: number, mode?: number) => {
    if ((flags & fs.constants.O_TRUNC) !== 0 && (flags & fs.constants.O_CREAT) === 0) {
      throw Object.assign(new Error(`EINVAL: invalid argument, open '${file}'`), { code: "EINVAL" })
    }
    return fs.openSync(file, flags, mode)
  }
  const writeFileSync = (
    file: string | number,
    data: string,
    options?: NodeFs.WriteFileOptions,
  ) => {
    // init passes numeric open flags; Node's types name only the string form.
    const flag =
      typeof options === "object" && options !== null ? (options.flag as unknown) : undefined
    if (
      typeof file === "string" &&
      typeof flag === "number" &&
      (flag & fs.constants.O_EXCL) !== 0
    ) {
      const link = fs.lstatSync(file, { throwIfNoEntry: false })
      if (link?.isSymbolicLink() === true && !fs.existsSync(file)) {
        fs.writeFileSync(path.resolve(path.dirname(file), fs.readlinkSync(file)), data)
        return
      }
    }
    fs.writeFileSync(file, data, options)
  }
  return { ...fs, constants, openSync, writeFileSync }
})

const { runInit } = await import("../../../bin/init-cli.mjs")

const quiet = {
  capabilityLines: CONFIG_LINES,
  stdout: () => undefined,
  stderr: () => undefined,
  loadTiers: () => Promise.reject(new Error("not needed")),
}

describe("repo-contract init on a file system shaped like Windows", () => {
  it("adds the contract script to package.json", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "init-win32-"))
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "p", devDependencies: { tsx: "^4.0.0" } }),
    )
    const errors: string[] = []
    const code = await runInit({
      ...quiet,
      argv: [],
      cwd: dir,
      stderr: (text: string) => errors.push(text),
    })
    expect([code, errors]).toEqual([0, []])
    const written = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as {
      scripts?: Record<string, string>
    }
    expect(written.scripts?.contract).toBe("tsx scripts/contract.mjs")
  })

  it("skips a dangling link at the config path and writes nothing through it", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "init-win32-"))
    const outside = mkdtempSync(path.join(tmpdir(), "init-win32-outside-"))
    const target = path.join(outside, "planted.txt")
    writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "p" }))
    symlinkSync(target, path.join(dir, "repo-contract.config.mts"))
    const code = await runInit({ ...quiet, argv: [], cwd: dir })
    expect(code).toBe(0)
    expect(existsSync(target)).toBe(false)
  })
})
