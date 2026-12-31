import { describe, expect, it } from "vitest"
import { createMemoryCacheStore } from "../../../src/helpers/memory-cache-store.js"

describe("createMemoryCacheStore", () => {
  it("keeps separate stores apart", async () => {
    const one = createMemoryCacheStore()
    const two = createMemoryCacheStore()
    await one.write("a.json", "1")
    expect(await two.read("a.json")).toBe(undefined)
  })

  it("refuses an unsafe list prefix and accepts a trailing slash", async () => {
    const store = createMemoryCacheStore()
    await store.write("a/b.json", "1")
    await expect(store.list("../")).rejects.toThrow(/Unsafe cache path/)
    expect(await store.list("a/")).toEqual(["a/b.json"])
  })
})
