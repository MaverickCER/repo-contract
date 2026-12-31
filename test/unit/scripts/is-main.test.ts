import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { getIsMain } from "../../../scripts/is-main.mjs"

describe("getIsMain", () => {
  let root: string
  let script: string
  let linked: string

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), "is-main-"))
    mkdirSync(path.join(root, "real"))
    script = path.join(root, "real", "script.mjs")
    writeFileSync(script, "")
    linked = path.join(root, "link")
    symlinkSync(path.join(root, "real"), linked, "junction")
  })

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it("is true for the script named by its own path", () => {
    expect(getIsMain(pathToFileURL(script).href, script)).toBe(true)
  })

  it("is true when the script was started through a symlinked folder", () => {
    // Node reports import.meta.url with links resolved, and argv[1] as typed.
    expect(getIsMain(pathToFileURL(script).href, path.join(linked, "script.mjs"))).toBe(true)
  })

  it("is false for another file, a missing file, no entry and an empty entry", () => {
    const other = path.join(root, "real", "other.mjs")
    writeFileSync(other, "")
    const url = pathToFileURL(script).href
    expect([
      getIsMain(url, other),
      getIsMain(url, path.join(root, "missing.mjs")),
      getIsMain(url, undefined),
      getIsMain(url, ""),
    ]).toEqual([false, false, false, false])
  })

  it("is false for a module URL that is not a file", () => {
    expect(getIsMain("data:text/javascript,0", script)).toBe(false)
  })

  it("reads process.argv[1] when no entry is given", () => {
    expect(getIsMain(pathToFileURL(script).href)).toBe(false)
  })
})
