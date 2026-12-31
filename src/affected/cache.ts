import { createHash } from "node:crypto"
import { getIsTruthy } from "./get-is-truthy.js"
import { required } from "../parsing/required.js"
import type { RunScope } from "./scope.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { ownEntry, ownFields, parseOwnJson } from "../parsing/own-fields.js"

/**
 * Bumped whenever an entry's shape or the way a key is built changes; an old entry is then never replayed.
 * @example
 * ```ts
 * import { CACHE_FORMAT } from "repo-contract/affected"
 *
 * // Entries written under another format number are never replayed.
 * const current: number = CACHE_FORMAT
 * ```
 */
export const CACHE_FORMAT = 1

/**
 * Where entries live. Paths are relative and slash-separated (`index/<check>/<key>.json`); the
 * implementation decides what they map to (a directory, a memory map). It never sees an unsafe
 * path: the cache validates check ids and keys before building one.
 */
export interface CacheStore {
  /** The content at a path, or `undefined` if there is none. */
  read(path: string): Promise<string | undefined>
  /** Writes a path, replacing any content, so that a reader never sees a partial write. */
  write(path: string, content: string): Promise<void>
  /** Removes a path; absent is not an error. */
  remove(path: string): Promise<void>
  /** Every path that starts with the prefix. */
  list(prefix: string): Promise<readonly string[]>
}

/** What a result was computed under besides its inputs; a change in any field is a different key. */
export interface CacheEnvironment {
  /** A digest of the contract config, so a changed check definition never replays an old verdict. */
  readonly configHash: string
  /** The Node major version, such as `"22"`; the consumer reads it, this package never does. */
  readonly nodeMajor: string
  /** The platform, such as `"linux"`; the consumer reads it, this package never does. */
  readonly platform: string
}

/** Whether the cache is consulted and written. */
export type CacheMode = "read-write" | "read-only" | "off"

/** What a check's result was computed from and what it was. */
export interface CacheEntry<TValue = unknown> {
  /** The `CACHE_FORMAT` the entry was written under. */
  readonly formatVersion: typeof CACHE_FORMAT
  /** The id of the check the result belongs to. */
  readonly check: string
  /** The 64-character hex key from `computeCacheKey`. */
  readonly key: string
  /** Every input's name and a digest of its content, so a miss can say what changed. */
  readonly inputs: Readonly<Record<string, string>>
  /** The stored result; it round-trips through JSON. */
  readonly value: TValue
  /** How long the computation took, in milliseconds. */
  readonly durationMs: number
  /** When the entry was written, as an ISO 8601 timestamp. */
  readonly createdAt: string
}

/** The result of looking an entry up. */
export type CacheLookup<TValue = unknown> =
  | { readonly hit: true; readonly entry: CacheEntry<TValue> }
  | { readonly hit: false; readonly reason: "miss" | "corrupt" | "disabled" }

/** Why a computation is not served from the cache, relative to the check's latest entry. */
export type MissExplanation =
  | { readonly kind: "no-previous" }
  | { readonly kind: "same-inputs" }
  | {
      readonly kind: "changed"
      readonly changed: readonly string[]
      readonly added: readonly string[]
      readonly removed: readonly string[]
      readonly comparedWith: string
    }

/** What is in the cache. */
export interface CacheStats {
  /** The number of readable entries. */
  readonly entries: number
  /** The total size of the readable entries' files, in bytes. */
  readonly bytes: number
  /** The number of stored files that could not be read as entries. */
  readonly corrupt: number
  /** The number of entries for each check id. */
  readonly checks: Readonly<Record<string, number>>
}

/** What to store for a computed result. */
export interface CacheStoreInput {
  /** The id of the check the result belongs to; letters, digits, `.`, `_` and `-`, starting with a letter or digit. */
  readonly check: string
  /** The key from `computeCacheKey`: 64 lowercase hex characters. */
  readonly key: string
  /** Each input's name and a digest of its content. */
  readonly inputs: Readonly<Record<string, string>>
  /** The result to replay; it must survive `JSON.stringify`. */
  readonly value: unknown
  /** How long the computation took, in milliseconds. */
  readonly durationMs: number
}

/** The limits `prune` enforces; an absent limit is not enforced. */
export interface PruneLimits {
  /**
   * Entries older than this are removed.
   * No age limit by default.
   * @defaultValue `undefined` (no age limit)
   */
  readonly maxAgeMs?: number
  /**
   * Only this many of the newest entries are kept.
   * No count limit by default.
   * @defaultValue `undefined` (no count limit)
   */
  readonly maxEntries?: number
}

