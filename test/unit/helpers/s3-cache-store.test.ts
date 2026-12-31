import { describe, expect, it } from "vitest"
import { registerCacheStoreConformance } from "../../../src/helpers/cache-store-conformance.js"
import { claimLease } from "../../../src/helpers/lease.js"
import { createS3CacheStore } from "../../../src/helpers/s3-cache-store.js"
import type { S3ObjectClient } from "../../../src/helpers/s3-cache-store.js"

interface Call {
  readonly op: string
  readonly key: string
  readonly options?: unknown
}

/** An in-memory bucket that honours `If-None-Match: *` the way S3 does, and records its calls. */
function fakeBucket(): { client: S3ObjectClient; objects: Map<string, string>; calls: Call[] } {
  const objects = new Map<string, string>()
  const calls: Call[] = []
  const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))
  const client: S3ObjectClient = {
    get: async (key) => {
      calls.push({ op: "get", key })
      await tick()
      return objects.get(key)
    },
    put: async (key, body, options) => {
      calls.push({ op: "put", key, options })
      await tick()
      if (options.ifNoneMatch === "*" && objects.has(key)) return false
      objects.set(key, body)
      return true
    },
    delete: async (key) => {
      calls.push({ op: "delete", key })
      await tick()
      objects.delete(key)
    },
    list: async (prefix) => {
      calls.push({ op: "list", key: prefix })
      await tick()
      // Unsorted on purpose: the store must order the listing itself.
      return [...objects.keys()].filter((key) => key.startsWith(prefix)).reverse()
    },
  }
  return { client, objects, calls }
}

registerCacheStoreConformance(() => createS3CacheStore({ client: fakeBucket().client }), {
  describe,
  it,
  expect,
})

describe("createS3CacheStore", () => {
  it("replaces an object with a plain put, sending no condition", async () => {
    const { client, calls } = fakeBucket()
    const store = createS3CacheStore({ client })
    await store.write("a.json", "1")
    await store.write("a.json", "2")
    expect(await store.read("a.json")).toBe("2")
    expect(calls.filter((call) => call.op === "put").map((call) => call.options)).toEqual([{}, {}])
  })

  it("creates an object only when absent, with If-None-Match", async () => {
    const { client, calls } = fakeBucket()
    const store = createS3CacheStore({ client })
    expect(await store.writeIfAbsent("a.json", "first")).toBe(true)
    expect(await store.writeIfAbsent("a.json", "second")).toBe(false)
    expect(await store.read("a.json")).toBe("first")
    expect(calls.filter((call) => call.op === "put").map((call) => call.options)).toEqual([
      { ifNoneMatch: "*" },
      { ifNoneMatch: "*" },
    ])
  })

  it("lets exactly one of many racing machines create a key", async () => {
    const { client } = fakeBucket()
    const machines = Array.from({ length: 6 }, () => createS3CacheStore({ client }))
    const wins = await Promise.all(
      machines.map((store, index) => store.writeIfAbsent("k", String(index))),
    )
    expect(wins.filter(Boolean)).toHaveLength(1)
  })

  it("keeps every entry under its prefix and lists without it", async () => {
    const { client, objects } = fakeBucket()
    const store = createS3CacheStore({ client, prefix: "rc/" })
    await store.write("index/a.json", "1")
    objects.set("other/b.json", "2")
    expect([...objects.keys()].sort()).toEqual(["other/b.json", "rc/index/a.json"])
    expect(await store.list("")).toEqual(["index/a.json"])
    expect(await store.list("index/")).toEqual(["index/a.json"])
    expect(await store.read("index/a.json")).toBe("1")
    await store.remove("index/a.json")
    expect(await store.read("index/a.json")).toBe(undefined)
  })

  it("asks the bucket for the prefix and the listing prefix together", async () => {
    const { client, calls } = fakeBucket()
    await createS3CacheStore({ client, prefix: "rc/" }).list("index/")
    expect(calls).toEqual([{ op: "list", key: "rc/index/" }])
  })

  it("drops keys a client returns that are outside the prefix or the listing prefix", async () => {
    const client: S3ObjectClient = {
      ...fakeBucket().client,
      // "xx/a/3" loses as many characters as "rc/" has and reads as "a/3": only the prefix check drops it.
      list: () => Promise.resolve(["rc/a/1", "rc/b/2", "elsewhere/a/3", "xx/a/3"]),
    }
    expect(await createS3CacheStore({ client, prefix: "rc/" }).list("a/")).toEqual(["a/1"])
  })

  it("refuses a prefix with no trailing slash and says what to use", () => {
    expect(() => createS3CacheStore({ client: fakeBucket().client, prefix: "rc" })).toThrow(
      'The prefix "rc" must end in a slash. Use "rc/".',
    )
  })

  it("refuses an unsafe key before calling the bucket", async () => {
    const { client, calls } = fakeBucket()
    const store = createS3CacheStore({ client })
    await expect(store.read("../x")).rejects.toThrow(/Unsafe cache path/)
    await expect(store.list("../")).rejects.toThrow(/Unsafe cache path/)
    expect(calls).toEqual([])
  })

  it("holds a lease across two machines sharing one bucket", async () => {
    const { client } = fakeBucket()
    const clock = { t: 100 }
    const request = (owner: string) => ({ name: "fill", owner, ttlMs: 1000, getNow: () => clock.t })
    const claims = await Promise.all([
      claimLease(createS3CacheStore({ client }), request("a")),
      claimLease(createS3CacheStore({ client }), request("b")),
    ])
    expect(claims.filter((lease) => lease !== undefined)).toHaveLength(1)
    clock.t = 5000
    expect(await claimLease(createS3CacheStore({ client }), request("c"))).toBeDefined()
  })
})
