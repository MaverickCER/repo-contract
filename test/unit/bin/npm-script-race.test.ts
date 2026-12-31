import * as fs from "node:fs"
import type * as FsPromises from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { plantFifo } from "../../helpers/plant-fifo.js"
import { assertScratchDir } from "../../helpers/scratch-dir.js"

// Runs a swap the moment the command looks at a given path, so the path is a regular file at the look and a link at
// the read.
const swaps = new Map<string, () => void>()
function swapAfterLook(target: fs.PathLike): void {
  const swap = swaps.get(String(target))
  swaps.delete(String(target))
  swap?.()
}
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>()
  const lstat = async (target: fs.PathLike, ...rest: unknown[]) => {
    try {
      return await (actual.lstat as (...args: unknown[]) => Promise<fs.Stats>)(target, ...rest)
    } finally {
      swapAfterLook(target)
    }
  }
  return { ...actual, lstat, default: { ...actual, lstat } }
})
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof fs>()
  const lstatSync = ((target: fs.PathLike, options?: fs.StatOptions) => {
    try {
      return actual.lstatSync(target, options)
    } finally {
      swapAfterLook(target)
    }
  }) as typeof actual.lstatSync
  return { ...actual, lstatSync, default: { ...actual, lstatSync } }
})

const { runNpmScript } = await import("../../../bin/npm-script-cli.mjs")

const made: string[] = []
function scratch(): string {
  const dir = assertScratchDir(fs.mkdtempSync(path.join(tmpdir(), "rc-npm-script-race-")))
  made.push(dir)
  return dir
}
afterEach(() => {
  swaps.clear()
  for (const dir of made.splice(0))
    fs.rmSync(assertScratchDir(dir), { recursive: true, force: true })
})

describe.skipIf(process.platform === "win32")(
  "repo-contract npm-script when a link replaces a watched file",
  () => {
    it("never hashes the outside file when a watched file is swapped for a link after a look at it", async () => {
      const dir = scratch()
      const outside = scratch()
      fs.writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify({ name: "x", scripts: { build: "tsc" } }),
      )
      fs.mkdirSync(path.join(dir, "docs"))
      const file = path.join(dir, "docs", "a.md")
      fs.writeFileSync(file, "inside")
      fs.writeFileSync(path.join(outside, "a.md"), "OUTSIDE")
      // A look at the file, before its read, is the only moment the swap can land.
      swaps.set(file, () => {
        fs.rmSync(file)
        fs.symlinkSync(path.join(outside, "a.md"), file)
      })
      let stdout = ""
      const status = await runNpmScript({
        argv: ["build", "--json", "--must-not-change", "docs"],
        cwd: dir,
        version: "9.9.9",
        stdout: (text: string) => (stdout += text),
        stderr: () => undefined,
        exec: () => Promise.resolve({ exitCode: 0, timedOut: false, stdout: "", stderr: "" }),
      })
      // The script changed nothing: a hash read through the swapped link would have seen the outside file once and the
      // link the next time, and reported a change.
      expect((JSON.parse(stdout) as { changed: string[] }).changed).toEqual([])
      expect(status).toBe(0)
    })

    const link = (target: string) => (at: string) => {
      fs.symlinkSync(target, at)
    }
    const file = (text: string) => (at: string) => {
      fs.writeFileSync(at, text)
    }
    it.each([
      ["leaves a link alone", link("a.md"), undefined, []],
      ["points a link elsewhere", link("a.md"), link("b.md"), ["docs/entry"]],
      [
        "puts a link where a file held its target's name",
        file("a.md"),
        link("a.md"),
        ["docs/entry"],
      ],
      ["leaves a named pipe alone", plantFifo, undefined, []],
      ["puts a named pipe where an empty file was", file(""), plantFifo, ["docs/entry"]],
    ])("tells what changed when the script %s", async (_what, before, after, changed) => {
      const dir = scratch()
      const at = path.join(dir, "docs", "entry")
      fs.writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify({ name: "x", scripts: { build: "tsc" } }),
      )
      fs.mkdirSync(path.join(dir, "docs"))
      before(at)
      let stdout = ""
      const status = await runNpmScript({
        argv: ["build", "--json", "--must-not-change", "docs"],
        cwd: dir,
        version: "9.9.9",
        stdout: (text: string) => (stdout += text),
        stderr: () => undefined,
        exec: () => {
          if (after !== undefined) {
            fs.rmSync(at)
            after(at)
          }
          return Promise.resolve({ exitCode: 0, timedOut: false, stdout: "", stderr: "" })
        },
      })
      expect((JSON.parse(stdout) as { changed: string[] }).changed).toEqual(changed)
      expect(status).toBe(changed.length === 0 ? 0 : 1)
    })
  },
)
