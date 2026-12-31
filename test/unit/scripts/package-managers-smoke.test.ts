import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { parse as parseYaml } from "yaml"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const read = (file: string): string => readFileSync(path.join(root, file), "utf8")

interface Workflow {
  readonly on: Readonly<Record<string, unknown>>
  readonly jobs: Readonly<Record<string, { readonly steps: readonly { readonly run?: string }[] }>>
}

const getRunCommands = (workflow: Workflow, job: string): readonly string[] =>
  (workflow.jobs[job]?.steps ?? []).flatMap((step) => (step.run === undefined ? [] : [step.run]))

/** The versions the smoke script pins, read from its source so the test cannot run the installs. */
const getPinnedVersions = (): Readonly<Record<string, string>> => {
  const match = /const PINNED = Object\.freeze\(\{([^}]*)\}\)/u.exec(
    read("scripts/package-managers-smoke.mjs"),
  )
  const body = match?.[1] ?? ""
  return Object.fromEntries(
    [...body.matchAll(/(\w+): "([^"]*)"/gu)].map(([, key = "", value = ""]) => [key, value]),
  )
}

describe("the package-manager smoke test", () => {
  it("pins an exact version of every manager it installs through corepack", () => {
    const pinned = getPinnedVersions()

    expect(new Set(Object.keys(pinned))).toEqual(new Set(["pnpm", "yarn1", "yarnBerry"]))
    expect(
      Object.entries(pinned).filter(([, version]) => !/^\d+\.\d+\.\d+$/u.test(version)),
    ).toEqual([])
  })

  it("installs each manager through the chosen versions, never a fixed tag", () => {
    const source = read("scripts/package-managers-smoke.mjs")

    expect(source).not.toMatch(/"(?:pnpm|yarn)@(?:latest|stable|1)"/u)
    expect(source).toContain("`pnpm@${versions.pnpm}`")
    expect(source).toContain("`yarn@${versions.yarn1}`")
    expect(source).toContain("`yarn@${versions.yarnBerry}`")
  })

  it("runs the pinned versions in the CI gate", () => {
    const ci = parseYaml(read(".github/workflows/ci.yml")) as Workflow

    expect(getRunCommands(ci, "package-managers")).toContain("npm run package-managers")
    expect(getRunCommands(ci, "package-managers").join("\n")).not.toContain("--latest")
  })

  it("runs the newest releases only on a schedule, outside the CI workflow", () => {
    const latest = parseYaml(read(".github/workflows/package-managers-latest.yml")) as Workflow

    expect(new Set(Object.keys(latest.on))).toEqual(new Set(["schedule", "workflow_dispatch"]))
    expect(getRunCommands(latest, "latest")).toContain("npm run package-managers -- --latest")
  })
})
