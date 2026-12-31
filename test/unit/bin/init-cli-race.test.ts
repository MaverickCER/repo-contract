import * as fs from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { CONFIG_LINES } from "../../helpers/generated-config-lines.js"

// Runs a swap the moment `init` checks a given path for a link, so the path is a regular file at
// the check and a link at the use.
const swaps = new Map<string, () => void>()
const opened: number[] = []
const closed: number[] = []

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof fs>()
  const lstatSync = ((target: fs.PathLike, options?: fs.StatOptions) => {
    const swap = swaps.get(String(target))
    swaps.delete(String(target))
    try {
      return actual.lstatSync(target, options)
    } finally {
      swap?.()
    }
  }) as typeof actual.lstatSync
  const openSync = ((...args: Parameters<typeof actual.openSync>) => {
    const fd = actual.openSync(...args)
    opened.push(fd)
    return fd
  }) as typeof actual.openSync
  const closeSync = ((fd: number) => {
    closed.push(fd)
    actual.closeSync(fd)
  }) as typeof actual.closeSync
  return {
    ...actual,
    lstatSync,
    openSync,
    closeSync,
    default: { ...actual, lstatSync, openSync, closeSync },
  }
})

const { runInit } = await import("../../../bin/init-cli.mjs")

/**
 * @param target - the path to replace.
 * @param destination - where the link points.
 * @returns a swap that turns `target` into a link to `destination`.
 */
function linkInPlaceOf(target: string, destination: string): () => void {
  return () => {
    fs.rmSync(target)
    fs.symlinkSync(destination, target)
  }
}

async function init(dir: string): Promise<{ code: number; err: string }> {
  const err: string[] = []
  const code = await runInit({
    capabilityLines: CONFIG_LINES,
    argv: [],
    cwd: dir,
    stdout: () => undefined,
    stderr: (text: string) => err.push(text),
    loadTiers: () => Promise.reject(new Error("not needed")),
  })
  return { code, err: err.join("") }
}

afterEach(() => {
  swaps.clear()
  opened.length = 0
  closed.length = 0
})

describe.skipIf(process.platform === "win32")(
  "repo-contract init when a link replaces a checked path",
  () => {
    it("refuses to read package.json through a link swapped in after the check", async () => {
      const dir = fs.mkdtempSync(path.join(tmpdir(), "init-race-"))
      const outside = path.join(
        fs.mkdtempSync(path.join(tmpdir(), "init-race-out-")),
        "package.json",
      )
      fs.writeFileSync(outside, JSON.stringify({ name: "outside" }))
      const packageJson = path.join(dir, "package.json")
      fs.writeFileSync(packageJson, JSON.stringify({ name: "p", devDependencies: { tsx: "*" } }))
      swaps.set(packageJson, linkInPlaceOf(packageJson, outside))

      const { code, err } = await init(dir)

      expect(code).toBe(1)
      expect(err).toContain("is a link; init does not read or write through links.")
      expect(fs.existsSync(path.join(dir, "repo-contract.config.mts"))).toBe(false)
    })

    it("reports the open error, not a link, when package.json is removed after the check", async () => {
      const dir = fs.mkdtempSync(path.join(tmpdir(), "init-race-"))
      const packageJson = path.join(dir, "package.json")
      fs.writeFileSync(packageJson, JSON.stringify({ name: "p" }))
      swaps.set(packageJson, () => {
        fs.rmSync(packageJson)
      })

      const { code, err } = await init(dir)

      expect(code).toBe(1)
      expect(err).toContain("ENOENT")
      expect(err).not.toContain("is a link")
    })

    it("closes every handle it opened, whether the file was read or refused", async () => {
      const dir = fs.mkdtempSync(path.join(tmpdir(), "init-race-"))
      fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "p" }))
      await init(dir)
      const readable = opened.length
      expect(readable).toBeGreaterThan(0)
      expect(closed).toEqual(opened)

      const other = fs.mkdtempSync(path.join(tmpdir(), "init-race-"))
      fs.mkdirSync(path.join(other, "package.json"))
      const before = opened.length
      await init(other)
      expect(opened.length).toBeGreaterThan(before)
      expect(closed).toEqual(opened)
    })

    it("keeps a runner file created between its check and its exclusive write", async () => {
      const dir = fs.mkdtempSync(path.join(tmpdir(), "init-race-"))
      fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "p" }))
      const runner = path.join(dir, "scripts", "contract.mjs")
      swaps.set(runner, () => {
        fs.writeFileSync(runner, "mine")
      })
      const out: string[] = []
      const code = await runInit({
        capabilityLines: CONFIG_LINES,
        argv: [],
        cwd: dir,
        stdout: (text: string) => out.push(text),
        stderr: () => undefined,
        loadTiers: () => Promise.reject(new Error("not needed")),
      })
      expect(code).toBe(0)
      expect(fs.readFileSync(runner, "utf8")).toBe("mine")
      expect(out.join("")).toContain("scripts/contract.mjs (already exists)")
    })

    it("replaces package.json whole, even when it grew after it was read", async () => {
      const dir = fs.mkdtempSync(path.join(tmpdir(), "init-race-"))
      const packageJson = path.join(dir, "package.json")
      fs.writeFileSync(packageJson, JSON.stringify({ name: "p", devDependencies: { tsx: "*" } }))
      // The scripts/ check runs after package.json is read and before it is written.
      swaps.set(path.join(dir, "scripts"), () => {
        fs.writeFileSync(packageJson, JSON.stringify({ name: "p", description: "x".repeat(4096) }))
      })
      const { code } = await init(dir)
      expect(code).toBe(0)
      expect(JSON.parse(fs.readFileSync(packageJson, "utf8"))).toStrictEqual({
        name: "p",
        devDependencies: { tsx: "*" },
        scripts: { contract: "tsx scripts/contract.mjs" },
      })
    })

    it("writes nothing outside when scripts/ is swapped for a link after its check", async () => {
      const dir = fs.mkdtempSync(path.join(tmpdir(), "init-race-"))
      const outside = fs.mkdtempSync(path.join(tmpdir(), "init-race-out-"))
      fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "p" }))
      const scripts = path.join(dir, "scripts")
      fs.mkdirSync(scripts)
      swaps.set(scripts, () => {
        fs.rmdirSync(scripts)
        fs.symlinkSync(outside, scripts)
      })

      const { code, err } = await init(dir)

      expect(code).toBe(1)
      expect(err).toContain(`${path.sep}scripts is a link.`)
      expect(fs.readdirSync(outside)).toEqual([])
    })

    it("refuses to write package.json through a link swapped in after it was read", async () => {
      const dir = fs.mkdtempSync(path.join(tmpdir(), "init-race-"))
      const outside = path.join(
        fs.mkdtempSync(path.join(tmpdir(), "init-race-out-")),
        "package.json",
      )
      const before = JSON.stringify({ name: "outside" })
      fs.writeFileSync(outside, before)
      const packageJson = path.join(dir, "package.json")
      fs.writeFileSync(packageJson, JSON.stringify({ name: "p", devDependencies: { tsx: "*" } }))
      // The scripts/ check runs after package.json is read and before it is written.
      swaps.set(path.join(dir, "scripts"), linkInPlaceOf(packageJson, outside))

      const { code, err } = await init(dir)

      expect(code).toBe(1)
      expect(err).toContain(`${packageJson} is a link; init does not read or write through links.`)
      expect(fs.readFileSync(outside, "utf8")).toBe(before)
      expect(fs.lstatSync(packageJson).isSymbolicLink()).toBe(true)
    })
  },
)
