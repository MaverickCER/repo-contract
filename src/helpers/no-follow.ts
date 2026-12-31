/**
 * Opens files so that the check on a file and the use of it are one step. A link at the last path
 * component fails the open itself (`ELOOP`) instead of passing an earlier `lstat`, and the opened
 * handle is the thing checked and read.
 */
import { constants } from "node:fs"
import type { FileHandle } from "node:fs/promises"
import { lstat, open as openFromFs, realpath } from "node:fs/promises"
import path from "node:path"
import { getOwnErrorCode } from "./read-if-present.js"

// Windows has none of these flags. There the opened file's real path is compared with the expected
// one instead, and creating a link needs a privilege an ordinary process lacks.
// The typings declare the flags as numbers, though Windows leaves them undefined.
const FLAGS: {
  readonly O_NOFOLLOW?: number
  readonly O_NONBLOCK?: number
  readonly O_DIRECTORY?: number
} = constants
const NO_FOLLOW = FLAGS.O_NOFOLLOW ?? 0
const DIRECTORY = FLAGS.O_DIRECTORY ?? 0
// Linux reaches a child of an open directory through its descriptor, which is `openat`.
const PROC_FD = "/proc/self/fd"
// A FIFO planted at the path would block a plain read-only open forever. A regular file ignores
// the flag.
const NON_BLOCK = FLAGS.O_NONBLOCK ?? 0
// macOS's O_NOFOLLOW_ANY refuses a link at any component of the path, the last included (ELOOP). Node
// does not export it. Checked 2026-12-29 on macOS 26 (Darwin 25.6.0): a path through a parent link and
// a link at the last component both fail with ELOOP, a path with none opens, and combining it with
// O_NOFOLLOW fails with EINVAL, so it replaces that flag.
const DARWIN_NO_FOLLOW_ANY = 0x2000_0000

/**
 * @returns the flag for a walk below a root: on macOS one that refuses a link at any component, elsewhere
 *   `O_NOFOLLOW`, which refuses one at the last.
 */
function getWalkNoFollow(): number {
  return process.platform === "darwin" ? DARWIN_NO_FOLLOW_ANY : NO_FOLLOW
}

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
    if (NO_FOLLOW === 0) {
      await requireRealPath(
        target,
        path.join(await realpath(path.dirname(target)), path.basename(target)),
      )
    }
    if (!(await handle.stat()).isFile()) {
      throw Object.assign(new Error(`${target} is not a regular file.`), { code: "ENOTREG" })
    }
    return (await handle.readFile()).toString()
  } finally {
    await handle.close()
  }
}

/** An opened directory or file, with its path from the root. */
interface Held {
  readonly handle: FileHandle
  readonly location: string
}

/**
 * Reads a regular file below a root, opening each directory on the way without following a link, so a
 * parent swapped for a link after the caller's containment check is never followed. On Linux the walk
 * is by handle (`/proc/self/fd`, which is `openat`): a swap cannot redirect it. Where Node cannot open
 * relative to a handle (macOS, other Unix), each directory is still opened with `O_DIRECTORY` and
 * `O_NOFOLLOW`, and after the read every directory's identity is compared with the path again, so a
 * swap during the walk is refused. On macOS every open carries `O_NOFOLLOW_ANY` instead, so a parent
 * swapped for a link, even one put back before the read ends, fails the open itself; the root is
 * opened by its real path, which holds no link. On other Unix systems a swap made and undone inside
 * the walk is not seen. On Windows, which has no such flags, the opened file's real path must equal
 * the expected one.
 * @param root - the directory the file must stay below; a link as its last component is followed once.
 * @param relative - the file's path below the root, with no `..` and not absolute.
 * @returns its content, decoded as UTF-8.
 * @throws {Error} `EOUTSIDE` for a path that leaves the root or names no file, `ELOOP` for a link or a
 *   directory swapped during the walk, `ENOENT` for a missing file, `ENOTREG` when it is not a regular file.
 */
