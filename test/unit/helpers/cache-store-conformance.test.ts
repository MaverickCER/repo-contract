import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { registerCacheStoreConformance } from "../../../src/helpers/cache-store-conformance.js"
import { createFileCacheStore } from "../../../src/helpers/file-cache-store.js"
import { createMemoryCacheStore } from "../../../src/helpers/memory-cache-store.js"
import type { FileCacheStore } from "../../../src/helpers/file-cache-store.js"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

const roots: string[] = []
afterAll(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })))
})

describe("file store", () => {
  registerCacheStoreConformance(
    async () => {
      const root = await mkdtemp(path.join(tmpdir(), "rc-conformance-"))
      roots.push(root)
      return createFileCacheStore(path.join(root, "cache"))
    },
    { describe, it, expect },
  )
})

describe("memory store", () => {
  registerCacheStoreConformance(() => createMemoryCacheStore(), { describe, it, expect })
})

interface Registered {
  readonly groups: readonly string[]
  readonly cases: ReadonlyMap<string, () => Promise<void>>
}

function register(makeStore: () => FileCacheStore): Registered {
  const groups: string[] = []
  const cases = new Map<string, () => Promise<void>>()
  registerCacheStoreConformance(makeStore, {
    describe: (name, body) => {
      groups.push(name)
      body()
    },
    it: (name, body) => {
      cases.set(name, body)
    },
    expect,
  })
  return { groups, cases }
}

/** A store that shows the first half of a new value until the write finishes, as a torn write would. */
function tearingStore(): FileCacheStore {
  const values = new Map<string, string>()
  return {
    read: (key) => Promise.resolve(values.get(key)),
    list: (prefix) =>
      Promise.resolve([...values.keys()].filter((key) => key.startsWith(prefix)).sort()),
    remove: (key) => {
      values.delete(key)
      return Promise.resolve()
    },
    write: async (key, text) => {
      values.set(key, text.slice(0, Math.floor(text.length / 2)))
      await new Promise((resolve) => setTimeout(resolve, 1))
      values.set(key, text)
    },
  }
}

/**
 * A store that keeps the contract, except that its fifth read shows something other than a whole value.
 * @param spoil - What that read shows of the value.
 * @returns The store.
 */
function spoiledReadStore(spoil: (value: string) => string): FileCacheStore {
  const base = createMemoryCacheStore()
  let reads = 0
  return {
    ...base,
    read: async (key) => {
      reads += 1
      const isSpoiled = reads === 5
      const value = await base.read(key)
      return value !== undefined && isSpoiled ? spoil(value) : value
    },
  }
}

const UNSAFE_NAMES = ["", "/a", "a/", "a//b", "../a", "a/../b", "./a", "a\\b", "a\0b", "c:/a"].map(
  (key) => `refuses the unsafe key ${JSON.stringify(key)}`,
)

