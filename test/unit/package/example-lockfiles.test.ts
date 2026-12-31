// `npm ci` refuses a folder whose package.json has no package-lock.json. CI installs the examples once,
// with `npm ci` in examples/ (the `examples` job in .github/workflows/ci.yml), and that one lockfile
// covers every workspace examples/package.json lists. Any other package.json under examples/ is a
// fixture an example reads and never installs; each one is named below with its reason, so a new
// installable example cannot arrive without a lockfile that covers it.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const readJson = (file: string): unknown => JSON.parse(readFileSync(path.join(ROOT, file), "utf8"))

/** package.json files under examples/ that nothing installs, and why. */
const NOT_INSTALLED: Readonly<Record<string, string>> = {
  "examples/monorepo/repo/package.json":
    "the demo monorepo that examples/monorepo/run.ts reads as files; its package.json says it is not installed",
  "examples/monorepo/repo/apps/web/package.json":
    "a workspace of that demo monorepo, read as a file",
  "examples/monorepo/repo/packages/core/package.json":
    "a workspace of that demo monorepo, read as a file",
  "examples/monorepo/repo/packages/ui/package.json":
    "a workspace of that demo monorepo, read as a file",
}

const manifests = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "--", "examples/*package.json"],
  { cwd: ROOT, encoding: "utf8" },
)
  .split("\n")
  .filter((file) => file.endsWith("/package.json") && !file.includes("/node_modules/"))

const { workspaces } = readJson("examples/package.json") as { workspaces: string[] }
const locked = readJson("examples/package-lock.json") as { packages: Record<string, unknown> }

describe("example lockfiles", () => {
  it("installs every example package.json through the examples lockfile, or names it as a fixture with a reason", () => {
    const covered = new Set(["examples/package.json"])
    for (const workspace of workspaces) covered.add(`examples/${workspace}/package.json`)
    expect(manifests.filter((file) => !covered.has(file) && !(file in NOT_INSTALLED))).toEqual([])
  })

  it("records every workspace in examples/package-lock.json, so `npm ci` there accepts the lockfile", () => {
    expect(workspaces.filter((workspace) => !(workspace in locked.packages))).toEqual([])
  })

  it("names no fixture that has gone, and none that is also installed", () => {
    const installed = new Set(workspaces.map((workspace) => `examples/${workspace}/package.json`))
    expect(
      Object.keys(NOT_INSTALLED).filter((file) => !manifests.includes(file) || installed.has(file)),
    ).toEqual([])
  })
})
