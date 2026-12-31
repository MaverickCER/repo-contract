import type { RepoContractConfig } from "../types.js"

/**
 * Tells whether a value is a plain object: made by an object literal, `Object.create(null)` or JSON. A module
 * namespace (`import * as ts`) has no prototype either, but it is an API, not data, so it does not count.
 * @param value - the value to test.
 * @returns `true` for a plain object; `false` for anything else, a class instance included.
 */
function getIsPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return false
  return Object.prototype.toString.call(value) !== "[object Module]"
}

/**
 * Copies one plain object's own enumerable fields into an object with no prototype, leaving each field as it is.
 * @param value - the object to copy.
 * @returns the copy.
 */
function shallowOwn(value: Record<string, unknown>): Record<string, unknown> {
  const own: Record<string, unknown> = { __proto__: null }
  for (const [key, field] of Object.entries(value)) own[key] = field
  return own
}

/**
 * Copies a value so that every plain object in it, however deep and inside lists too, has only its own enumerable
 * fields and no prototype. Every later read, a destructured default included, then sees only what the caller set.
 * Without the copy, a field another library put on `Object.prototype` (a `shell`, a `cwd`, a `skip`) would read as
 * a setting the caller never gave. Functions, class instances (a `RegExp`, a `Date`, an `AbortSignal`), module
 * namespaces and Standard Schema objects (with a `~standard` field) are kept as they are; a list becomes a new list. A value that holds itself is copied once.
 * @param value - the value to copy.
 * @param seen - copies already made, so a cycle ends.
 * @returns the copy, or `value` itself when it holds no plain object or list.
 */
export function ownFields<T>(value: T, seen = new WeakMap<object, unknown>()): T {
  // Each `as T` below is this function's contract, not a check it skips: the copy has the same fields as `value`, so
  // it is the caller's type. A generic deep copy cannot prove that to the compiler.
  // `seen` holds only lists and plain objects, so any other value, a primitive included, finds nothing here.
  const done = seen.get(value as object)
  if (done !== undefined) return done as T
  if (Array.isArray(value)) {
    const items: readonly unknown[] = value
    const list: unknown[] = []
    seen.set(value, list)
    for (const item of items) list.push(ownFields(item, seen))
    return list as T
  }
  // A Standard Schema is an API object, often a plain one whose methods read `this`: it is kept as it is.
  if (!getIsPlainObject(value) || Object.hasOwn(value, "~standard")) return value
  const own: Record<string, unknown> = { __proto__: null }
  seen.set(value, own)
  for (const [key, field] of Object.entries(value)) own[key] = ownFields(field, seen)
  return own as T
}

/**
 * Copies a config through {@link ownFields}, all the way down, except the run-wide `env`: a live `process.env` must
 * stay live, and the run reads it only through `Object.entries`, which sees own fields alone.
 * @param config - the config as the caller gave it.
 * @returns the copy, or `config` itself when it is not a plain object (validation then rejects it).
 */
export function ownConfig<T extends RepoContractConfig>(config: T): T {
  if (!getIsPlainObject(config)) return config
  const own: Record<string, unknown> = { __proto__: null }
  for (const [key, field] of Object.entries(config)) {
    own[key] = key === "env" ? field : ownFields(field)
  }
  // The copy has the config's own fields, so it is the caller's config type (see ownFields).
  return own as T
}

/**
 * `JSON.parse`, with every object in the result made without a prototype. A field the text leaves out then reads as
 * `undefined`, never as a value another library put on `Object.prototype`, so a report that lacks a count cannot
 * inherit one.
 * @param text - the JSON text.
 * @returns the parsed value.
 * @throws {SyntaxError} when `text` is not valid JSON.
 */
export function parseOwnJson(text: string): unknown {
  // The reviver runs innermost first, so each object is copied once, after its fields already were.
  return JSON.parse(text, (_key, value: unknown) =>
    getIsPlainObject(value) ? shallowOwn(value) : value,
  )
}

/**
 * Reads a lookup table's own entry. A key such as `"toString"`, or one another library put on `Object.prototype`,
 * finds nothing instead of an inherited value.
 * @param table - the table.
 * @param key - the key to look up.
 * @returns the table's own value for `key`, or `undefined`.
 */
export function ownEntry<T>(table: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined
}
