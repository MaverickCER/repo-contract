import { splitCachePath } from "./cache-path.js"
import type { ExclusiveCacheStore } from "./exclusive-cache-store.js"
import { ownFields } from "../parsing/own-fields.js"

/**
 * The four calls the S3 cache store makes. Wrap your SDK's client (`@aws-sdk/client-s3`, an R2
 * binding, MinIO) in this shape; the library takes no dependency on any of them. Every call may
 * reject, and a rejection reaches the cache's caller.
 * @public
 */
export interface S3ObjectClient {
  /**
   * Reads an object.
   * @returns Its text, or `undefined` when there is no such object.
   */
  readonly get: (key: string) => Promise<string | undefined>
  /**
   * Writes an object whole. With `ifNoneMatch: "*"`, send the `If-None-Match: *` header, so the
   * service stores it only when no object has that key.
   * @returns `true` when the object was stored, `false` when the condition failed because the key exists (HTTP 412 or 409).
   */
  readonly put: (
    key: string,
    body: string,
    options: { readonly ifNoneMatch?: "*" },
  ) => Promise<boolean>
  /** Deletes an object; one that is already gone is not an error. */
  readonly delete: (key: string) => Promise<void>
  /**
   * Lists the keys that start with the prefix, across every page of the listing.
   * @returns The full keys, in any order.
   */
  readonly list: (prefix: string) => Promise<readonly string[]>
}

/** What {@link createS3CacheStore} needs. */
export interface S3CacheStoreOptions {
  /** The app's client for the bucket. */
  readonly client: S3ObjectClient
  /**
   * A folder inside the bucket, ending in `/`, that holds every entry. Several stores can share a
   * bucket under different prefixes.
   * @defaultValue `""`, the bucket's root.
   */
  readonly prefix?: string
}

/**
 * A cache store on S3-compatible object storage (S3, R2, MinIO). Opt-in: import it from
 * `repo-contract/helpers` only when you want a cache shared across machines. The app passes the
 * client, so the library holds no credentials and reads no environment.
 *
 * A plain write replaces the object whole, which object storage does atomically. `writeIfAbsent`
 * sends `If-None-Match: *`, so when two machines race to create one key, the service keeps the
 * first and tells the second, which is what a lease needs. A store that is only a cache needs
 * nothing more, because entries are named by what they were computed from.
 * @param options - The client and an optional key prefix.
 * @returns The store.
 * @throws {TypeError} If the prefix is not empty and does not end in `/`.
 * @example
 * ```ts
 * import { createCache } from "repo-contract/affected"
 * import { createS3CacheStore } from "repo-contract/helpers"
 * import type { S3ObjectClient } from "repo-contract/helpers"
 *
 * declare const client: S3ObjectClient // adapts your SDK's client
 * const store = createS3CacheStore({ client, prefix: "repo-contract/" })
 * const cache = createCache({ store, mode: "read-write" })
 * ```
 * @public
 */
export function createS3CacheStore(options: S3CacheStoreOptions): ExclusiveCacheStore {
  options = ownFields(options)
  const { client } = options
  const prefix = options.prefix ?? ""
  if (prefix !== "" && !prefix.endsWith("/")) {
    throw new TypeError(
      `The prefix ${JSON.stringify(prefix)} must end in a slash. Use ${JSON.stringify(`${prefix}/`)}.`,
    )
  }
  const keyOf = (relativePath: string): string => {
    splitCachePath(relativePath)
    return prefix + relativePath
  }
  return {
    read: async (relativePath) => client.get(keyOf(relativePath)),
    write: async (relativePath, text) => {
      await client.put(keyOf(relativePath), text, {})
    },
    writeIfAbsent: async (relativePath, text) =>
      client.put(keyOf(relativePath), text, { ifNoneMatch: "*" }),
    remove: async (relativePath) => {
      await client.delete(keyOf(relativePath))
    },
    list: async (listPrefix) => {
      if (listPrefix !== "") splitCachePath(listPrefix.replace(/\/$/, ""))
      const keys = await client.list(prefix + listPrefix)
      return keys
        .filter((key) => key.startsWith(prefix))
        .map((key) => key.slice(prefix.length))
        .filter((key) => key.startsWith(listPrefix))
        .sort()
    },
  }
}
