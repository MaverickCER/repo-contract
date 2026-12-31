import { splitCachePath } from "./cache-path.js"
import type { FileCacheStore } from "./file-cache-store.js"

/**
 * Keeps cache entries in memory under the same contract as `createFileCacheStore`: the same path
 * rules, sorted listing, and writes that replace a whole value at once. Nothing outlives the
 * process, so use it in tests or for a run that must leave no files behind.
 * @returns The store.
 * @example
 * ```ts
 * import { createCache } from "repo-contract/affected"
 * import { createMemoryCacheStore } from "repo-contract/helpers"
 *
 * const cache = createCache({ store: createMemoryCacheStore(), mode: "read-write" })
 * console.log(await cache.getStats())
 * ```
 * @public
 * @remarks
 * Creating the store never throws. Each operation rejects with a `TypeError` for a path that is not a safe relative path.
 */
export function createMemoryCacheStore(): FileCacheStore {
  const entries = new Map<string, string>()
  return {
    read: (value) =>
      settle(() => {
        splitCachePath(value)
        return entries.get(value)
      }),
    write: (value, text) =>
      settle(() => {
        splitCachePath(value)
        entries.set(value, text)
      }),
    remove: (value) =>
      settle(() => {
        splitCachePath(value)
        entries.delete(value)
      }),
    list: (prefix) =>
      settle(() => {
        if (prefix !== "") {
          splitCachePath(prefix.replace(/\/$/, ""))
        }
        return [...entries.keys()].filter((key) => key.startsWith(prefix)).sort()
      }),
  }
}

/**
 * A refused path rejects the promise, as the file store's does, instead of throwing at the call.
 * @param work - the store operation.
 * @returns a promise of its result, rejected with what it threw.
 */
function settle<T>(work: () => T): Promise<T> {
  return new Promise((resolve) => {
    resolve(work())
  })
}
