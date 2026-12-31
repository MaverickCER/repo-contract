import { describe, expect, it } from "vitest"
import {
  listSourceFiles,
  normalizeSourceRoot,
  toPosixPath,
} from "../../../src/helpers/source-files.js"
import type { SourceDirectoryEntry } from "../../../src/helpers/source-files.js"

type Tree = Record<string, readonly SourceDirectoryEntry[]>
const file = (name: string): SourceDirectoryEntry => ({ name, kind: "file" })
const dir = (name: string): SourceDirectoryEntry => ({ name, kind: "directory" })
const other = (name: string): SourceDirectoryEntry => ({ name, kind: "other" })

const reader = (tree: Tree, calls: string[] = []) => {
  return (directory: string): Promise<readonly SourceDirectoryEntry[]> => {
    calls.push(directory)
    return Promise.resolve(tree[directory] ?? [])
  }
}

describe("normalizeSourceRoot", () => {
  it.each([
    ["src", "src"],
    ["./src", "src"],
    [".//src", "src"],
    ["src/", "src"],
    ["src//", "src"],
    ["a\\b", "a/b"],
    [".", "."],
    ["./", "."],
    ["", "."],
    ["./a/./b", "a/./b"],
    [".//.///src//", "src"],
    ["././", "."],
    ["./.", "."],
    ["/", "."],
    ["/src/", "/src"],
    ["../src", "../src"],
    ["a//b", "a//b"],
    [".hidden/", ".hidden"],
  ])("reads %j as %j", (given, expected) => {
    expect(normalizeSourceRoot(given)).toBe(expected)
  })
})

describe("toPosixPath", () => {
  it("replaces every backslash and leaves a POSIX path alone", () => {
    expect(toPosixPath("a\\b\\c.ts")).toBe("a/b/c.ts")
    expect(toPosixPath("a/b.ts")).toBe("a/b.ts")
  })
})

describe("listSourceFiles", () => {
  it("lists governed files from the whole project by default, sorted and relative", async () => {
    const tree: Tree = {
      ".": [file("z.ts"), dir("src"), file("README.md")],
      src: [file("b.ts"), file("a.mjs"), file("c.css")],
    }
    expect(await listSourceFiles(reader(tree))).toEqual(["src/a.mjs", "src/b.ts", "z.ts"])
  })

  it("accepts every governed extension, in any case", async () => {
    const names = ["a.ts", "a.tsx", "a.js", "a.jsx", "a.mjs", "a.cjs", "a.mts", "a.cts", "B.TSX"]
    const files = await listSourceFiles(reader({ ".": names.map(file) }))
    expect(files).toEqual([...names].sort())
  })

  it("skips build output, tool folders and fixtures at any depth, in any case", async () => {
    const skipped = [
      "node_modules",
      "dist",
      "coverage",
      "reports",
      ".stryker-tmp",
      ".git",
      ".repo-contract",
      ".changeset",
      "fixtures",
      "Dist",
      "FIXTURES",
    ]
    const tree: Tree = {
      ".": [dir("src"), ...skipped.map(dir)],
      src: [file("keep.ts"), ...skipped.map(dir)],
      ...Object.fromEntries(
        skipped.flatMap((name) => [
          [name, [file("x.ts")]],
          [`src/${name}`, [file("y.ts")]],
        ]),
      ),
    }
    expect(await listSourceFiles(reader(tree))).toEqual(["src/keep.ts"])
  })

  it("never follows a link and ignores other entries", async () => {
    const calls: string[] = []
    const tree: Tree = {
      ".": [other("link"), other("socket.ts"), file("a.ts")],
      link: [file("x.ts")],
    }
    expect(await listSourceFiles(reader(tree, calls))).toEqual(["a.ts"])
    expect(calls).toEqual(["."])
  })

  it("walks only the roots it is given, each listed once", async () => {
    const tree: Tree = {
      ".": [dir("src"), dir("bin"), dir("test")],
      src: [file("a.ts"), dir("deep")],
      "src/deep": [file("b.ts")],
      bin: [file("c.mjs")],
      test: [file("t.ts")],
    }
    expect(await listSourceFiles(reader(tree), ["src", "./bin/", "src"])).toEqual([
      "bin/c.mjs",
      "src/a.ts",
      "src/deep/b.ts",
    ])
  })

  it("lists nothing for a root that does not exist", async () => {
    expect(await listSourceFiles(reader({}), ["missing"])).toEqual([])
  })

  it("does not skip a root that is itself named like an excluded folder", async () => {
    expect(await listSourceFiles(reader({ dist: [file("a.ts")] }), ["dist"])).toEqual(["dist/a.ts"])
  })
})