export async function readRegularFileWithin(root: string, relative: string): Promise<string> {
  const parts = relative.split(/[\\/]/).filter((part) => part !== "" && part !== ".")
  if (path.isAbsolute(relative) || parts.length === 0 || parts.includes("..")) {
    throw Object.assign(new Error(`${relative} is not a file below ${root}.`), {
      code: "EOUTSIDE",
    })
  }
  const anchor = await realpath(root)
  if (NO_FOLLOW === 0) {
    const target = path.join(anchor, ...parts)
    const text = await readRegularFile(target)
    await requireRealPath(target, target)
    return text
  }
  const held: Held[] = []
  try {
    let current: Held = {
      handle: await openFromFs(anchor, constants.O_RDONLY | DIRECTORY | getWalkNoFollow()),
      location: anchor,
    }
    held.push(current)
    for (const [index, part] of parts.entries()) {
      const from =
        process.platform === "linux" ? `${PROC_FD}/${String(current.handle.fd)}` : current.location
      const location = path.join(current.location, part)
      current = {
        handle: await openChild(from, part, location, index === parts.length - 1),
        location,
      }
      held.push(current)
    }
    if (!(await current.handle.stat()).isFile()) {
      throw Object.assign(new Error(`${current.location} is not a regular file.`), {
        code: "ENOTREG",
      })
    }
    const text = (await current.handle.readFile()).toString()
    if (process.platform !== "linux") await requireSameDirectories(held)
    return text
  } finally {
    await Promise.all(held.map(({ handle }) => handle.close()))
  }
}

/**
 * @param from - the path the child is reached through.
 * @param part - the child's name.
 * @param location - the child's path from the root, for the error.
 * @param last - whether the child is the file, not a directory.
 * @returns the child's handle, opened without following a link.
 * @throws {Error} `ELOOP` when the child is a link.
 */
async function openChild(
  from: string,
  part: string,
  location: string,
  last: boolean,
): Promise<FileHandle> {
  const flags = constants.O_RDONLY | getWalkNoFollow() | (last ? NON_BLOCK : DIRECTORY)
  try {
    return await openFromFs(path.join(from, part), flags)
  } catch (error) {
    // A link opened as a directory fails as `ENOTDIR` on some systems and `ELOOP` on others.
    if (getIsErrno(error, "ENOTDIR") && (await lstat(location)).isSymbolicLink()) {
      throw Object.assign(new Error(`${location} is a link.`), { code: "ELOOP" })
    }
    throw error
  }
}

/**
 * Compares the root and each directory with its path again. The file itself is left out: a writer that
 * replaces it by rename leaves the handle on the whole old file, inside directories already checked, so
 * nothing was followed.
 * @param held - the root, each directory and the file, as opened.
 * @throws {Error} `ELOOP` when a directory's path now leads to something other than what was opened.
 */
async function requireSameDirectories(held: readonly Held[]): Promise<void> {
  for (const { handle, location } of held.slice(0, -1)) {
    const [opened, now] = await Promise.all([handle.stat(), lstat(location)])
    if (opened.dev !== now.dev || opened.ino !== now.ino) {
      throw Object.assign(new Error(`${location} changed while it was read.`), { code: "ELOOP" })
    }
  }
}

/**
 * @param target - a path just opened.
 * @param expected - the real path it must have.
 * @throws {Error} `ELOOP` when the real path differs: a link led elsewhere. Windows folds case.
 */
async function requireRealPath(target: string, expected: string): Promise<void> {
  const actual = await realpath(target)
  const fold = (value: string): string =>
    process.platform === "win32" ? value.toLowerCase() : value
  if (fold(actual) !== fold(expected)) {
    throw Object.assign(new Error(`${target} is a link to ${actual}.`), { code: "ELOOP" })
  }
}

/**
 * @param error - a caught value.
 * @param code - an errno code.
 * @returns whether the error carries that code.
 */
function getIsErrno(error: unknown, code: string): boolean {
  return getOwnErrorCode(error) === code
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
  return getIsErrno(error, "ELOOP")
}
