import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import type * as FsPromises from "node:fs/promises"
import path from "node:path"
import { afterAll, describe, expect, it, vi } from "vitest"

// The folder to swap once its real path has been checked, and where the link then leads.
const swap: { folder?: string; away?: string } = {}

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>()
  return {
    ...actual,
    realpath: async (...args: Parameters<typeof actual.realpath>) => {
      const real = await actual.realpath(...args)
      if (swap.folder !== undefined && swap.away !== undefined && args[0] === swap.folder) {
        // The containment check has seen the real folder; now it becomes a link that leaves the store.
        renameSync(swap.folder, `${swap.folder}-moved`)
        symlinkSync(swap.away, swap.folder)
        swap.folder = undefined
      }
      return real
    },
  }
})

const { createFileCacheStore } = await import("../../../src/helpers/file-cache-store.js")

const base = mkdtempSync(path.join(tmpdir(), "rc-cache-swap-"))
afterAll(() => {
  rmSync(base, { recursive: true, force: true })
})

describe("createFileCacheStore().read() and a folder swapped after the check", () => {
  it("never reads the outside file when the folder becomes a link after its real path is checked", async () => {
    const store = mkdtempSync(path.join(base, "store-"))
    const away = mkdtempSync(path.join(base, "away-"))
    writeFileSync(path.join(away, "entry.json"), "outside")
    mkdirSync(path.join(store, "sub"))
    writeFileSync(path.join(store, "sub", "entry.json"), "inside")
    swap.folder = path.join(store, "sub")
    swap.away = away

    const read = createFileCacheStore(store).read("sub/entry.json")

    await expect(read).rejects.toMatchObject({ code: "ELOOP" })
    expect(swap.folder).toBeUndefined()
  })

  it("still reads an entry when nothing is swapped", async () => {
    const store = mkdtempSync(path.join(base, "store-"))
    const cache = createFileCacheStore(store)
    await cache.write("sub/entry.json", "inside")

    await expect(cache.read("sub/entry.json")).resolves.toBe("inside")
  })
})
