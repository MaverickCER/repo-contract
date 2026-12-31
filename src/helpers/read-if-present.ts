import { statSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { FileUnreadableError } from "../errors.js"

/**
 * @param error - What a file-system call threw.
 * @returns The error's `code`, read only as an own property, so a polluted `Object.prototype.code` cannot supply one.
 */
export function getOwnErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !Object.hasOwn(error, "code")) return undefined
  const code: unknown = Reflect.get(error, "code")
  return typeof code === "string" ? code : undefined
}

/**
 * @param error - What a file-system call threw.
 * @returns Whether it only means the path is not there: `ENOENT`, or `ENOTDIR` when a folder on the way is a file.
 */
export function getIsAbsent(error: unknown): boolean {
  const code = getOwnErrorCode(error)
  return code === "ENOENT" || code === "ENOTDIR"
}

/**
 * @param file - The path the call was given.
 * @param error - What the call threw, which is not an absence.
 * @returns The error to throw: `FileUnreadableError`, carrying the path, the system's code and the original as `cause`.
 */
export function toFileUnreadableError(file: string, error: unknown): FileUnreadableError {
  return new FileUnreadableError(file, getOwnErrorCode(error) ?? "UNKNOWN", error)
}

/**
 * Reads a UTF-8 text file, or reports that it does not exist. Only `ENOENT` and `ENOTDIR` count as "does not
 * exist"; a file that is there but cannot be read throws, so it never turns into defaults or a skipped step. Pass it
 * wherever repo-contract takes a `readFile` capability that returns `undefined` for a missing file.
 * @param file - The path to read, relative to the working directory or absolute.
 * @returns The file's text, or `undefined` when it does not exist.
 * @throws {FileUnreadableError} (as a rejection) when the file exists but cannot be read, such as `EACCES` or `EISDIR`.
 * @public
 * @example
 * ```ts
 * import { readTextIfPresent } from "repo-contract/helpers"
 *
 * const text = await readTextIfPresent(".nvmrc")
 * console.log(text === undefined ? "no .nvmrc" : `Node ${text.trim()}`)
 * ```
 */
export async function readTextIfPresent(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, "utf8")
  } catch (error) {
    if (getIsAbsent(error)) return undefined
    throw toFileUnreadableError(file, error)
  }
}

/**
 * Whether a path exists, following links. Unlike `existsSync`, which answers `false` for every failure, it answers
 * `false` only for `ENOENT` and `ENOTDIR` and throws for any other failure, so a path it cannot inspect is never
 * taken as missing.
 * @param file - The path to inspect, relative to the working directory or absolute.
 * @returns `true` when the path exists, `false` when it does not.
 * @throws {FileUnreadableError} when the path cannot be inspected, such as `EACCES` on a folder on the way.
 * @public
 * @example
 * ```ts
 * import { getHasPath } from "repo-contract/helpers"
 *
 * console.log(getHasPath("src/index.ts") ? "has src/index.ts" : "no src/index.ts")
 * ```
 */
export function getHasPath(file: string): boolean {
  try {
    statSync(file)
    return true
  } catch (error) {
    if (getIsAbsent(error)) return false
    throw toFileUnreadableError(file, error)
  }
}
