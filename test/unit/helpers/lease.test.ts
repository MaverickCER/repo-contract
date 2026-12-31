import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  createFileExclusiveStore,
  createMemoryExclusiveStore,
} from "../../../src/helpers/exclusive-cache-store.js"
import type { ExclusiveCacheStore } from "../../../src/helpers/exclusive-cache-store.js"
import { claimLease } from "../../../src/helpers/lease.js"

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

const makers: readonly (readonly [string, () => Promise<ExclusiveCacheStore>])[] = [
  ["memory store", () => Promise.resolve(createMemoryExclusiveStore())],
  [
    "file store",
    async () => {
      const root = await mkdtemp(path.join(tmpdir(), "rc-lease-"))
      roots.push(root)
      return createFileExclusiveStore(root)
    },
  ],
]

describe.each(makers)("writeIfAbsent on the %s", (_name, make) => {
  it("creates a path once and refuses the second writer", async () => {
    const store = await make()
    expect(await store.writeIfAbsent("a/b.json", "first")).toBe(true)
    expect(await store.writeIfAbsent("a/b.json", "second")).toBe(false)
    expect(await store.read("a/b.json")).toBe("first")
  })

  it("lets exactly one of many racing writers create the path", async () => {
    const store = await make()
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, index) => store.writeIfAbsent("race.json", String(index))),
    )
    expect(results.filter(Boolean)).toHaveLength(1)
    const winner = results.indexOf(true)
    expect(await store.read("race.json")).toBe(String(winner))
    expect(await store.list("")).toEqual(["race.json"])
  })

  it("refuses an unsafe path and still serves the next writer", async () => {
    const store = await make()
    await expect(store.writeIfAbsent("../x", "x")).rejects.toThrow(/Unsafe cache path/)
    expect(await store.writeIfAbsent("ok.json", "x")).toBe(true)
  })
})

describe("the file store's exclusive write", () => {
  it("leaves no temporary file behind, after a win or a loss", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "rc-lease-"))
    roots.push(root)
    const store = createFileExclusiveStore(root)
    await store.writeIfAbsent("k.json", "1")
    await store.writeIfAbsent("k.json", "2")
    expect(await readdir(root)).toEqual(["k.json"])
  })

  it("passes on an error that is not an existing file", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "rc-lease-"))
    roots.push(root)
    const store = createFileExclusiveStore(root)
    await store.write("dir/x.json", "1")
    // A directory cannot be linked over, and that is not the "already exists" answer.
    await expect(store.writeIfAbsent("dir", "2")).rejects.toThrow()
  })
})