/** A content-addressed computation cache over a `CacheStore`. */
export interface Cache {
  /** Whether this cache reads and writes, as it was created. */
  readonly mode: CacheMode
  /**
   * Finds the entry for a key; anything unreadable or inconsistent is a miss, never a replay.
   * `TValue` is the caller's word for what it stored: the cache checks the entry's shape, not the
   * value's, so check the value before relying on it when the store can be written by others.
   */
  findEntry<TValue = unknown>(check: string, key: string): Promise<CacheLookup<TValue>>
  /** Stores a result; resolves to whether it was written (never in `off` or `read-only`). */
  store(input: CacheStoreInput): Promise<boolean>
  /** Compares inputs with the check's latest entry, to explain a miss. */
  explainEntry(check: string, inputs: Readonly<Record<string, string>>): Promise<MissExplanation>
  /** Counts what is stored. */
  getStats(): Promise<CacheStats>
  /** Removes entries beyond the limits, and every unreadable one; resolves to how many. */
  prune(limits: PruneLimits): Promise<number>
  /** Removes every entry; resolves to how many. */
  clear(): Promise<number>
}

const INDEX = "index/"
const CHECK_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const KEY = /^[0-9a-f]{64}$/
const MODES: Readonly<Record<string, CacheMode>> = {
  off: "off",
  ro: "read-only",
  rw: "read-write",
}

const byName = (record: Readonly<Record<string, string>>): [string, string][] => {
  const values = new Map(Object.entries(record))
  return [...values.keys()].sort().map((name) => [name, required(values, name)])
}

/**
 * Builds the key a result is stored under. It digests the check, every input's name and content
 * digest, the tool versions, the run environment when given, and the cache format. Anything that
 * can change the result belongs in `inputs`, `tools` or `environment`; the key says nothing about
 * what is left out.
 * @param input - The check id, its inputs (name to content digest), the tools' versions and the run environment.
 * @param input.check - The check id.
 * @param input.inputs - Each input's name and a digest of its content.
 * @param input.tools - Each tool's name and version.
 * @param input.environment - The config hash, the Node major version and the platform the result was computed under. Omit it only for a result none of them can change.
 * @returns A 64-character hex digest.
 * @example
 * ```ts
 * import { computeCacheKey } from "repo-contract/affected"
 *
 * const key = computeCacheKey({
 *   check: "lint",
 *   inputs: { "src/index.ts": "<content digest>" },
 *   tools: { eslint: "9.39.1" },
 *   environment: { configHash: "<config digest>", nodeMajor: "22", platform: "linux" },
 * })
 * ```
 */
export function computeCacheKey(input: {
  readonly check: string
  readonly inputs: Readonly<Record<string, string>>
  readonly tools: Readonly<Record<string, string>>
  readonly environment?: CacheEnvironment
}): string {
  const parts: unknown[] = [CACHE_FORMAT, input.check, byName(input.inputs), byName(input.tools)]
  if (input.environment !== undefined) {
    const { configHash, nodeMajor, platform } = input.environment
    parts.push([configHash, nodeMajor, platform])
  }
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex")
}

/**
 * Decides the cache mode of a run. A full run is always cold (the cache is neither read nor
 * written), so a release can never be satisfied by an earlier result. Otherwise the command line
 * wins over `REPO_CONTRACT_CACHE` (`off`, `ro` or `rw`), which wins over the default: off when `CI`
 * is set, read-write otherwise. A cache restored in CI (one shared across branches, say) can hold a
 * planted entry at the right key, and replaying it would pass a check that never ran; opt in only
 * with a cache scoped to trusted branches.
 * @param input - The run's scope, the environment as data, and any mode given on the command line.
 * @param input.scope - The run's scope.
 * @param input.env - The environment, as data.
 * @param input.flag - A mode given on the command line.
 * @returns The mode and why.
 * @throws {Error} If `REPO_CONTRACT_CACHE` is not one of off, ro, rw.
 * @example
 * ```ts
 * import { resolveCacheMode } from "repo-contract/affected"
 *
 * const { mode, reason } = resolveCacheMode({ scope: "affected", env: process.env })
 * console.log(`cache ${mode}: ${reason}`)
 * ```
 */
export function resolveCacheMode(input: {
  readonly scope: RunScope
  readonly env: Readonly<Record<string, string | undefined>>
  readonly flag?: CacheMode
}): { readonly mode: CacheMode; readonly reason: string } {
  if (input.scope === "full") {
    return { mode: "off", reason: "a full run always runs cold" }
  }
  if (input.flag !== undefined) {
    return { mode: input.flag, reason: "the command line" }
  }
  const value = input.env.REPO_CONTRACT_CACHE
  if (value === undefined || value === "") {
    return getIsTruthy(input.env.CI)
      ? {
          mode: "off",
          reason:
            "CI is set: a cache restored there can replay a planted pass, so it runs cold unless REPO_CONTRACT_CACHE or --cache names a mode",
        }
      : { mode: "read-write", reason: "the default" }
  }
  const mode = ownEntry(MODES, value)
  if (mode === undefined) {
    throw new Error(`REPO_CONTRACT_CACHE must be one of off, ro, rw, not "${value}".`)
  }
  return { mode, reason: `REPO_CONTRACT_CACHE=${value}` }
}

