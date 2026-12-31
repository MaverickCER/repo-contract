import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { CONFIG_LINES } from "../../helpers/generated-config-lines.js"
import { runInit } from "../../../bin/init-cli.mjs"

// The CI workflow lands in .github/workflows/: each directory on that path must be a real
// directory before init writes anything.

const scratch: string[] = []
afterEach(() => {
  for (const dir of scratch.splice(0)) {
    chmodSync(dir, 0o700)
    for (const name of readdirSync(dir)) chmodSync(path.join(dir, name), 0o700)
    rmSync(dir, { recursive: true, force: true })
  }
})

function project(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "init-parents-"))
  scratch.push(dir)
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "p" }))
  return dir
}

async function init(dir: string): Promise<{ code: number; err: string }> {
  const err: string[] = []
  const code = await runInit({
    capabilityLines: CONFIG_LINES,
    argv: ["--ci", "github"],
    cwd: dir,
    stdout: () => undefined,
    stderr: (text: string) => err.push(text),
    loadTiers: () => Promise.reject(new Error("not needed")),
  })
  return { code, err: err.join("") }
}

describe("repo-contract init --ci github and the workflow's parent directories", () => {
  it("refuses a file where .github belongs, in its own words, and writes nothing", async () => {
    const dir = project()
    writeFileSync(path.join(dir, ".github"), "")
    const { code, err } = await init(dir)
    expect(code).toBe(1)
    expect(err).toContain(`${path.join(dir, ".github")} already exists and is not a directory.`)
    expect(err).not.toContain("ENOTDIR")
    expect(readdirSync(dir).sort()).toEqual([".github", "package.json"])
  })

  it("refuses a file where .github/workflows belongs, the last directory on the path", async () => {
    const dir = project()
    mkdirSync(path.join(dir, ".github"))
    writeFileSync(path.join(dir, ".github", "workflows"), "")
    const { code, err } = await init(dir)
    expect(code).toBe(1)
    expect(err).toContain(
      `${path.join(dir, ".github", "workflows")} already exists and is not a directory.`,
    )
    expect(readdirSync(dir).sort()).toEqual([".github", "package.json"])
  })

  it.skipIf(process.platform === "win32")(
    "refuses a link where .github belongs, and writes nothing through it",
    async () => {
      const dir = project()
      const outside = mkdtempSync(path.join(tmpdir(), "init-parents-out-"))
      scratch.push(outside)
      symlinkSync(outside, path.join(dir, ".github"))
      const { code, err } = await init(dir)
      expect(code).toBe(1)
      expect(err).toContain(`${path.join(dir, ".github")} is a link`)
      expect(readdirSync(outside)).toEqual([])
      // Refused before any write, not by the workflow's own write after the config is down.
      expect(readdirSync(dir).sort()).toEqual([".github", "package.json"])
    },
  )

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "passes on an error reading the workflow's path that is not a missing directory",
    async () => {
      const dir = project()
      mkdirSync(path.join(dir, ".github"))
      chmodSync(path.join(dir, ".github"), 0o000)
      const { code, err } = await init(dir)
      expect(code).toBe(1)
      expect(err).toContain("EACCES")
      // The parent check reads the directories on the path first, so the error names the one it cannot read.
      expect(err).toContain(path.join(dir, ".github", "workflows"))
    },
  )
})
