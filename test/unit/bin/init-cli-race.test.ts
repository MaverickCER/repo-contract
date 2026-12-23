import * as fs from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"

// Runs a swap the moment `init` checks a given path for a link, so the path is a regular file at
// the check and a link at the use.
const swaps = new Map<string, () => void>()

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
  return { ...actual, lstatSync, default: { ...actual, lstatSync } }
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
