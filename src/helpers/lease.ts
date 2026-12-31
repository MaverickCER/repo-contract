import { splitCachePath } from "./cache-path.js"
import type { ExclusiveCacheStore } from "./exclusive-cache-store.js"
import { parseOwnJson } from "../parsing/own-fields.js"
import { getIsObject } from "../parsing/get-is-object.js"

/** What {@link claimLease} needs to know. */
export interface LeaseRequest {
  /** What the lease guards, such as `mutation-shard-3` or `cache-fill-abc`. One segment, no slash. */
  readonly name: string
  /** Who holds it. Give each process or machine its own value, such as a host name and pid. */
  readonly owner: string
  /** How long the lease lasts without a renewal, in milliseconds. */
  readonly ttlMs: number
  /** The clock, in milliseconds since the epoch, such as `Date.now`. The caller supplies it so tests can move time. */
  readonly getNow: () => number
}

/** A lease this caller holds. */
export interface Lease {
  /** What it guards. */
  readonly name: string
  /** Which claim this is for that name: 1 for the first, one more each time an expired lease is taken over. */
  readonly generation: number
  /**
   * Pushes the expiry a full TTL past now.
   * @returns `false` when another claimant has taken the lease over, so this holder must stop.
   */
  readonly renew: () => Promise<boolean>
  /** Gives the lease up so the next claimant need not wait for the expiry. Does nothing if it was taken over. */
  readonly release: () => Promise<void>
}

interface LeaseRecord {
  readonly owner: string
  readonly expiresAt: number
}

const GENERATION_DIGITS = 10

/**
 * @param name - The lease's name.
 * @returns The folder that holds the lease's generations.
 * @throws {TypeError} If the name is empty or holds a slash or an unsafe character.
 */
function folderOf(name: string): string {
  if (name.includes("/")) {
    throw new TypeError(
      `A lease name has no slash, not ${JSON.stringify(name)}. Use a name such as mutation-shard-3.`,
    )
  }
  const folder = `leases/${name}`
  splitCachePath(folder)
  return folder
}

const keyOf = (folder: string, generation: number): string =>
  `${folder}/${String(generation).padStart(GENERATION_DIGITS, "0")}.json`

const generationOf = (key: string): number =>
  Number(key.slice(key.lastIndexOf("/") + 1, -".json".length))

/**
 * @param text - A stored record.
 * @returns The record, or `undefined` for text that is not one.
 */
function parseRecord(text: string | undefined): LeaseRecord | undefined {
  try {
    // A record removed between list and read arrives as `undefined`, which becomes the text
    // "undefined", not JSON. The text "null" parses, and is no record.
    const parsed: unknown = parseOwnJson(String(text))
    if (
      getIsObject(parsed) &&
      typeof parsed.owner === "string" &&
      typeof parsed.expiresAt === "number"
    ) {
      return { owner: parsed.owner, expiresAt: parsed.expiresAt }
    }
  } catch {
    // Not JSON: not a record.
  }
  return undefined
}

/**
 * Tries to take a lease on shared work, such as a mutation shard or a cache fill, so that live
 * machines never do it twice and a crashed machine's work is picked up once its lease expires.
 *
 * Ownership comes from the store's exclusive write. Each claim is a new file, numbered one past the
 * latest. When two claimants race, even for a lease that just expired, only one create succeeds.
 * A holder that outlives its TTL without renewing loses the lease to the next claimant.
 * @param store - A store with exclusive writes, shared by every claimant (a shared directory or an object store).
 * @param request - The lease's name, the claimant, the TTL and the clock.
 * @returns The lease, or `undefined` when another claimant holds it and it has not expired.
 * @throws {RangeError} If `ttlMs` is not a positive number.
 * @throws {TypeError} If the name holds a slash or an unsafe character.
 * @example
 * ```ts
 * import { claimLease, createFileExclusiveStore } from "repo-contract/helpers"
 *
 * const store = createFileExclusiveStore("shared/leases")
 * const lease = await claimLease(store, {
 *   name: "mutation-shard-3",
 *   owner: "runner-7",
 *   ttlMs: 10 * 60_000,
 *   getNow: Date.now,
 * })
 * if (lease !== undefined) {
 *   // ...do the shard, calling lease.renew() before the TTL runs out...
 *   await lease.release()
 * }
 * ```
 * @public
 */
export async function claimLease(
  store: ExclusiveCacheStore,
  request: LeaseRequest,
): Promise<Lease | undefined> {
  if (!(request.ttlMs > 0)) {
    throw new RangeError(
      `ttlMs must be a positive number of milliseconds, not ${String(request.ttlMs)}.`,
    )
  }
  const folder = folderOf(request.name)
  const { owner, ttlMs, getNow } = request
  const recordAt = (expiresAt: number): string => JSON.stringify({ owner, expiresAt })

  const keys = await store.list(`${folder}/`)
  const latestKey = keys.at(-1)
  if (latestKey !== undefined) {
    const held = parseRecord(await store.read(latestKey))
    if (held !== undefined && getNow() < held.expiresAt) return undefined
  }
  const generation = latestKey === undefined ? 1 : generationOf(latestKey) + 1
  const key = keyOf(folder, generation)
  if (!(await store.writeIfAbsent(key, recordAt(getNow() + ttlMs)))) return undefined
  // Older generations are dead weight once this one exists.
  await Promise.all(keys.map((older) => store.remove(older)))

  const stillOurs = async (): Promise<boolean> => {
    const latest = (await store.list(`${folder}/`)).at(-1)
    return latest === key && parseRecord(await store.read(key))?.owner === owner
  }
  return {
    name: request.name,
    generation,
    renew: async () => {
      if (!(await stillOurs())) return false
      await store.write(key, recordAt(getNow() + ttlMs))
      return true
    },
    release: async () => {
      // An expiry of 0 is in the past for any clock, so the next claimant sees a free lease.
      if (await stillOurs()) await store.write(key, recordAt(0))
    },
  }
}