/**
 * @param check - A check id from the caller.
 * @returns The id, if it is a plain name that cannot address anything outside its directory.
 * @throws {TypeError} Otherwise.
 */
function validCheck(check: string): string {
  if (!CHECK_ID.test(check)) {
    throw new TypeError(`Invalid cache check id "${check}".`)
  }
  return check
}

/**
 * @param key - A key from the caller.
 * @returns The key, if it is a 64-character lowercase hex digest.
 * @throws {TypeError} Otherwise.
 */
function validKey(key: string): string {
  if (!KEY.test(key)) {
    throw new TypeError(`Invalid cache key "${key}".`)
  }
  return key
}

const entryPath = (check: string, key: string): string => `${INDEX}${check}/${key}.json`

/**
 * TypeScript types `JSON.stringify` as always returning a string, but it returns `undefined` for a
 * value JSON cannot hold.
 * @param value - Any value.
 * @returns Its JSON text, or `undefined` for undefined, a function or a symbol.
 */
const toJsonText = (value: unknown): string | undefined => JSON.stringify(value)

/**
 * @param value - A parsed `inputs` field.
 * @returns Whether it is a plain object whose every value is a digest string.
 */
const getIsDigestTable = (value: unknown): value is Readonly<Record<string, string>> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every((digest) => typeof digest === "string")

const getIsFiniteNumber = (value: unknown): value is number => Number.isFinite(value)

/**
 * Decides whether a stored entry is well formed and belongs to the check its path names. The caller compares its
 * `key` with the path.
 * @param text - A stored file's content.
 * @param check - The check the file's path names.
 * @returns The entry it holds, or `undefined` if it is not a well-formed entry of this format for that check.
 */
function parseEntry(text: string, check: string): CacheEntry | undefined {
  let parsed: unknown
  try {
    parsed = parseOwnJson(text)
  } catch {
    // Text that is not JSON stays `undefined`, which the checks below reject like any other junk.
  }
  if (!getIsObject(parsed) || !Object.hasOwn(parsed, "value")) {
    return undefined
  }
  const { formatVersion, key, inputs, value, durationMs, createdAt } = parsed
  if (
    formatVersion !== CACHE_FORMAT ||
    parsed.check !== check ||
    typeof key !== "string" ||
    !getIsDigestTable(inputs) ||
    !getIsFiniteNumber(durationMs) ||
    typeof createdAt !== "string" ||
    Number.isNaN(Date.parse(createdAt))
  ) {
    return undefined
  }
  return { formatVersion: CACHE_FORMAT, check, key, inputs, value, durationMs, createdAt }
}

/** An entry together with where it was found. */
interface Found {
  readonly path: string
  readonly size: number
  readonly entry: CacheEntry | undefined
}

/**
 * Creates a cache over a store.
 * @param options - The store, the mode and (for tests) a clock.
 * @param options.store - Where entries live.
 * @param options.mode - Whether to read and write.
 * @param options.getNow - The clock, in epoch milliseconds, for an entry's creation time and for pruning by age.
 *   Defaults to `Date.now`.
 * @returns The cache.
 * @example
 * ```ts
 * import { computeCacheKey, createCache } from "repo-contract/affected"
 * import { createFileCacheStore } from "repo-contract/helpers"
 *
 * const cache = createCache({ store: createFileCacheStore(".repo-contract/cache"), mode: "read-write" })
 * const inputs = { "src/index.ts": "<content digest>" }
 * const key = computeCacheKey({ check: "lint", inputs, tools: { eslint: "9.39.1" } })
 * const found = await cache.findEntry("lint", key)
 * console.log(found)
 * ```
 * @remarks
 * It throws only for the 0.16 option name `now`, with a `TypeError` naming `getNow`. The `findEntry`, `store` and
 * `explainEntry` methods reject with a `TypeError` if the check id or key is not valid.
 * @throws {TypeError} when `options` has a `now` key; the clock is `getNow`, in epoch milliseconds.
 */
