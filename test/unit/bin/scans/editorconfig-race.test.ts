import * as fs from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it, vi } from "vitest"
import { assertScratchDir } from "../../../helpers/scratch-dir.js"

// Runs a swap the moment the scan looks at a given path, so the path is a regular file at the look and a link at
// the read.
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

const { scanEditorconfig } = await import("../../../../bin/scans/editorconfig.mjs")

const EDITORCONFIG = fileURLToPath(
  new URL("../../../../node_modules/editorconfig", import.meta.url),
)
const OPTIONS = JSON.stringify({
  paths: [],
  exclude: [],
  defaultExcludes: [],
  ignoreDefaults: false,
})

const made: string[] = []
function scratch(): string {
  const dir = assertScratchDir(fs.mkdtempSync(path.join(tmpdir(), "rc-editorconfig-race-")))
  made.push(dir)
  return dir
}
afterEach(() => {
  swaps.clear()
  for (const dir of made.splice(0))
    fs.rmSync(assertScratchDir(dir), { recursive: true, force: true })
})

/**
 * @param cwd - the project the scan runs in.
 * @param files - what `git ls-files` lists.
 * @returns the scan's findings.
 */
function scan(cwd: string, files: readonly string[]): string[] {
  const out: string[] = []
  scanEditorconfig({
    args: [OPTIONS],
    cp: { execFileSync: () => files.map((file) => `${file}\0`).join("") },
    cwd,
    stdout: (text: string) => out.push(text),
  })
  return (JSON.parse(out.join("")) as { findings: string[] }).findings
}

describe.skipIf(process.platform === "win32")(
  "repo-contract editorconfig when a link replaces a listed file",
  () => {
    it("never reads the outside file when a listed file is swapped for a link after a look at it", () => {
      const dir = scratch()
      const outside = scratch()
      fs.mkdirSync(path.join(dir, "node_modules"))
      fs.symlinkSync(EDITORCONFIG, path.join(dir, "node_modules", "editorconfig"))
      fs.writeFileSync(path.join(dir, "package.json"), "{}\n")
      fs.writeFileSync(
        path.join(dir, ".editorconfig"),
        "root = true\n[*]\ninsert_final_newline = true\n",
      )
      const file = path.join(dir, "a.txt")
      fs.writeFileSync(file, "inside\n")
      // The outside file breaks the rule, so a scan that read it would report it.
      fs.writeFileSync(path.join(outside, "a.txt"), "OUTSIDE")
      swaps.set(file, () => {
        fs.rmSync(file)
        fs.symlinkSync(path.join(outside, "a.txt"), file)
      })

      expect(scan(dir, [file])).toEqual([])
    })

    it("skips a listed file that is a link without reading what it points to", () => {
      const dir = scratch()
      const outside = scratch()
      fs.mkdirSync(path.join(dir, "node_modules"))
      fs.symlinkSync(EDITORCONFIG, path.join(dir, "node_modules", "editorconfig"))
      fs.writeFileSync(path.join(dir, "package.json"), "{}\n")
      fs.writeFileSync(
        path.join(dir, ".editorconfig"),
        "root = true\n[*]\ninsert_final_newline = true\n",
      )
      fs.writeFileSync(path.join(outside, "a.txt"), "OUTSIDE")
      const file = path.join(dir, "a.txt")
      fs.symlinkSync(path.join(outside, "a.txt"), file)

      expect(scan(dir, [file])).toEqual([])
    })
  },
)
