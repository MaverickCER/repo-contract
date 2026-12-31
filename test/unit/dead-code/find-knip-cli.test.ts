import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { findKnipCli } from "../../../scripts/dead-code/check.js"

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..")

let base = ""
beforeEach(() => {
  base = realpathSync(mkdtempSync(path.join(tmpdir(), "rc-find-knip-")))
})
afterEach(() => {
  rmSync(base, { recursive: true, force: true })
})

/**
 * Plants `<dir>/node_modules/knip/package.json` with the given manifest text.
 * @param dir - The folder to plant under.
 * @param manifest - The package.json text.
 * @returns The knip package folder.
 */
function plantKnip(
  dir: string,
  manifest = JSON.stringify({ bin: { knip: "bin/knip.js" } }),
): string {
  const packageDir = path.join(dir, "node_modules", "knip")
  mkdirSync(packageDir, { recursive: true })
  writeFileSync(path.join(packageDir, "package.json"), manifest)
  return packageDir
}

/**
 * Makes a repository folder with its own package.json, and a nested folder inside it.
 * @returns The repository root and the nested folder.
 */
function makeRepository(): { readonly root: string; readonly nested: string } {
  const root = path.join(base, "repo")
  const nested = path.join(root, "packages", "a")
  mkdirSync(nested, { recursive: true })
  writeFileSync(path.join(root, "package.json"), "{}")
  return { root, nested }
}

describe("findKnipCli: the walk stops at the repository root", () => {
  it("never uses a knip planted above the root, and names where it looked", () => {
    const stray = plantKnip(base)
    const { root, nested } = makeRepository()
    const found = findKnipCli(nested, root)
    expect(found).toEqual({
      error: `The \`knip\` CLI is not installed: no node_modules/knip from ${nested} up to the repository root ${root} (it is a required devDependency of this repository).`,
    })
    expect(JSON.stringify(found)).not.toContain(stray)
  })

  it("uses the root's own knip, not one above it", () => {
    plantKnip(base)
    const { root, nested } = makeRepository()
    const own = plantKnip(root)
    expect(findKnipCli(nested, root)).toEqual({ cli: path.join(own, "bin", "knip.js") })
    expect(findKnipCli(root, root)).toEqual({ cli: path.join(own, "bin", "knip.js") })
  })

  it("uses the nearest knip between the start and the root", () => {
    const { root, nested } = makeRepository()
    plantKnip(root)
    const nearer = plantKnip(path.join(root, "packages"))
    expect(findKnipCli(nested, root)).toEqual({ cli: path.join(nearer, "bin", "knip.js") })
  })

  it.each([
    ["a sibling folder", (root: string) => path.join(path.dirname(root), "other")],
    ["a sibling whose name starts with the root's", (root: string) => `${root}-other`],
    ["the folder above the root", (root: string) => path.dirname(root)],
  ])("refuses a start in %s, even with a knip there", (_label, outside) => {
    const { root } = makeRepository()
    const start = outside(root)
    mkdirSync(start, { recursive: true })
    plantKnip(start)
    expect(findKnipCli(start, root)).toEqual({
      error: `The dead-code check runs only inside this repository (${root}); ${start} is outside it, so no knip there is used.`,
    })
  })

  it("treats a folder named like '..x' inside the root as inside", () => {
    const { root } = makeRepository()
    const odd = path.join(root, "..x")
    mkdirSync(odd)
    const own = plantKnip(root)
    expect(findKnipCli(odd, root)).toEqual({ cli: path.join(own, "bin", "knip.js") })
  })
})

describe("findKnipCli: a manifest that is there but cannot be used is not a missing one", () => {
  it("names the file and its code when package.json cannot be read", () => {
    const { root, nested } = makeRepository()
    const packageDir = path.join(root, "node_modules", "knip")
    mkdirSync(path.join(packageDir, "package.json"), { recursive: true })
    expect(findKnipCli(nested, root)).toEqual({
      error: `Could not read ${path.join(packageDir, "package.json")} (EISDIR), so the knip installed there cannot be used.`,
    })
  })

  it("names the file when package.json is not valid JSON, and stops there", () => {
    const { root, nested } = makeRepository()
    plantKnip(root)
    const broken = plantKnip(path.join(root, "packages"), "{ not json")
    expect(findKnipCli(nested, root)).toEqual({
      error: `Could not read ${path.join(broken, "package.json")} (not valid JSON), so the knip installed there cannot be used.`,
    })
  })

  it("accepts a bin given as a string", () => {
    const { root, nested } = makeRepository()
    const own = plantKnip(root, JSON.stringify({ bin: "cli.js" }))
    expect(findKnipCli(nested, root)).toEqual({ cli: path.join(own, "cli.js") })
  })

  it("skips a knip folder whose manifest names no bin", () => {
    const { root, nested } = makeRepository()
    const own = plantKnip(root)
    plantKnip(path.join(root, "packages"), JSON.stringify({ name: "knip" }))
    expect(findKnipCli(nested, root)).toEqual({ cli: path.join(own, "bin", "knip.js") })
  })
})

describe("findKnipCli: the default root", () => {
  it("is this repository, so a run here finds its own knip", () => {
    const found = findKnipCli(REPO_ROOT)
    expect(found).toHaveProperty("cli")
    expect(
      "cli" in found && found.cli.startsWith(path.join(REPO_ROOT, "node_modules", "knip")),
    ).toBe(true)
  })

  it("refuses a start outside this repository", () => {
    expect(findKnipCli(base)).toHaveProperty(
      "error",
      `The dead-code check runs only inside this repository (${REPO_ROOT}); ${base} is outside it, so no knip there is used.`,
    )
  })
})
