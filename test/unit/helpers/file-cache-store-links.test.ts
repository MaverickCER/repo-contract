import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { createFileCacheStore } from "../../../src/helpers/file-cache-store.js"

const base = mkdtempSync(path.join(tmpdir(), "rc-remove-link-"))
afterAll(() => {
  rmSync(base, { recursive: true, force: true })
})

describe("createFileCacheStore().remove() and a linked parent", () => {
  it("does not delete a file reached through a parent link that leaves the store", async () => {
    const store = mkdtempSync(path.join(base, "store-"))
    const away = mkdtempSync(path.join(base, "away-"))
    writeFileSync(path.join(away, "victim.txt"), "precious")
    symlinkSync(away, path.join(store, "sub"))

    await expect(createFileCacheStore(store).remove("sub/victim.txt")).rejects.toThrow(
      /outside the store/,
    )
    expect(existsSync(path.join(away, "victim.txt"))).toBe(true)
  })
})

describe("createFileCacheStore() reading and writing through a linked parent", () => {
  it("neither reads nor writes a file outside the store", async () => {
    const store = mkdtempSync(path.join(base, "store-"))
    const away = mkdtempSync(path.join(base, "away-"))
    writeFileSync(path.join(away, "secret.txt"), "outside")
    symlinkSync(away, path.join(store, "sub"))
    const cache = createFileCacheStore(store)

    await expect(cache.read("sub/secret.txt")).rejects.toThrow(/outside the store/)
    await expect(cache.write("sub/new.txt", "x")).rejects.toThrow(/outside the store/)
    await expect(cache.write("sub/deeper/new.txt", "x")).rejects.toThrow(/outside the store/)
    expect(existsSync(path.join(away, "new.txt"))).toBe(false)
    expect(existsSync(path.join(away, "deeper"))).toBe(false)
  })
})

describe("createFileCacheStore().list() and a linked folder", () => {
  it("does not list files in a folder a link leads to outside the store", async () => {
    const store = mkdtempSync(path.join(base, "store-"))
    const away = mkdtempSync(path.join(base, "away-"))
    writeFileSync(path.join(away, "secret.txt"), "outside")
    symlinkSync(away, path.join(store, "sub"))

    await expect(createFileCacheStore(store).list("sub/")).rejects.toThrow(/outside the store/)
  })

  it("still lists a folder inside the store and skips a link found while walking", async () => {
    const store = mkdtempSync(path.join(base, "store-"))
    const away = mkdtempSync(path.join(base, "away-"))
    writeFileSync(path.join(away, "secret.txt"), "outside")
    const cache = createFileCacheStore(store)
    await cache.write("sub/kept.txt", "x")
    symlinkSync(away, path.join(store, "sub", "link"))

    await expect(cache.list("sub/")).resolves.toEqual(["sub/kept.txt"])
  })
})

describe("createFileCacheStore() given a path that is not normalized", () => {
  it("creates no folder through a link when the store path has redundant segments", async () => {
    const store = mkdtempSync(path.join(base, "store-"))
    const away = mkdtempSync(path.join(base, "away-"))
    symlinkSync(away, path.join(store, "sub"))
    const relative = path.relative(process.cwd(), store)
    const roundabout = `${relative}${path.sep}..${path.sep}${path.basename(store)}${path.sep}`

    await expect(createFileCacheStore(roundabout).write("sub/deeper/new.txt", "x")).rejects.toThrow(
      /outside the store/,
    )
    expect(existsSync(path.join(away, "deeper"))).toBe(false)
  })
})

describe("createFileCacheStore() and a link below a real folder", () => {
  it("checks the deepest folder that exists first, so a link under a real folder is refused before mkdir", async () => {
    const store = mkdtempSync(path.join(base, "store-"))
    const away = mkdtempSync(path.join(base, "away-"))
    mkdirSync(path.join(store, "real"))
    symlinkSync(away, path.join(store, "real", "link"))

    await expect(createFileCacheStore(store).write("real/link/c/d/new.txt", "x")).rejects.toThrow(
      /outside the store/,
    )
    expect(existsSync(path.join(away, "c"))).toBe(false)
  })

  it("names the folder that leads outside the store", async () => {
    const store = mkdtempSync(path.join(base, "store-"))
    const away = mkdtempSync(path.join(base, "away-"))
    symlinkSync(away, path.join(store, "sub"))

    await expect(createFileCacheStore(store).list("sub/")).rejects.toThrow(
      `The cache path ${JSON.stringify(path.join(store, "sub"))} resolves outside the store.`,
    )
  })
})

describe.skipIf(process.platform === "win32")("createFileCacheStore() and a link loop", () => {
  it("lets a link loop error through rather than calling the entry absent", async () => {
    const store = mkdtempSync(path.join(base, "store-"))
    symlinkSync(path.join(store, "loop"), path.join(store, "loop"))
    const cache = createFileCacheStore(store)

    await expect(cache.read("loop/x.json")).rejects.toThrow(/ELOOP/)
    await expect(cache.remove("loop/x.json")).rejects.toThrow(/ELOOP/)
  })
})
