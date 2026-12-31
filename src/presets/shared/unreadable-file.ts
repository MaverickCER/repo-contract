import type { CheckEvidence, PolicyResult } from "../../types.js"
import { getErrorDocsUrl } from "../../error-docs.js"

/** The code a preset script reports for a file that is there but cannot be read. */
const CODE = "REPO_CONTRACT_FS_UNREADABLE"
/** The exit code a preset script stops with on an unreadable file: sysexits' `EX_IOERR`. */
export const UNREADABLE_EXIT_CODE = 74
/** The start of the one stderr line a preset script writes before it stops on an unreadable file. */
export const UNREADABLE_MARKER = `repo-contract: ${CODE} `

/**
 * Functions a preset's `node -e` script pastes in to tell "missing" from "unreadable". Only `ENOENT` and `ENOTDIR`
 * are missing; any other failure writes `UNREADABLE_MARKER` and JSON `{ file, code }` to stderr and exits with
 * `UNREADABLE_EXIT_CODE`, so a file that is there but unreadable never reads as missing. The error's `code` is read
 * as an own property, so a polluted `Object.prototype.code` cannot turn a refusal into "missing".
 * - `readIfPresent(file)`: the file's UTF-8 text, or `undefined` when it does not exist.
 * - `statIfPresent(file)`: `fs.statSync(file)` (links followed), or `undefined` when it does not exist.
 * - `lstatIfPresent(file)`: `fs.lstatSync(file)` (links not followed), or `undefined` when it does not exist.
 */
export const READ_IF_PRESENT_SOURCE = String.raw`
function ownErrorCode(error) {
  return typeof error === "object" && error !== null && Object.hasOwn(error, "code") && typeof error.code === "string"
    ? error.code
    : undefined
}
function presentOrRefuse(file, read) {
  try {
    return read()
  } catch (error) {
    const code = ownErrorCode(error)
    if (code === "ENOENT" || code === "ENOTDIR") return undefined
    process.stderr.write(${JSON.stringify(UNREADABLE_MARKER)} + JSON.stringify({ file, code: code || "UNKNOWN" }) + "\n")
    process.exit(${String(UNREADABLE_EXIT_CODE)})
  }
}
function readIfPresent(file) {
  return presentOrRefuse(file, () => require("node:fs").readFileSync(file, "utf8"))
}
function statIfPresent(file) {
  return presentOrRefuse(file, () => require("node:fs").statSync(file))
}
function lstatIfPresent(file) {
  return presentOrRefuse(file, () => require("node:fs").lstatSync(file))
}
`

/**
 * @param value - parsed JSON, untrusted.
 * @param key - the field to read.
 * @returns the field when it is an own string property, otherwise `undefined`.
 */
function ownString(value: unknown, key: string): string | undefined {
  if (typeof value !== "object" || value === null || !Object.hasOwn(value, key)) return undefined
  const field: unknown = Reflect.get(value, key)
  return typeof field === "string" ? field : undefined
}

/**
 * The guard a preset that runs `READ_IF_PRESENT_SOURCE` puts first in its policy: it turns the script's stop on an
 * unreadable file into a failure that names the file and the system's code, never a "missing file" verdict.
 * @param result - the check's raw execution evidence.
 * @returns a fail `PolicyResult` when the script stopped on an unreadable file, otherwise `undefined`.
 */
export function checkUnreadableFile(result: CheckEvidence): PolicyResult | undefined {
  if (result.status !== "completed" || result.exitCode !== UNREADABLE_EXIT_CODE) return undefined
  const line = result.stderr.split("\n").find((entry) => entry.startsWith(UNREADABLE_MARKER))
  if (line === undefined) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(line.slice(UNREADABLE_MARKER.length))
  } catch {
    return undefined
  }
  return unreadableFailure(
    ownString(parsed, "file") ?? "a file",
    ownString(parsed, "code") ?? "UNKNOWN",
  )
}

/**
 * @param file - the file that is there but could not be read.
 * @param code - the system's error code, such as `"EACCES"`.
 * @returns the failure to report: the code, the file, what to do and the error's docs page.
 */
export function unreadableFailure(file: string, code: string): PolicyResult {
  return {
    outcome: "fail",
    rationale:
      `${CODE}: cannot read ${file} (${code}). It is there, but this run may not read it, so the check cannot ` +
      `judge it. Fix the file's permissions, then run again. ${getErrorDocsUrl(CODE)}`,
  }
}
