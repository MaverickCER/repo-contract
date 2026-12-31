import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import * as presets from "../../../src/presets/index.js"
import { renderOsps, STATUSES } from "../../../scripts/osps-render.mjs"
import type { OspsMap } from "../../../scripts/osps-render.mjs"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const map = JSON.parse(readFileSync(path.join(root, "specs", "osps.json"), "utf8")) as OspsMap

describe("the OSPS Baseline Level 1 map", () => {
  it("has exactly one row per Level 1 requirement the source lists, in its order", () => {
    expect(map.rows.map((row) => row.id)).toEqual(map.ids)
    expect(new Set(map.ids).size).toBe(map.ids.length)
    expect(map.ids.length).toBeGreaterThan(0)
  })

  it("gives every row a known status", () => {
    const unknown = map.rows.filter((row) => !Object.keys(STATUSES).includes(row.status))
    expect(unknown).toEqual([])
  })

  it("names a preset for each checked or partial row, and none for a duty or a retired one", () => {
    const wrong = map.rows.filter((row) =>
      row.status === "checked" || row.status === "partial"
        ? row.presets.length === 0
        : row.presets.length > 0,
    )
    expect(wrong).toEqual([])
  })

  it("names only presets that repo-contract/presets exports", () => {
    const names = Object.keys(presets)
    const missing = map.rows.flatMap((row) => row.presets.filter((name) => !names.includes(name)))
    expect(missing).toEqual([])
  })

  it("is rendered: specs/osps.md matches the map", () => {
    expect(readFileSync(path.join(root, "specs", "osps.md"), "utf8")).toBe(renderOsps(map))
  })
})
