import { randomBytes } from "node:crypto"
import { link as linkFromFs, lstat as lstatFromFs } from "node:fs/promises"
import path from "node:path"
import { splitCachePath } from "./cache-path.js"
import { createFileCacheStore } from "./file-cache-store.js"
import type { FileCacheStore } from "./file-cache-store.js"
import { createMemoryCacheStore } from "./memory-cache-store.js"
import { getOwnErrorCode } from "./read-if-present.js"

/**
 * A cache store that can also create a file only when none exists. That one atomic step is what
 * decides who owns a lease: of any number of callers racing for one path, exactly one gets `true`.
 * @public
 */
export interface ExclusiveCacheStore extends FileCacheStore {
  /**
   * Writes the text only if nothing is at the path, whole and atomically.
   * @returns `true` when this call created the file, `false` when one was already there.
   */
  readonly writeIfAbsent: (relativePath: string, text: string) => Promise<boolean>
}

/**
 * Keeps entries in memory, with exclusive writes. Callers racing through `writeIfAbsent` are
 * served one after another, so exactly one creates a path. Plain `write` is not serialized with
 * them, so give a lease path to `writeIfAbsent` only.
 * @returns The store.
 * @example
 * ```ts
 * import { claimLease, createMemoryExclusiveStore } from "repo-contract/helpers"
 *
 * const store = createMemoryExclusiveStore()
 * const lease = await claimLease(store, { name: "shard-1", owner: "a", ttlMs: 60_000, getNow: Date.now })
 * ```
 * @public
 * @remarks
 * Creating the store never throws. Each operation rejects with a `TypeError` for a path that is not a safe relative path.
 */
export function createMemoryExclusiveStore(): ExclusiveCacheStore {
  const base = createMemoryCacheStore()
  let queue: Promise<unknown> = Promise.resolve()
  return {
    ...base,
    writeIfAbsent: (relativePath, text) => {
      const turn = queue.then(async () => {
        if ((await base.read(relativePath)) !== undefined) return false
        await base.write(relativePath, text)
        return true
      })
      // A refused path rejects its own caller and must not stall the callers behind it.
      queue = turn.catch(() => undefined)
      return turn
    },
  }
}

/**
 * Stores entries as files under a directory, with exclusive writes. The text is written whole to a
 * hidden temporary file, then hard-linked to the path: a link to a path that exists fails, so one
 * racing caller wins, and no reader sees a partial file. The directory must be on a file system
 * that supports hard links.
 * @param directory - The directory the store lives in.
 * @returns The store.
 * @example
 * ```ts
 * import { claimLease, createFileExclusiveStore } from "repo-contract/helpers"
 *
 * const store = createFileExclusiveStore(".repo-contract/leases")
 * const lease = await claimLease(store, { name: "shard-1", owner: "a", ttlMs: 60_000, getNow: Date.now })
 * ```
 * @public
 */
export function createFileExclusiveStore(directory: string): ExclusiveCacheStore {
  const base = createFileCacheStore(directory)
  return {
    ...base,
    async writeIfAbsent(relativePath, text) {
      const segments = splitCachePath(relativePath)
      // Named like the file store's own temporary files, so listings skip it.
      const temporary = `${relativePath}.${String(process.pid)}.${randomBytes(6).toString("hex")}.tmp`
      // Written through the store, which refuses a path that leads outside it.
      await base.write(temporary, text)
      const target = path.join(directory, ...segments)
      try {
        await linkFromFs(path.join(directory, ...splitCachePath(temporary)), target)
        return true
      } catch (error) {
        // Only an existing file is "already written"; a directory or link in the way is an error.
        if (getOwnErrorCode(error) === "EEXIST" && (await lstatFromFs(target)).isFile()) {
          return false
        }
        throw error
      } finally {
        await base.remove(temporary)
      }
    },
  }
}
