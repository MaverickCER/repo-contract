import type { TypeDocOptions } from "typedoc"
import { describe, expect, it } from "vitest"
import { mergeExcludeGlobs } from "../../../src/tool-config/exclude.js"
import type { PackageManifest } from "../../../src/tool-config/types.js"
import { createTypedocConfig } from "../../../src/tool-config/typedoc.js"

const manifest: PackageManifest = {
  exports: {
    ".": { import: "./dist/index.js", require: "./dist/index.cjs" },
    "./runtime": "./dist/runtime/index.js",
    "./runtime/cache": "./dist/runtime/cache.js",
    "./schema": "./schemas/report.schema.json",
    "./package.json": "./package.json",
  },
}
const checkExists = (path: string): boolean => path === "src/runtime/index.ts"

describe("R3 typedoc helper", () => {
  it("entryPoints lists every code entry's source", () => {
    const fragment = createTypedocConfig({
      manifest,
      sources: { ".": "src/core/index.ts" },
      checkExists,
    })

    expect(fragment.entryPoints).toEqual([
      "src/core/index.ts",
      "src/runtime/index.ts",
      "src/runtime/cache.ts",
    ])
  })

  it("exclude is the one exclude list", () => {
    const fragment = createTypedocConfig({ manifest, checkExists, exclude: ["src/_ipc/**"] })

    expect(fragment.exclude).toEqual(mergeExcludeGlobs(["src/_ipc/**"]))
  })

  it("spreads into TypeDoc's own options type", () => {
    const options: Partial<TypeDocOptions> = {
      ...createTypedocConfig({ manifest, checkExists }),
      out: "docs/api",
    }

    expect(options.entryPoints).toHaveLength(3)
  })
})
