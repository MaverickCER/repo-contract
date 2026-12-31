import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, describe, expect, it } from "vitest"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"
import { assertScratchDir } from "../../helpers/scratch-dir.js"

const REPO_ROOT = realpathSync(fileURLToPath(new URL("../../../", import.meta.url)))
const scratch = realpathSync(mkdtempSync(path.join(os.tmpdir(), "rc-scratch-dir-")))

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true })
})

describe("assertScratchDir", () => {
  it("returns the real path of a fresh folder under the temp directory", () => {
    expect(assertScratchDir(scratch)).toBe(scratch)
  })

  it.each([
    ["an empty folder name, which would resolve to the current directory", "", "the path is empty"],
    ["this repository's root", REPO_ROOT, "it is not inside the temp folder"],
    ["the temp directory itself", os.tmpdir(), "it is not inside the temp folder"],
    ["a folder that does not exist", path.join(scratch, "missing"), "no such file or directory"],
    [
      "the filesystem root, which holds this repository",
      path.parse(REPO_ROOT).root,
      "it is not inside the temp folder",
    ],
  ])("refuses %s", (_label, dir, message) => {
    expect(() => assertScratchDir(dir)).toThrow(message)
  })

  it("refuses a link under the temp directory that points at this repository", () => {
    const link = path.join(scratch, "link-to-repo")
    symlinkSync(REPO_ROOT, link, "dir")
    expect(() => assertScratchDir(link)).toThrow(
      `${JSON.stringify(link)} is not a scratch folder: it is not inside the temp folder`,
    )
  })
})

// Every test that runs `git init` must check its folder first, so an unset folder can never turn
// this repository into a fixture.
describe("tests that create a git repository", () => {
  const TEST_ROOT = path.join(REPO_ROOT, "test")
  const GIT_INIT = /git", \["init"|git\("init"|\["init", "-q"/
  function testFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory())
        return entry.name === "fixtures" || entry.name === "_ipc" ? [] : testFiles(full)
      return entry.name.endsWith(".test.ts") ? [full] : []
    })
  }
  const creators = testFiles(TEST_ROOT).filter((file) => GIT_INIT.test(readFileSync(file, "utf8")))

  it("finds the tests that run git init", () => {
    expect(creators.length).toBeGreaterThanOrEqual(10)
  })

  it("has each of them check its folder with assertScratchDir before writing", () => {
    const unguarded = expectNonEmpty(creators, "the git init tests").filter(
      (file) => !/\bassertScratchDir\(/.test(readFileSync(file, "utf8")),
    )
    expect(unguarded.map((file) => path.relative(REPO_ROOT, file))).toEqual([])
  })

  // A git command that fires a hook runs the machine's global or system hooks too, unless the scratch
  // repository sets core.hooksPath. Those hooks can refuse the commit or write elsewhere, so the test
  // would no longer test this code alone.
  const EXAMPLES_ROOT = path.join(REPO_ROOT, "examples")
  function exampleFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) return entry.name === "node_modules" ? [] : exampleFiles(full)
      return entry.name.endsWith(".ts") ? [full] : []
    })
  }
  const exampleCreators = exampleFiles(EXAMPLES_ROOT).filter((file) =>
    GIT_INIT.test(readFileSync(file, "utf8")),
  )

  it("finds the examples that run git init", () => {
    expect(exampleCreators.map((file) => path.relative(REPO_ROOT, file))).toContain(
      path.join("examples", "affected-scope", "run.ts"),
    )
  })

  it("has each one that runs a hook-firing git command set core.hooksPath", () => {
    const exposed = expectNonEmpty([...creators, ...exampleCreators], "the git init files").filter(
      (file) => getIsHookExposed(readFileSync(file, "utf8")),
    )
    expect(exposed.map((file) => path.relative(REPO_ROOT, file))).toEqual([])
  })

  it("flags a hook-firing command without core.hooksPath, and passes one with it", () => {
    expect(getIsHookExposed('git("init", "-q")\ngit("commit", "-q", "-m", "x")')).toBe(true)
    expect(getIsHookExposed('git(["checkout", "-b", "f"])')).toBe(true)
    expect(
      getIsHookExposed(
        'git("init")\ngit("config", "core.hooksPath", "")\ngit("commit", "-m", "x")',
      ),
    ).toBe(false)
    expect(getIsHookExposed('git("init")\ngit("add", "-A")')).toBe(false)
  })
})

/** Git commands that run a hook: pre-commit, commit-msg, post-checkout, post-merge, pre-rebase, pre-push. */
const HOOK_FIRING = /"(commit|checkout|switch|merge|rebase|push|am|cherry-pick|pull)"/

/**
 * Whether a source runs a hook-firing git command without setting core.hooksPath.
 * @param source - The file's text.
 * @returns true when a hook could run.
 */
function getIsHookExposed(source: string): boolean {
  return HOOK_FIRING.test(source) && !source.includes('"core.hooksPath"')
}
