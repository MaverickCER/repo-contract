import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { assertScratchDir } from "../../helpers/scratch-dir.js"

// TODO.md and BACKLOG.md are a maintainer's local notes, in any folder and any letter case. package.json `files`
// publishes whole folders and Markdown globs, so it excludes every such note by a case-blind glob at any depth.
// This packs a probe package with this package's own `files`, using npm itself, with notes planted at the root and
// inside published folders beside files that must still ship. No folder holds two names that differ only in case,
// so the probe behaves the same on case-insensitive file systems.
const manifest = JSON.parse(
  readFileSync(new URL("../../../package.json", import.meta.url), "utf8"),
) as { files: string[] }
const NOTE = /(^|\/)(todo|backlog)\.md$/i
const NOTES = [
  "BACKLOG.md",
  "TODO.md",
  "dist/sub/todo.md",
  "docs/recipes/Todo.md",
  "examples/demo/TODO.MD",
  "skills/x/BACKLOG.md",
  "specs/todo.md",
  "src/Backlog.md",
]
const SHIPPED = [
  "README.md",
  "dist/index.js",
  "docs/recipes/a.md",
  "examples/demo/README.md",
  "specs/a.md",
  "src/a.ts",
]

const probe = assertScratchDir(mkdtempSync(path.join(tmpdir(), "rc-private-notes-")))
afterAll(() => {
  rmSync(probe, { recursive: true, force: true })
})

/** Reads a case-blind glob such as `[Tt][Oo][Dd][Oo].[Mm][Dd]` as its letters, so a note exclusion is found by name. */
function readCaseBlindGlob(glob: string): string {
  return glob.replace(/\[([A-Za-z])([A-Za-z])\]/g, "$1")
}

/** The probe has no scripts, so packing runs nothing; npm only lists what it would publish. */
function packed(files: readonly string[]): string[] {
  writeFileSync(
    path.join(probe, "package.json"),
    JSON.stringify({ name: "private-notes-probe", version: "0.0.0", files }),
  )
  for (const name of [...NOTES, ...SHIPPED]) {
    mkdirSync(path.dirname(path.join(probe, name)), { recursive: true })
    writeFileSync(path.join(probe, name), "x\n")
  }
  const result = spawnSync("npm", ["pack", "--dry-run", "--json"], {
    cwd: probe,
    encoding: "utf8",
    env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^npm_/i.test(name))),
    shell: process.platform === "win32",
  })
  expect(result.status, result.stderr).toBe(0)
  const [entry] = JSON.parse(result.stdout.slice(result.stdout.indexOf("["))) as {
    files: { path: string }[]
  }[]
  return (entry?.files ?? []).map((file) => file.path)
}

describe("the published files", () => {
  it("never include a TODO.md or BACKLOG.md at any depth or in any case, while other files still ship", () => {
    const paths = packed(manifest.files)
    expect(paths.filter((file) => NOTE.test(file))).toEqual([])
    for (const file of SHIPPED) expect(paths).toContain(file)
  })

  it("would include every planted note without the exclusions, so the check can fail", () => {
    const paths = packed(
      manifest.files.filter(
        (entry) => !(entry.startsWith("!") && /todo|backlog/i.test(readCaseBlindGlob(entry))),
      ),
    )
    expect(paths.filter((file) => NOTE.test(file)).sort()).toEqual([...NOTES].sort())
  })
})
