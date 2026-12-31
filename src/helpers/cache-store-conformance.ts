import type { FileCacheStore } from "./file-cache-store.js"

/**
 * The part of a test framework's `expect` the suite uses. Vitest's `expect` fits.
 * @public
 */
export type ConformanceExpect = (value: unknown) => {
  readonly toBe: (expected: unknown) => void
  readonly toEqual: (expected: unknown) => void
  readonly rejects: { readonly toThrow: () => Promise<void> }
}

/**
 * The test functions the suite registers its cases with. Pass those of your test framework.
 * @public
 */
export interface ConformanceHarness {
  /** Groups the cases under a name. */
  readonly describe: (name: string, body: () => void) => void
  /** Registers one case. */
  readonly it: (name: string, body: () => Promise<void>) => void
  /** Asserts on a value. */
  readonly expect: ConformanceExpect
}

const UNSAFE = ["", "/a", "a/", "a//b", "../a", "a/../b", "./a", "a\\b", "a\0b", "c:/a"]

/**
 * Registers the contract every cache store must meet: atomic puts, read-your-write, one whole value
 * left by concurrent writers, sorted prefix listing, removal of an absent key, and refusal of
 * unsafe keys. Run it against any store you write, with the `describe`, `it` and `expect` of your
 * test framework.
 * @param makeStore - Makes a fresh, empty store for each case. Clean up after the case in your framework's own hooks.
 * @param harness - The test framework's `describe`, `it` and `expect`.
 * @example
 * ```ts
 * import { describe, expect, it } from "vitest"
 * import { registerCacheStoreConformance, createMemoryCacheStore } from "repo-contract/helpers"
 *
 * registerCacheStoreConformance(() => createMemoryCacheStore(), { describe, it, expect })
 * ```
 * @public
 * @remarks
 * It throws nothing itself. A store that breaks the contract fails the case through your framework's `expect`.
 */
export function registerCacheStoreConformance(
  makeStore: () => FileCacheStore | Promise<FileCacheStore>,
  harness: ConformanceHarness,
): void {
  const { describe, it, expect } = harness

  describe("cache store contract", () => {
    it("reads back what it wrote", async () => {
      const store = await makeStore()
      await store.write("index/a/one.json", "first")
      expect(await store.read("index/a/one.json")).toBe("first")
    })

    it("reads an absent key as undefined", async () => {
      const store = await makeStore()
      expect(await store.read("index/a/none.json")).toBe(undefined)
    })

    it("replaces a value whole, never mixing old and new", async () => {
      const store = await makeStore()
      await store.write("k.json", "a".repeat(1000))
      await store.write("k.json", "b")
      expect(await store.read("k.json")).toBe("b")
    })

    it("shows a reader a whole value while writers replace it", async () => {
      const store = await makeStore()
      const first = "a".repeat(200_000)
      const second = "b".repeat(200_000)
      await store.write("k.json", first)
      const writes = [second, first, second, first, second, first, second, first, second, first]
      const writers = writes.map((value) => store.write("k.json", value))
      const readers = Array.from({ length: 10 }, () => store.read("k.json"))
      const [seen] = await Promise.all([Promise.all(readers), Promise.all(writers)])
      const whole = seen.filter((value) => value === first || value === second)
      expect(whole.length).toBe(10)
    })

    it("leaves one whole value when writers race on one key", async () => {
      const store = await makeStore()
      const values = Array.from({ length: 12 }, (_, index) => String(index).repeat(50_000))
      await Promise.all(values.map((value) => store.write("race/k.json", value)))
      // `String(undefined)` is "undefined", which is none of the values.
      expect(values.includes(String(await store.read("race/k.json")))).toBe(true)
      expect(await store.list("")).toEqual(["race/k.json"])
    })

    it("lists in sorted order", async () => {
      const store = await makeStore()
      for (const key of ["b/2.json", "a/10.json", "a/1.json", "b/1.json"]) {
        await store.write(key, key)
      }
      expect(await store.list("")).toEqual(["a/1.json", "a/10.json", "b/1.json", "b/2.json"])
    })

    it("lists only the paths that start with the prefix", async () => {
      const store = await makeStore()
      for (const key of ["a/1.json", "a/2.json", "ab/1.json", "b/1.json"]) {
        await store.write(key, key)
      }
      expect(await store.list("a/")).toEqual(["a/1.json", "a/2.json"])
      expect(await store.list("a/2")).toEqual(["a/2.json"])
      expect(await store.list("none/")).toEqual([])
    })

    it("removes a key, leaving the others", async () => {
      const store = await makeStore()
      for (const key of ["a.json", "b.json"]) await store.write(key, key)
      await store.remove("a.json")
      expect(await store.read("a.json")).toBe(undefined)
      expect(await store.list("")).toEqual(["b.json"])
    })

    it("treats removing an absent key as done", async () => {
      const store = await makeStore()
      await store.remove("never/written.json")
      expect(await store.list("")).toEqual([])
    })

    for (const unsafe of UNSAFE) {
      it(`refuses the unsafe key ${JSON.stringify(unsafe)}`, async () => {
        const store = await makeStore()
        await expect(store.read(unsafe)).rejects.toThrow()
        await expect(store.write(unsafe, unsafe)).rejects.toThrow()
        await expect(store.remove(unsafe)).rejects.toThrow()
      })
    }
  })
}
