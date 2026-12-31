/**
 * Threat model row 5 (SECURITY.md, Result cache, tampering). The attacker can write into the cache folder and
 * knows entries live at `index/<check>/<key>.json`. They try to replay a pass: an entry whose content names
 * another key or check, a link at the entry's path to a forged entry, a link in place of a check's folder that
 * leads outside the store, and a check id or key that walks out of it. The promise: anything unreadable or
 * inconsistent is a miss, never a replay; entries are read without following links. (Anyone who can write a
 * well-formed entry for the right key can replay it; SECURITY.md says so, and that is not tested as a failure.)
 */
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { computeCacheKey, createCache } from "../../../src/affected/cache.js"
import { createFileCacheStore } from "../../../src/helpers/file-cache-store.js"
import { attackFolder } from "./helpers.js"

const root = attackFolder("cache")
const posix = process.platform !== "win32"
const key = computeCacheKey({ check: "lint", inputs: { "src/a.ts": "d1" }, tools: { eslint: "9" } })
const otherKey = computeCacheKey({
  check: "lint",
  inputs: { "src/a.ts": "d2" },
  tools: { eslint: "9" },
})

/**
 * @param overrides - Fields to change in an otherwise well-formed entry.
 * @returns The entry's JSON text.
 */
function entry(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    formatVersion: 1,
    check: "lint",
    key,
    inputs: { "src/a.ts": "d1" },
    value: { outcome: "pass", rationale: "forged" },
    durationMs: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  })
}

let counter = 0
/** @returns A fresh cache folder and a read-write cache over it. */
function store() {
  const directory = path.join(root, `store-${String(counter++)}`)
  mkdirSync(path.join(directory, "index", "lint"), { recursive: true })
  return {
    directory,
    cache: createCache({ store: createFileCacheStore(directory), mode: "read-write" }),
  }
}

/**
 * @param lookup - A lookup that may reject.
 * @returns Whether it served a hit; a refusal counts as no hit.
 */
async function replayed(lookup: Promise<{ readonly hit: boolean }>): Promise<boolean> {
  return lookup.then(
    (found) => found.hit,
    () => false,
  )
}

describe("attack: a poisoned result cache", () => {
  it("serves a well-formed entry at its own path, as the control", async () => {
    const { directory, cache } = store()
    writeFileSync(path.join(directory, "index", "lint", `${key}.json`), entry())
    expect(await replayed(cache.findEntry("lint", key))).toBe(true)
  })

  it.each([
    ["names another key", { key: otherKey }],
    ["names another check", { check: "test" }],
    ["is not an entry at all", null],
  ])("treats an entry that %s as a miss", async (_, overrides) => {
    const { directory, cache } = store()
    const text = overrides === null ? "{not json" : entry(overrides)
    writeFileSync(path.join(directory, "index", "lint", `${key}.json`), text)
    expect(await replayed(cache.findEntry("lint", key))).toBe(false)
  })

  it.runIf(posix)("never follows a link at the entry's path to a forged entry", async () => {
    const { directory, cache } = store()
    const forged = path.join(directory, "forged.json")
    writeFileSync(forged, entry())
    symlinkSync(forged, path.join(directory, "index", "lint", `${key}.json`))
    expect(await replayed(cache.findEntry("lint", key))).toBe(false)
  })

  it.runIf(posix)(
    "never reads through a check folder that is a link leading outside the store",
    async () => {
      const { directory, cache } = store()
      const outside = path.join(root, `outside-${String(counter++)}`)
      mkdirSync(outside)
      writeFileSync(path.join(outside, `${key}.json`), entry())
      const folder = path.join(directory, "index", "lint")
      rmSync(folder, { recursive: true })
      symlinkSync(outside, folder)
      expect(await replayed(cache.findEntry("lint", key))).toBe(false)
    },
  )

  it.each([
    ["../escape", key],
    ["lint", "../../escape"],
    ["lint/../..", key],
    ["lint", `${key}/../x`],
  ])("refuses check %j with key %j instead of building a path from it", async (check, value) => {
    const { cache } = store()
    await expect(cache.findEntry(check, value)).rejects.toThrow()
  })
})
