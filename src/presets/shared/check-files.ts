/**
 * Files a check's command wrote, found where the command ran. A check with its own `cwd` writes
 * its report there, so a policy reads it from there too, not from the run's directory.
 */
import { stat } from "node:fs/promises"
import type { Stats } from "node:fs"
import path from "node:path"
import { readRegularFile } from "../../helpers/no-follow.js"
import type { CheckEvidence } from "../../types.js"

/**
 * @param result - the check's evidence.
 * @param file - a path the check's config names, relative to where its command ran.
 * @returns the path from the run's directory: under `result.cwd` when the check set one.
 */
export function inCheckDirectory(result: Pick<CheckEvidence, "cwd">, file: string): string {
  return result.cwd === undefined || path.isAbsolute(file) ? file : path.join(result.cwd, file)
}

/**
 * Reads a file the check's command wrote, opened without following a link and checked as a
 * regular file through the same handle, as the exception registries are.
 * @param result - the check's evidence.
 * @param file - the file, relative to where the check's command ran.
 * @returns its text.
 * @throws {Error} `ELOOP` for a link, `ENOENT` for a missing file, or code `ENOTREG` for a FIFO,
 *   directory or other non-regular file.
 */
export function readCheckFile(result: Pick<CheckEvidence, "cwd">, file: string): Promise<string> {
  return readRegularFile(inCheckDirectory(result, file))
}

/**
 * Stats a file the check's command wrote: a report's age, or whether a local link exists. It
 * follows links, since a link in a repository's docs may point at a real folder; a report read
 * after it still goes through {@link readCheckFile}, which refuses one.
 * @param result - the check's evidence.
 * @param file - the file, relative to where the check's command ran.
 * @returns its stats.
 */
export function statCheckFile(result: Pick<CheckEvidence, "cwd">, file: string): Promise<Stats> {
  return stat(inCheckDirectory(result, file))
}
