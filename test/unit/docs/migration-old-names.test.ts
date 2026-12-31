import { readFileSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { describe, expect, it } from "vitest"
import buildConfig from "../../../tsup.config.js"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

// docs/migrations/0.17.0.md says 0.17 keeps no alias for a renamed export. This reads the rename
// tables from that page and every entry point the build publishes, and checks the old names are
// gone and the new ones are there.
const ROOT = path.resolve(__dirname, "../../..")
const MIGRATION = readFileSync(path.join(ROOT, "docs/migrations/0.17.0.md"), "utf8")

/** The rename tables, one per `### repo-contract/...` heading, as [old, new] export names. */
function renames(): Map<string, [string, string][]> {
  const sections = new Map<string, [string, string][]>()
  let current: [string, string][] | undefined
  for (const line of MIGRATION.split("\n")) {
    const heading = /^### (repo-contract\/.+)$/.exec(line)
    if (heading) {
      current = []
      sections.set(heading[1] ?? "", current)
      continue
    }
    if (line.startsWith("## ")) current = undefined
    if (current === undefined || !line.startsWith("| `")) continue
    const [oldCell = "", newCell = ""] = line
      .split("|")
      .slice(1, 3)
      .map((cell) => cell.trim())
    // A top-level name only: `name()`, `name`, or `name()` (`repo-contract/config/...`). Members
    // (`cache.lookup()`), options and capabilities are renamed in place and checked elsewhere.
    const NAME = /^`([A-Za-z]\w*)(?:\([^`]*\))?`(?: \(`repo-contract\/[\w/]+`\))?$/
    const before = NAME.exec(oldCell)?.[1]
    const after = /^`([A-Za-z]\w*)/.exec(newCell)?.[1]
    if (before !== undefined && after !== undefined && before !== after)
      current.push([before, after])
  }
  return sections
}

/** Every module the build publishes, by its tsup entry name. */
function entryModules(): [string, string][] {
  if (typeof buildConfig === "function" || Array.isArray(buildConfig)) {
    throw new TypeError("tsup.config.ts must export one options object")
  }
  const { entry } = buildConfig
  if (entry === undefined || Array.isArray(entry)) {
    throw new TypeError("tsup.config.ts must name its entries in an object")
  }
  return Object.entries(entry)
}

async function exportedNames(): Promise<Set<string>> {
  const names = new Set<string>()
  for (const [, file] of expectNonEmpty(entryModules(), "entries")) {
    const loaded: unknown = await import(pathToFileURL(path.join(ROOT, file)).href)
    if (typeof loaded !== "object" || loaded === null)
      throw new TypeError(`${file} loads no module`)
    for (const name of Object.keys(loaded)) names.add(name)
  }
  return names
}

describe("0.17 renames leave no alias", () => {
  const sections = renames()
  const pairs = [...sections.values()].flat()

  it("reads a rename table under each package heading", () => {
    expect([...sections.keys()]).toEqual([
      "repo-contract/presets",
      "repo-contract/tiers",
      "repo-contract/helpers",
      "repo-contract/affected",
      "repo-contract/metrics and repo-contract/config",
    ])
    expect([...sections.values()].map((rows) => rows.length)).toEqual([25, 10, 10, 4, 10])
  })

  it("exports none of the old names from any entry point", async () => {
    const exported = await exportedNames()
    const kept = expectNonEmpty(pairs, "renames")
      .map(([before]) => before)
      .filter((before) => exported.has(before))
    expect(kept).toEqual([])
  })

  it("exports every new name, so the check above reads the right modules", async () => {
    const exported = await exportedNames()
    const missing = expectNonEmpty(pairs, "renames")
      .map(([, after]) => after)
      .filter((after) => !exported.has(after))
    expect(missing).toEqual([])
  })
})
