/**
 * Opens files so that the check on a file and the use of it are one step. A link at the last path
 * component fails the open itself (`ELOOP`) instead of passing an earlier `lstat`, and the opened
 * handle is the thing checked and read.
 */
import { constants } from "node:fs"
import { open as openFromFs } from "node:fs/promises"

// Windows has neither flag. There the callers' `lstat` check still runs first, and creating a
// link needs a privilege an ordinary process lacks.
// The typings declare both flags as numbers, though Windows leaves them undefined.
const FLAGS: { readonly O_NOFOLLOW?: number; readonly O_NONBLOCK?: number } = constants
const NO_FOLLOW = FLAGS.O_NOFOLLOW ?? 0
// A FIFO planted at the path would block a plain read-only open forever. A regular file ignores
// the flag.
const NON_BLOCK = FLAGS.O_NONBLOCK ?? 0

/**
 * Reads a regular file without following a link at its last component.
 * @param target - the file's path.
 * @returns its content, decoded as UTF-8.
 * @throws {Error} `ELOOP` for a link, `ENOENT` for a missing file, or an error with code
 *   `ENOTREG` when the path is not a regular file.
 */
export async function readRegularFile(target: string): Promise<string> {
  const handle = await openFromFs(target, constants.O_RDONLY | NO_FOLLOW | NON_BLOCK)
  try {
    if (!(await handle.stat()).isFile()) {
      throw Object.assign(new Error(`${target} is not a regular file.`), { code: "ENOTREG" })
    }
    return (await handle.readFile()).toString()
  } finally {
    await handle.close()
  }
}

/**
 * Creates a new file and writes it, refusing any path that already exists, a link included.
 * @param target - the new file's path.
 * @param data - the content, written as UTF-8.
 * @throws {Error} `EEXIST` when anything is already at the path.
 */
export async function createExclusiveFile(target: string, data: string): Promise<void> {
  const handle = await openFromFs(
    target,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NO_FOLLOW,
  )
  try {
    await handle.writeFile(data)
  } finally {
    await handle.close()
  }
}

/**
 * @param error - a caught value.
 * @returns whether it is the error a no-follow open gives for a link.
 */
export function isLinkRefused(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { readonly code?: unknown }).code === "ELOOP"
  )
}
