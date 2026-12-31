import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, describe, expect, it } from "vitest"
import { listUnrunWorkspaces } from "../../../scripts/examples-coverage.mjs"
import { assertScratchDir } from "../../helpers/scratch-dir.js"

const root = assertScratchDir(mkdtempSync(path.join(tmpdir(), "rc-examples-coverage-")))
afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

/** Writes an examples folder whose workspaces have the given dependencies. */
function examples(name: string, workspaces: Record<string, Record<string, string>>): string {
  const folder = path.join(root, name)
  mkdirSync(folder, { recursive: true })
  writeFileSync(
    path.join(folder, "package.json"),
    JSON.stringify({ workspaces: Object.keys(workspaces) }),
  )
  for (const [workspace, dependencies] of Object.entries(workspaces)) {
    mkdirSync(path.join(folder, workspace), { recursive: true })
    writeFileSync(
      path.join(folder, workspace, "package.json"),
      JSON.stringify({ name: workspace, dependencies }),
    )
  }
  return folder
}

describe("listUnrunWorkspaces", () => {
  it("lists a workspace that no command runs and nothing run depends on", () => {
    const folder = examples("planted", { app: {}, orphan: { "repo-contract": "file:../.." } })
    expect(listUnrunWorkspaces(folder, ["app"])).toEqual(["orphan"])
  })

  it("counts a workspace reached through file: links, directly or through another workspace", () => {
    const folder = examples("linked", {
      app: { standard: "file:../standard" },
      standard: { base: "file:../base", "repo-contract": "file:../.." },
      base: {},
    })
    expect(listUnrunWorkspaces(folder, ["app"])).toEqual([])
  })

  it("leaves every workspace of the real examples reached by run-examples' commands", () => {
    const real = fileURLToPath(new URL("../../../examples", import.meta.url))
    const run = [
      "boilerplate",
      "demo",
      "release-gate",
      "day-one-walkthrough",
      "exceptions-walkthrough",
      "affected-scope",
      "monorepo",
    ]
    expect(listUnrunWorkspaces(real, run)).toEqual([])
    expect(
      listUnrunWorkspaces(
        real,
        run.filter((workspace) => workspace !== "boilerplate"),
      ),
    ).toEqual(["internal-boilerplate-contract", "boilerplate"])
  })
})
