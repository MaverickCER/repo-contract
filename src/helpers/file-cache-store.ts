import { randomBytes } from "node:crypto"
import {
  mkdir as mkdirFromFs,
  readdir as readdirFromFs,
  realpath as realpathFromFs,
  rename as renameFromFs,
  rm as rmFromFs,
} from "node:fs/promises"
import path from "node:path"
import { splitCachePath } from "./cache-path.js"
import { createExclusiveFile, readRegularFile, readRegularFileWithin } from "./no-follow.js"
import { getOwnErrorCode } from "./read-if-present.js"

/**
 * A directory used as a cache store: paths are relative and slash-separated, each maps to a file.
 * Structurally the same as `CacheStore` from `repo-contract/affected`, so it can be passed to
 * `createCache` there; declared here because the two published barrels stay independent.
 */
export interface FileCacheStore {
  /** Reads a file by its store-relative path; resolves to `undefined` if there is none. */
  readonly read: (relativePath: string) => Promise<string | undefined>
  /** Writes atomically: a reader sees the old content or the new, never part of either. */
  readonly write: (relativePath: string, text: string) => Promise<void>
  /** Deletes a file; one that is already gone is not an error. */
  readonly remove: (relativePath: string) => Promise<void>
  /** Lists every file whose store-relative path starts with the prefix, sorted. */
  readonly list: (prefix: string) => Promise<readonly string[]>
}

const TEMPORARY = /\.\d+\.[0-9a-f]+\.tmp$/

/**
 * @param error - What a file operation threw.
 * @returns Whether it means another writer has the file in use right now.
 */
function getIsContended(error: unknown): boolean {
  const code = getOwnErrorCode(error)
  return code === "EPERM" || code === "EBUSY" || code === "EACCES"
}

/**
 * @param error - What a file operation threw.
 * @returns Whether it only means that the path, or a directory on the way to it, is not there.
 */
function getIsAbsent(error: unknown): boolean {
  const code = getOwnErrorCode(error)
  return code === "ENOENT" || code === "ENOTDIR"
}

/**
 * Stores cache entries as files under a directory. Writes go to a temporary file in the same
 * directory and are renamed into place, so concurrent writers and readers never see a partial
 * entry. A directory that does not exist yet is created by the first write.
 * @param directory - The directory the store lives in.
 * @returns The store.
 * @example
 * ```ts
 * import { createCache } from "repo-contract/affected"
 * import { createFileCacheStore } from "repo-contract/helpers"
 *
 * const cache = createCache({ store: createFileCacheStore(".repo-contract/cache"), mode: "read-write" })
 * console.log(await cache.getStats())
 * ```
 * @remarks
 * Creating the store never throws. Each operation rejects with a `TypeError` for a path that is not a safe relative path, and with an `Error` if the path leads outside the directory through a link.
 */
export function createFileCacheStore(directory: string): FileCacheStore {
  const locate = (value: string): string => path.join(directory, ...splitCachePath(value))

  /**
   * Refuses a folder that leads outside the store, such as a link planted in the cache
   * directory. The check is on the folder's real path, taken just before use.
   * @param folder - A folder inside the store.
   * @returns Whether the folder exists; a folder that is not there yet is created by the caller.
   * @throws {Error} When the folder resolves outside the store.
   */
  const assertFolderInside = async (folder: string): Promise<boolean> => {
    let real: string
    let root: string
    try {
      real = await realpathFromFs(folder)
      root = await realpathFromFs(directory)
    } catch (error) {
      if (getIsAbsent(error)) return false
      throw error
    }
    if (real !== root && !real.startsWith(root + path.sep)) {
      throw new Error(`The cache path ${JSON.stringify(folder)} resolves outside the store.`)
    }
    return true
  }

  /**
   * Refuses a file whose parent folder leads outside the store.
   * @param target - The file's location inside the store.
   * @returns Whether the parent folder exists.
   * @throws {Error} When the parent resolves outside the store.
   */
  const assertInside = (target: string): Promise<boolean> =>
    assertFolderInside(path.dirname(target))

  /**
   * Like {@link assertInside}, for a path whose parents may not exist yet: the nearest parent that
   * does exist is checked, so a link is found before `mkdir` creates anything through it.
   * @param target - The file's location inside the store.
   * @throws {Error} When that parent resolves outside the store.
   */
  const assertNearestParentInside = async (target: string): Promise<void> => {
    // Resolved, so a store path written with `./`, `..` or a trailing slash gives the same parents.
    // The parents are listed before any check runs, deepest first, so the walk always ends.
    const root = path.resolve(directory)
    const segments = path.relative(root, path.resolve(path.dirname(target))).split(path.sep)
    const parents = segments.map((_, index) => path.join(root, ...segments.slice(0, index + 1)))
    for (const parent of parents.reverse()) {
      if (await assertFolderInside(parent)) return
    }
  }

  /**
   * @param relative - A directory path under the store, or empty for the store itself.
   * @returns Every file below it, as slash-separated paths relative to the store.
   */
  const walk = async (relative: string): Promise<string[]> => {
    const found: string[] = []
    let children
    try {
      children = await readdirFromFs(path.join(directory, relative), { withFileTypes: true })
    } catch (error) {
      if (getIsAbsent(error)) {
        return found
      }
      throw error
    }
    for (const child of children) {
      const childPath = path.posix.join(relative, child.name)
      if (child.isDirectory()) {
        found.push(...(await walk(childPath)))
      } else if (child.isFile() && !TEMPORARY.test(child.name)) {
        found.push(childPath)
      }
    }
    return found
  }

  return {
    async read(value) {
      try {
        if (!(await assertInside(locate(value)))) return undefined
        // Each folder below the store is opened without following a link, so a folder swapped for a
        // link after the check above is refused rather than read through.
        return await readRegularFileWithin(directory, splitCachePath(value).join("/"))
      } catch (error) {
        if (getIsAbsent(error)) {
          return undefined
        }
        throw error
      }
    },

    async write(value, content) {
      const target = locate(value)
      await assertNearestParentInside(target)
      await mkdirFromFs(path.dirname(target), { recursive: true })
      await assertInside(target)
      const temporary = `${target}.${String(process.pid)}.${randomBytes(6).toString("hex")}.tmp`
      try {
        // Created with O_EXCL and no-follow: nothing already at the temp path is written through.
        await createExclusiveFile(temporary, content)
        await renameFromFs(temporary, target)
      } catch (error) {
        await rmFromFs(temporary, { force: true })
        // Windows refuses to replace a file another writer has open. Entries are named by what they
        // were computed from, so a concurrent writer's complete value stands in for ours.
        if (getIsContended(error)) {
          try {
            await readRegularFile(target)
            return
          } catch {
            // Nothing readable is there (or it is a directory), so there is no value to stand in for ours.
          }
        }
        throw error
      }
    },

    async remove(value) {
      const target = locate(value)
      if (!(await assertInside(target))) return
      await rmFromFs(target, { force: true })
    },

    async list(prefix) {
      if (prefix !== "") {
        splitCachePath(prefix.replace(/\/$/, ""))
      }
      const folder = prefix.slice(0, Math.max(0, prefix.lastIndexOf("/")))
      // The walk skips links it meets, but its starting folder is opened by name.
      if (folder !== "" && !(await assertFolderInside(locate(folder)))) return []
      const files = await walk(folder)
      return files.filter((file) => file.startsWith(prefix)).sort()
    },
  }
}