describe.each(makers)("claimLease on the %s", (_name, make) => {
  const request = (owner: string, clock: { t: number }, ttlMs = 1000) => ({
    name: "shard-1",
    owner,
    ttlMs,
    getNow: () => clock.t,
  })

  it("grants a free lease as generation 1", async () => {
    const store = await make()
    const lease = await claimLease(store, request("a", { t: 100 }))
    expect(lease?.name).toBe("shard-1")
    expect(lease?.generation).toBe(1)
  })

  it("refuses a second claimant while the lease is live", async () => {
    const store = await make()
    const clock = { t: 100 }
    await claimLease(store, request("a", clock))
    clock.t = 1099
    expect(await claimLease(store, request("b", clock))).toBeUndefined()
  })

  it("gives the lease to exactly one of two racing claimants", async () => {
    const store = await make()
    const clock = { t: 100 }
    const claims = await Promise.all([
      claimLease(store, request("a", clock)),
      claimLease(store, request("b", clock)),
    ])
    expect(claims.filter((lease) => lease !== undefined)).toHaveLength(1)
  })

  it("gives the lease to exactly one of many racing claimants", async () => {
    const store = await make()
    const clock = { t: 100 }
    const claims = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        claimLease(store, request(`o${String(index)}`, clock)),
      ),
    )
    expect(claims.filter((lease) => lease !== undefined)).toHaveLength(1)
  })

  it("hands an expired lease to the next claimant, at the next generation", async () => {
    const store = await make()
    const clock = { t: 100 }
    await claimLease(store, request("crashed", clock))
    clock.t = 1100
    const taken = await claimLease(store, request("b", clock))
    expect(taken?.generation).toBe(2)
  })

  it("gives an expired lease to exactly one of two racing claimants", async () => {
    const store = await make()
    const clock = { t: 100 }
    await claimLease(store, request("crashed", clock))
    clock.t = 5000
    const claims = await Promise.all([
      claimLease(store, request("b", clock)),
      claimLease(store, request("c", clock)),
    ])
    expect(claims.filter((lease) => lease !== undefined)).toHaveLength(1)
    expect(await store.list("leases/shard-1/")).toHaveLength(1)
  })

  it("keeps only the latest generation", async () => {
    const store = await make()
    const clock = { t: 100 }
    await claimLease(store, request("a", clock))
    clock.t = 2000
    await claimLease(store, request("b", clock))
    expect(await store.list("leases/shard-1/")).toEqual(["leases/shard-1/0000000002.json"])
  })

  it("tells a holder that lost the lease to stop, and leaves the new holder alone", async () => {
    const store = await make()
    const clock = { t: 100 }
    const old = await claimLease(store, request("a", clock))
    clock.t = 2000
    const fresh = await claimLease(store, request("b", clock))
    expect(await old?.renew()).toBe(false)
    await old?.release()
    expect(await fresh?.renew()).toBe(true)
    clock.t = 2500
    expect(await claimLease(store, request("c", clock))).toBeUndefined()
  })

  it("keeps the lease for a full TTL after each renewal", async () => {
    const store = await make()
    const clock = { t: 100 }
    const lease = await claimLease(store, request("a", clock))
    clock.t = 900
    expect(await lease?.renew()).toBe(true)
    clock.t = 1800
    expect(await claimLease(store, request("b", clock))).toBeUndefined()
    clock.t = 1900
    expect((await claimLease(store, request("b", clock)))?.generation).toBe(2)
  })

  it("renews a lease that expired but that nobody has taken", async () => {
    const store = await make()
    const clock = { t: 100 }
    const lease = await claimLease(store, request("a", clock))
    clock.t = 5000
    expect(await lease?.renew()).toBe(true)
  })

  it("lets the next claimant in at once after a release", async () => {
    const store = await make()
    const clock = { t: 100 }
    const lease = await claimLease(store, request("a", clock))
    await lease?.release()
    expect((await claimLease(store, request("b", clock)))?.generation).toBe(2)
  })

  it("does not take the owner of the same name for a different holder", async () => {
    const store = await make()
    const clock = { t: 100 }
    const old = await claimLease(store, request("a", clock))
    await store.write(
      "leases/shard-1/0000000001.json",
      JSON.stringify({ owner: "b", expiresAt: 9999 }),
    )
    expect(await old?.renew()).toBe(false)
  })

  it("treats the expiry instant itself as expired", async () => {
    const store = await make()
    const clock = { t: 100 }
    await claimLease(store, request("a", clock))
    clock.t = 1100
    expect(await claimLease(store, request("b", clock))).toBeDefined()
  })

  it("treats a record it cannot read as expired", async () => {
    const store = await make()
    await store.write("leases/shard-1/0000000007.json", "not json")
    const lease = await claimLease(store, request("a", { t: 100 }))
    expect(lease?.generation).toBe(8)
  })

  it("treats a record without an owner or expiry as expired", async () => {
    const store = await make()
    await store.write("leases/shard-1/0000000003.json", JSON.stringify({ owner: "x" }))
    expect((await claimLease(store, request("a", { t: 100 })))?.generation).toBe(4)
    await store.write("leases/shard-1/0000000009.json", JSON.stringify({ expiresAt: 5000 }))
    expect((await claimLease(store, request("a", { t: 100 })))?.generation).toBe(10)
  })

  it("keeps leases of different names apart", async () => {
    const store = await make()
    const clock = { t: 100 }
    await claimLease(store, request("a", clock))
    const other = await claimLease(store, { ...request("a", clock), name: "shard-2" })
    expect(other?.generation).toBe(1)
  })

  it("does not take a lease whose name starts with another's for a generation of it", async () => {
    const store = await make()
    const clock = { t: 100 }
    await claimLease(store, { ...request("a", clock), name: "shard-10" })
    expect((await claimLease(store, request("a", clock)))?.generation).toBe(1)
  })

  it("tells a holder whose own file is still there, under a newer generation, to stop", async () => {
    const store = await make()
    const clock = { t: 100 }
    const old = await claimLease(store, request("a", clock))
    await store.write(
      "leases/shard-1/0000000002.json",
      JSON.stringify({ owner: "b", expiresAt: 9999 }),
    )
    expect(await old?.renew()).toBe(false)
  })

  it("looks only at its own lease's generations when renewing", async () => {
    const store = await make()
    const clock = { t: 100 }
    const lease = await claimLease(store, request("a", clock))
    await claimLease(store, { ...request("a", clock), name: "shard-2" })
    expect(await lease?.renew()).toBe(true)
  })

  it("tells a holder whose own record became unreadable to stop", async () => {
    const store = await make()
    const clock = { t: 100 }
    const lease = await claimLease(store, request("a", clock))
    await store.write("leases/shard-1/0000000001.json", "not json")
    expect(await lease?.renew()).toBe(false)
    await store.write("leases/shard-1/0000000001.json", "null")
    expect(await lease?.renew()).toBe(false)
  })

  it("leaves a lease it lost untouched when released", async () => {
    const store = await make()
    const clock = { t: 100 }
    const old = await claimLease(store, request("a", clock))
    const taken = JSON.stringify({ owner: "b", expiresAt: 9999 })
    await store.write("leases/shard-1/0000000001.json", taken)
    await old?.release()
    expect(await store.read("leases/shard-1/0000000001.json")).toBe(taken)
  })

  it("leaves no file behind for an old generation when a lost lease is released", async () => {
    const store = await make()
    const clock = { t: 100 }
    const old = await claimLease(store, request("a", clock))
    clock.t = 2000
    await claimLease(store, request("b", clock))
    await old?.release()
    expect(await store.list("leases/shard-1/")).toEqual(["leases/shard-1/0000000002.json"])
  })

  it("treats a record whose expiry is not a number as expired", async () => {
    const store = await make()
    await store.write(
      "leases/shard-1/0000000004.json",
      JSON.stringify({ owner: "x", expiresAt: "99999" }),
    )
    expect((await claimLease(store, request("a", { t: 100 })))?.generation).toBe(5)
    await store.write(
      "leases/shard-1/0000000006.json",
      JSON.stringify({ owner: 7, expiresAt: 99999 }),
    )
    expect((await claimLease(store, request("a", { t: 100 })))?.generation).toBe(7)
  })

  it("refuses a name with a slash and says why, before touching the store", async () => {
    const store = await make()
    await expect(claimLease(store, { ...request("a", { t: 1 }), name: "a/b" })).rejects.toThrow(
      'A lease name has no slash, not "a/b". Use a name such as mutation-shard-3.',
    )
    expect(await store.list("")).toEqual([])
  })

  it.each([0, -5, Number.NaN])("refuses a ttl of %s and names the fix", async (ttlMs) => {
    const store = await make()
    await expect(claimLease(store, request("a", { t: 1 }, ttlMs))).rejects.toThrow(
      /ttlMs must be a positive number of milliseconds/,
    )
  })

  it.each(["a/b", "..", "", "a:b"])("refuses the lease name %j", async (name) => {
    const store = await make()
    await expect(
      claimLease(store, { name, owner: "a", ttlMs: 10, getNow: () => 1 }),
    ).rejects.toThrow()
  })

  it.each(["..", "", "a:b"])(
    "refuses the lease name %j itself, before the store is asked",
    async (name) => {
      const store = await make()
      const asked: string[] = []
      const watched: ExclusiveCacheStore = {
        ...store,
        list: (prefix) => {
          asked.push(prefix)
          return store.list(prefix)
        },
      }
      await expect(
        claimLease(watched, { name, owner: "a", ttlMs: 10, getNow: () => 1 }),
      ).rejects.toThrow(TypeError)
      expect(asked).toEqual([])
    },
  )
})
