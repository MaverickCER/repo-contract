// The size check measures an entry as an app's bundler ships it: the entry file plus every chunk it
// imports, directly or through another chunk, each counted once.
import { describe, expect, it } from "vitest"
import { bundleOf } from "../../../scripts/size-bundle.mjs"

function reader(files: Record<string, string>): (file: string) => string | undefined {
  return (file) => files[file]
}

describe("bundleOf", () => {
  it("adds the chunks an ESM entry imports, and the chunks those import", () => {
    const files = {
      "dist/index.js":
        'import { a } from "./chunk-AAA.js"\nimport "./chunk-BBB.js"\nexport { a }\n',
      "dist/chunk-AAA.js": 'import { c } from "./chunk-CCC.js"\nexport const a = c\n',
      "dist/chunk-BBB.js": "console.log(1)\n",
      "dist/chunk-CCC.js": "export const c = 1\n",
    }
    expect(bundleOf("dist/index.js", reader(files))).toEqual([
      "dist/index.js",
      "dist/chunk-AAA.js",
      "dist/chunk-BBB.js",
      "dist/chunk-CCC.js",
    ])
  })

  it("follows a CJS require and a path one folder up", () => {
    const files = {
      "dist/config/knip.cjs": 'var x = require("../chunk-AAA.cjs");\n',
      "dist/chunk-AAA.cjs": 'var y = require("./chunk-BBB.cjs");\n',
      "dist/chunk-BBB.cjs": "module.exports = 1\n",
    }
    expect(bundleOf("dist/config/knip.cjs", reader(files))).toEqual([
      "dist/config/knip.cjs",
      "dist/chunk-AAA.cjs",
      "dist/chunk-BBB.cjs",
    ])
  })

  it("counts a chunk two entries share once, and stops at a cycle", () => {
    const files = {
      "dist/a.js": 'import "./chunk-X.js"\nimport "./chunk-Y.js"\n',
      "dist/chunk-X.js": 'import "./chunk-Y.js"\n',
      "dist/chunk-Y.js": 'import "./chunk-X.js"\n',
    }
    expect(bundleOf("dist/a.js", reader(files))).toEqual([
      "dist/a.js",
      "dist/chunk-X.js",
      "dist/chunk-Y.js",
    ])
  })

  it("ignores a package import and a missing chunk", () => {
    const files = {
      "dist/a.js": 'import ts from "typescript"\nimport "node:fs"\nimport "./chunk-GONE.js"\n',
    }
    expect(bundleOf("dist/a.js", reader(files))).toEqual(["dist/a.js"])
  })

  it("returns nothing for a missing entry", () => {
    expect(bundleOf("dist/none.js", reader({}))).toEqual([])
  })
})
