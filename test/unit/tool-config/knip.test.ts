import type { KnipConfiguration } from "knip"
import { describe, expect, it } from "vitest"
import { mergeExcludeGlobs, createExclusionGlobs } from "../../../src/tool-config/exclude.js"
import { createKnipConfig } from "../../../src/tool-config/knip.js"
import type { PackageManifest } from "../../../src/tool-config/types.js"

const manifest: PackageManifest = {
  exports: {
    ".": "./dist/index.js",
    "./node": "./dist/node.js",
    "./schema": "./schemas/report.schema.json",
  },
}
const checkExists = (path: string): boolean => path === "src/node/index.ts"

describe("R3 knip helper", () => {
  it("entry lists every code entry's source plus extraEntries", () => {
    const fragment = createKnipConfig({
      manifest,
      sources: { ".": "src/runtime/index.ts" },
      checkExists,
      extraEntries: ["src/cli/index.ts", "scripts/*.mjs", "src/node/index.ts"],
    })

    expect(fragment.entry).toEqual([
      "src/runtime/index.ts",
      "src/node/index.ts",
      "src/cli/index.ts",
      "scripts/*.mjs",
    ])
  })

  it("project is the source glob followed by the negated exclude list", () => {
    const fragment = createKnipConfig({ manifest, checkExists, exclude: ["src/_ipc/**"] })

    expect(fragment.project).toEqual([
      "src/**/*.{ts,tsx}",
      ...createExclusionGlobs(mergeExcludeGlobs(["src/_ipc/**"])),
    ])
  })

  it("project follows srcDir", () => {
    expect(createKnipConfig({ manifest, checkExists, srcDir: "lib" }).project[0]).toBe(
      "lib/**/*.{ts,tsx}",
    )
  })

  it("spreads into knip's own configuration type", () => {
    const config: KnipConfiguration = {
      ...createKnipConfig({ manifest, checkExists }),
      ignore: ["dist/**"],
    }

    expect(config.entry).toEqual(["src/index.ts", "src/node/index.ts"])
  })
})
