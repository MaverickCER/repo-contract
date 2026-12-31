import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  PRESET_DEPENDENCIES,
  TESTED_RANGES,
  TIER_CHECK_PRESETS,
  TOOL_CONFIG_PACKAGES,
  installCommand,
  installSpecs,
  packageManagerFor,
  runCommandFor,
} from "../../../bin/preset-catalog.mjs"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as {
  devDependencies: Record<string, string>
}

describe("TESTED_RANGES", () => {
  it.each(Object.entries(TESTED_RANGES))(
    "%s is the range this repository tests with",
    (name, range) => {
      expect(pkg.devDependencies[name]).toBe(range)
    },
  )

  it("covers every npm tool a tier runs, every generated config's imports, and tsx", () => {
    const tools = Object.values(TIER_CHECK_PRESETS).flatMap((preset) => {
      const dependency: unknown = (PRESET_DEPENDENCIES as Record<string, unknown>)[preset]
      if (typeof dependency === "string") return [dependency]
      return Array.isArray(dependency)
        ? dependency.filter((name): name is string => typeof name === "string")
        : []
    })
    const npmTools = tools.filter((name) => Object.hasOwn(pkg.devDependencies, name))
    const needed: string[] = [
      ...npmTools,
      ...(Object.values(TOOL_CONFIG_PACKAGES) as string[][]).flat(),
      "tsx",
    ]
    expect(needed.filter((name) => !Object.hasOwn(TESTED_RANGES, name))).toEqual([])
  })
})

describe("installSpecs", () => {
  it("adds the tested range, and leaves a package without one bare", () => {
    expect(installSpecs(["vitest", "repo-contract"])).toEqual([
      `vitest@${TESTED_RANGES.vitest}`,
      "repo-contract",
    ])
  })
})

describe("packageManagerFor", () => {
  it.each([
    [["package-lock.json"], "npm"],
    [["pnpm-lock.yaml"], "pnpm"],
    [["yarn.lock"], "yarn"],
    [["bun.lock"], "npm"],
    [["bun.lockb"], "npm"],
    [[], "npm"],
  ])("reads %j as %s", (files, manager) => {
    expect(packageManagerFor((file) => files.includes(file))).toBe(manager)
  })
})

describe("installCommand and runCommandFor", () => {
  it.each([
    ["npm", { command: "npm", args: ["i", "-D", "a@1", "b"] }],
    ["pnpm", { command: "pnpm", args: ["add", "-D", "a@1", "b"] }],
    ["yarn", { command: "yarn", args: ["add", "-D", "a@1", "b"] }],
  ] as const)("installs with %s", (manager, expected) => {
    expect(installCommand(manager, ["a@1", "b"])).toEqual(expected)
  })

  it.each(["npm", "pnpm", "yarn"] as const)("runs the contract with %s", (manager) => {
    expect(runCommandFor(manager)).toBe(`${manager} run contract`)
  })
})