describe("the suite itself", () => {
  it("registers its cases under one group, by these names", () => {
    const { groups, cases } = register(() => createMemoryCacheStore())
    expect(groups).toEqual(["cache store contract"])
    expect([...cases.keys()]).toEqual([
      "reads back what it wrote",
      "reads an absent key as undefined",
      "replaces a value whole, never mixing old and new",
      "shows a reader a whole value while writers replace it",
      "leaves one whole value when writers race on one key",
      "lists in sorted order",
      "lists only the paths that start with the prefix",
      "removes a key, leaving the others",
      "treats removing an absent key as done",
      ...UNSAFE_NAMES,
    ])
  })

  const broken: readonly (readonly [string, string, () => FileCacheStore])[] = [
    [
      "reads back what it wrote",
      "reads nothing back",
      () => ({ ...createMemoryCacheStore(), read: () => Promise.resolve(undefined) }),
    ],
    [
      "reads an absent key as undefined",
      "reads an absent key as empty text",
      () => {
        const base = createMemoryCacheStore()
        return { ...base, read: async (key) => (await base.read(key)) ?? "" }
      },
    ],
    [
      "replaces a value whole, never mixing old and new",
      "appends to the old value",
      () => {
        const base = createMemoryCacheStore()
        return {
          ...base,
          write: async (key, text) => base.write(key, ((await base.read(key)) ?? "") + text),
        }
      },
    ],
    [
      "shows a reader a whole value while writers replace it",
      "shows half-written values",
      tearingStore,
    ],
    [
      "shows a reader a whole value while writers replace it",
      "shows half a value to one reader of ten",
      () => spoiledReadStore((value) => value.slice(0, value.length / 2)),
    ],
    [
      "shows a reader a whole value while writers replace it",
      "shows an emptied file to one reader of ten",
      () => spoiledReadStore(() => ""),
    ],
    [
      "leaves one whole value when writers race on one key",
      "leaves a temporary file outside the key's folder",
      () => {
        const base = createMemoryCacheStore()
        return {
          ...base,
          write: async (key, text) => {
            await base.write(`tmp-${key.replaceAll("/", "-")}`, text)
            await base.write(key, text)
          },
        }
      },
    ],
    [
      "leaves one whole value when writers race on one key",
      "writes each value in two pieces",
      () => {
        const base = createMemoryCacheStore()
        return {
          ...base,
          write: async (key, text) => {
            const half = Math.floor(text.length / 2)
            await base.write(key, text.slice(0, half))
            await new Promise((resolve) => setTimeout(resolve, 1))
            await base.write(key, ((await base.read(key)) ?? "") + text.slice(half))
          },
        }
      },
    ],
    [
      "lists in sorted order",
      "lists in reverse order",
      () => {
        const base = createMemoryCacheStore()
        return { ...base, list: async (prefix) => [...(await base.list(prefix))].reverse() }
      },
    ],
    [
      "lists only the paths that start with the prefix",
      "ignores the prefix",
      () => {
        const base = createMemoryCacheStore()
        return { ...base, list: () => base.list("") }
      },
    ],
    [
      "removes a key, leaving the others",
      "keeps a removed key",
      () => ({ ...createMemoryCacheStore(), remove: () => Promise.resolve() }),
    ],
    [
      "treats removing an absent key as done",
      "refuses to remove an absent key",
      () => {
        const base = createMemoryCacheStore()
        return {
          ...base,
          remove: async (key) => {
            if ((await base.read(key)) === undefined) throw new Error(`no ${key}`)
            await base.remove(key)
          },
        }
      },
    ],
    [
      "treats removing an absent key as done",
      "leaves a marker for a removed key",
      () => {
        const base = createMemoryCacheStore()
        return { ...base, remove: (key) => base.write(key, "") }
      },
    ],
  ]

  it.each(broken)("fails %j against a store that %s", async (name, _how, make) => {
    const run = register(make).cases.get(name)
    expect(run).toBeDefined()
    await expect(run?.()).rejects.toThrow()
  })

  it("passes every case against a store that meets the contract", async () => {
    for (const run of register(() => createMemoryCacheStore()).cases.values()) await run()
  })

  it("accepts a reader that sees the value of any writer, whole", async () => {
    const written: string[] = []
    const { cases } = register(() => ({
      ...createMemoryCacheStore(),
      write: (_key, text) => {
        written.push(text)
        return Promise.resolve()
      },
      // The last writer but one.
      read: () => Promise.resolve(written.at(-2)),
    }))
    await cases.get("shows a reader a whole value while writers replace it")?.()
    expect(written).toHaveLength(11)
    expect(written.at(-2)?.startsWith("b")).toBe(true)
  })

  const accepting: readonly (readonly [string, () => FileCacheStore])[] = [
    [
      "reads an unsafe key",
      () => ({ ...createMemoryCacheStore(), read: () => Promise.resolve(undefined) }),
    ],
    [
      "writes an unsafe key",
      () => ({ ...createMemoryCacheStore(), write: () => Promise.resolve() }),
    ],
    [
      "removes an unsafe key",
      () => ({ ...createMemoryCacheStore(), remove: () => Promise.resolve() }),
    ],
  ]

  it.each(accepting)("fails every unsafe-key case against a store that %s", async (_how, make) => {
    const { cases } = register(make)
    for (const name of expectNonEmpty(UNSAFE_NAMES, "UNSAFE_NAMES"))
      await expect(cases.get(name)?.()).rejects.toThrow()
  })
})
