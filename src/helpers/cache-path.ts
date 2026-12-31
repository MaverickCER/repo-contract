/**
 * Splits a cache path into its segments after refusing any that could name something outside a store.
 * Every store applies the same rule, so a path one store accepts is never one another store treats
 * as an escape.
 * @param value - A store-relative, slash-separated path from the caller.
 * @returns The path's segments.
 * @throws {TypeError} If the path is empty, absolute, or holds an empty segment, `.`, `..`, a backslash, a NUL or a colon. Pass a relative path such as `index/lint/key.json`.
 * @example
 * ```ts
 * import { splitCachePath } from "repo-contract/helpers"
 *
 * console.log(splitCachePath("index/lint/key.json")) // ["index", "lint", "key.json"]
 * ```
 * @public
 */
export function splitCachePath(value: string): string[] {
  const segments = value.split("/")
  const safe = segments.every(
    (segment) =>
      segment !== "" &&
      segment !== "." &&
      segment !== ".." &&
      !segment.includes("\\") &&
      !segment.includes("\0") &&
      !segment.includes(":"),
  )
  if (!safe) {
    throw new TypeError(
      `Unsafe cache path ${JSON.stringify(value)}. Pass a relative path such as index/lint/key.json.`,
    )
  }
  return segments
}
