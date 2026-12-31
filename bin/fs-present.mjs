// Telling "missing" from "unreadable" in the CLI. Only ENOENT, and ENOTDIR when a folder on the way is a file, mean a
// path is not there. Any other failure (EACCES, EIO, ELOOP...) is thrown as an error with the code
// REPO_CONTRACT_FS_UNREADABLE, the same code and docs page as the library's FileUnreadableError, so a path the CLI
// cannot inspect never reads as missing and never loosens a run. These modules load without dist/, so this file
// builds the error itself instead of importing the library's class.
import { statSync } from "node:fs"
import { readFile } from "node:fs/promises"

const CODE = "REPO_CONTRACT_FS_UNREADABLE"
const DOCS = "https://maverickcer.github.io/repo-contract/errors/REPO_CONTRACT.FS_UNREADABLE/"

/**
 * @param {unknown} error - What a file-system call threw.
 * @returns {string | undefined} Its `code`, read only as an own property, so a polluted `Object.prototype.code`
 * cannot supply one.
 */
export function ownErrorCode(error) {
  if (typeof error !== "object" || error === null || !Object.hasOwn(error, "code")) return undefined
  return typeof error.code === "string" ? error.code : undefined
}

/**
 * @param {unknown} error - What a file-system call threw.
 * @returns {boolean} Whether it only means the path is not there.
 */
export function isAbsent(error) {
  const code = ownErrorCode(error)
  return code === "ENOENT" || code === "ENOTDIR"
}

/**
 * @param {string} file - The path that failed.
 * @param {unknown} error - What the call threw, which is not an absence.
 * @returns {Error & { code: string, docs: string, path: string, errno: string, developerMessage: string }} The error
 * to throw. Its message names neither the path nor the system's code; `developerMessage` does.
 */
export function unreadableError(file, error) {
  const errno = ownErrorCode(error) ?? "UNKNOWN"
  const failure = new Error(
    "A file this run needs is there but could not be read. Check its permissions.",
    {
      cause: error,
    },
  )
  failure.name = "FileUnreadableError"
  return Object.assign(failure, {
    code: CODE,
    docs: DOCS,
    path: file,
    errno,
    developerMessage: `Could not read ${file}: ${errno}.`,
  })
}

/**
 * Whether a path exists, following links. Unlike `existsSync`, it answers `false` only when the path is not there.
 * @param {string} file - The path to inspect.
 * @returns {boolean} `true` when it exists, `false` when it does not.
 * @throws {Error} code `REPO_CONTRACT_FS_UNREADABLE` when the path cannot be inspected.
 */
export function getHasPath(file) {
  try {
    statSync(file)
    return true
  } catch (error) {
    if (isAbsent(error)) return false
    throw unreadableError(file, error)
  }
}

/**
 * @param {string} file - The path to inspect.
 * @returns {import("node:fs").Stats | undefined} Its stats (links followed), or `undefined` when it is not there.
 * @throws {Error} code `REPO_CONTRACT_FS_UNREADABLE` when the path cannot be inspected.
 */
export function statIfPresent(file) {
  try {
    return statSync(file)
  } catch (error) {
    if (isAbsent(error)) return undefined
    throw unreadableError(file, error)
  }
}

/**
 * @param {string} file - The path to read.
 * @returns {Promise<string | undefined>} Its UTF-8 text, or `undefined` when it is not there.
 * @throws {Error} code `REPO_CONTRACT_FS_UNREADABLE` (as a rejection) when it is there but cannot be read.
 */
export async function readTextIfPresent(file) {
  try {
    return await readFile(file, "utf8")
  } catch (error) {
    if (isAbsent(error)) return undefined
    throw unreadableError(file, error)
  }
}