export function createCache(options: {
  readonly store: CacheStore
  readonly mode: CacheMode
  readonly getNow?: () => number
}): Cache {
  if (Object.hasOwn(options, "now")) {
    throw new TypeError(
      'createCache takes no "now" option; pass the clock as "getNow", returning epoch milliseconds',
    )
  }
  options = ownFields(options)
  const { store, mode } = options
  const getNow = options.getNow ?? ((): number => Date.now())
  const writable = mode === "read-write"

  /**
   * @param prefix - Which paths to read.
   * @returns Every stored entry under the prefix, readable or not.
   */
  const scan = async (prefix: string): Promise<Found[]> => {
    const found: Found[] = []
    for (const path of await store.list(prefix)) {
      const text = await store.read(path)
      if (text === undefined) {
        continue
      }
      const [, check, file] = path.split("/")
      const entry = parseEntry(text, String(check))
      found.push({
        path,
        size: Buffer.byteLength(text),
        entry: entry !== undefined && `${entry.key}.json` === file ? entry : undefined,
      })
    }
    return found
  }

  return {
    mode,

    async findEntry<TValue>(check: string, key: string): Promise<CacheLookup<TValue>> {
      const path = entryPath(validCheck(check), validKey(key))
      if (mode === "off") {
        return { hit: false, reason: "disabled" }
      }
      const text = await store.read(path)
      if (text === undefined) {
        return { hit: false, reason: "miss" }
      }
      const entry = parseEntry(text, check)
      if (entry?.key !== key) {
        return { hit: false, reason: "corrupt" }
      }
      // The one assertion left: TValue is the caller's word for the value it stored (see Cache.findEntry).
      return { hit: true, entry: entry as CacheEntry<TValue> }
    },

    async store(input: CacheStoreInput): Promise<boolean> {
      const path = entryPath(validCheck(input.check), validKey(input.key))
      const entry: CacheEntry = {
        formatVersion: CACHE_FORMAT,
        check: input.check,
        key: input.key,
        inputs: input.inputs,
        value: input.value,
        durationMs: input.durationMs,
        createdAt: new Date(getNow()).toISOString(),
      }
      // JSON leaves out a value it cannot hold (undefined, a function, a symbol), and the entry with it.
      if (toJsonText(input.value) === undefined) {
        throw new TypeError("A cache value must be JSON.")
      }
      const text = JSON.stringify(entry)
      if (!writable) {
        return false
      }
      await store.write(path, text)
      return true
    },

    async explainEntry(check, inputs): Promise<MissExplanation> {
      const latest = (await scan(`${INDEX}${validCheck(check)}/`))
        .flatMap((found) => (found.entry === undefined ? [] : [found.entry]))
        .reduce<CacheEntry | undefined>(
          (newest, entry) =>
            newest === undefined || entry.createdAt > newest.createdAt ? entry : newest,
          undefined,
        )
      if (latest === undefined) {
        return { kind: "no-previous" }
      }
      const before = latest.inputs
      const changed = Object.keys(inputs).filter(
        (name) => Object.hasOwn(before, name) && before[name] !== inputs[name],
      )
      const added = Object.keys(inputs).filter((name) => !Object.hasOwn(before, name))
      const removed = Object.keys(before).filter((name) => !Object.hasOwn(inputs, name))
      if (changed.length === 0 && added.length === 0 && removed.length === 0) {
        return { kind: "same-inputs" }
      }
      return { kind: "changed", changed, added, removed, comparedWith: latest.key }
    },

    async getStats(): Promise<CacheStats> {
      const checks: Record<string, number> = {}
      let entries = 0
      let bytes = 0
      let corrupt = 0
      for (const found of await scan(INDEX)) {
        if (found.entry === undefined) {
          corrupt += 1
          continue
        }
        entries += 1
        bytes += found.size
        checks[found.entry.check] = (checks[found.entry.check] ?? 0) + 1
      }
      return { entries, bytes, corrupt, checks }
    },

    async prune(limits: PruneLimits): Promise<number> {
      if (!writable) {
        return 0
      }
      const current = getNow()
      const maxAge = limits.maxAgeMs ?? Infinity
      const doomed: string[] = []
      const kept: { path: string; time: number }[] = []
      for (const found of await scan(INDEX)) {
        const time = found.entry === undefined ? undefined : Date.parse(found.entry.createdAt)
        if (time === undefined || current - time > maxAge) {
          doomed.push(found.path)
        } else {
          kept.push({ path: found.path, time })
        }
      }
      if (limits.maxEntries !== undefined) {
        kept.sort((a, b) => b.time - a.time)
        doomed.push(...kept.slice(limits.maxEntries).map((item) => item.path))
      }
      for (const path of doomed) {
        await store.remove(path)
      }
      return doomed.length
    },

    async clear(): Promise<number> {
      if (!writable) {
        return 0
      }
      const paths = await store.list(INDEX)
      for (const path of paths) {
        await store.remove(path)
      }
      return paths.length
    },
  }
}
