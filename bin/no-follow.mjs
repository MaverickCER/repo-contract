// Reading and creating files in the CLI so that the check on a path and its use are one step. Each open refuses a
// link itself, and what is checked and read is the opened handle, so a link swapped in between a check and a read
// is never followed. On macOS a walk below a root opens with O_NOFOLLOW_ANY, which refuses a link at any component;
// on Linux it reaches each child through its parent's descriptor (/proc/self/fd, which is openat). Elsewhere on
// Unix O_NOFOLLOW guards the last component and each directory is compared with its path after the write. Windows
// has no O_NOFOLLOW: there the opened file must be the one the path names, and creating a link needs a privilege an
// ordinary process lacks. These modules load without dist/, so this file does not import the library's
// src/helpers/no-follow.ts, which does the same for the library.
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { lstat } from "node:fs/promises"
import { isAbsent, ownErrorCode, unreadableError } from "./fs-present.mjs"

const NO_FOLLOW = constants.O_NOFOLLOW ?? 0
const DIRECTORY = constants.O_DIRECTORY ?? 0
// A FIFO planted at the path would block a plain read-only open forever. A regular file ignores the flag.
const NON_BLOCK = constants.O_NONBLOCK ?? 0
// macOS's O_NOFOLLOW_ANY (sys/fcntl.h): a link at any component fails the open with ELOOP. Node does not export it,
// and the kernel refuses it together with O_NOFOLLOW (EINVAL), so it replaces that flag.
const DARWIN_NO_FOLLOW_ANY = 0x2000_0000
const PROC_FD = "/proc/self/fd"

/**
 * @returns {number} The flag for a walk below a root: on macOS one that refuses a link at any component, elsewhere
 * `O_NOFOLLOW`, which refuses one at the last.
 */
function getWalkNoFollow() {
  return process.platform === "darwin" ? DARWIN_NO_FOLLOW_ANY : NO_FOLLOW
}

/**
 * @param {unknown} error - What an open threw.
 * @returns {boolean} Whether it refused a link: ELOOP, or EMLINK on FreeBSD.
 */
function getIsLinkRefusal(error) {
  const code = ownErrorCode(error)
  return code === "ELOOP" || code === "EMLINK"
}

/**
 * Opens a path without following a link at its last component and says what the opened handle is. A file is read
 * through that handle; a directory is not opened for reading.
 * @param {string} file - The path.
 * @returns {{ kind: "file", bytes: Buffer } | { kind: "link" | "directory" | "other" | "absent" }} What is there:
 * `link` when the path is a link (the open refused it), `other` for a FIFO, socket or device.
 * @throws {Error} Any other failure to open or read, such as EACCES.
 */
export function readRegularNoFollow(file) {
  let fd
  try {
    fd = openSync(file, constants.O_RDONLY | NO_FOLLOW | NON_BLOCK)
  } catch (error) {
    if (getIsLinkRefusal(error)) return { kind: "link" }
    // Windows cannot open a directory as a file.
    if (ownErrorCode(error) === "EISDIR") return { kind: "directory" }
    if (isAbsent(error)) return { kind: "absent" }
    throw error
  }
  try {
    const opened = fstatSync(fd)
    if (NO_FOLLOW === 0) {
      const now = lstatSync(file, { throwIfNoEntry: false })
      if (
        now === undefined ||
        now.isSymbolicLink() ||
        now.ino !== opened.ino ||
        now.dev !== opened.dev
      ) {
        return { kind: "link" }
      }
    }
    if (opened.isDirectory()) return { kind: "directory" }
    if (!opened.isFile()) return { kind: "other" }
    return { kind: "file", bytes: readFileSync(fd) }
  } finally {
    closeSync(fd)
  }
}

/**
 * Reads a file's UTF-8 text through a handle that did not follow a link.
 * @param {string} file - The path.
 * @returns {string | undefined} Its text, or `undefined` when nothing is there.
 * @throws {Error} With code `ELOOP` when the path is a link, `ENOTREG` when it is not a regular file, or the open's
 * own error.
 */
export function readTextNoFollow(file) {
  const found = readRegularNoFollow(file)
  if (found.kind === "file") return found.bytes.toString("utf8")
  if (found.kind === "absent") return undefined
  if (found.kind === "link") {
    throw Object.assign(new Error(`${file} is a link.`), { code: "ELOOP" })
  }
  throw Object.assign(new Error(`${file} is not a regular file.`), { code: "ENOTREG" })
}

/**
 * The two file readers `repo-contract doctor`'s setup check needs. `kindOf` looks at a path without following a
 * link; `readFile` is called only for a path `kindOf` found to be a regular file, and opens it without following a
 * link and reads through that handle, so a link swapped in after the look is refused, not read.
 * @param {string} dir - The project directory.
 * @returns {{ kindOf: (file: string) => Promise<"file" | "dir" | "link" | "other" | undefined>, readFile: (file: string) => Promise<string | undefined> }}
 *   The readers, each taking a path relative to `dir`. A missing path, or one below a file, is not there; any other
 *   failure is thrown with code REPO_CONTRACT_FS_UNREADABLE.
 */
export function createSetupReaders(dir) {
  return {
    kindOf: async (file) => {
      const target = path.join(dir, file)
      let stats
      try {
        stats = await lstat(target)
      } catch (error) {
        if (isAbsent(error)) return undefined
        throw unreadableError(target, error)
      }
      if (stats.isSymbolicLink()) return "link"
      if (stats.isDirectory()) return "dir"
      return stats.isFile() ? "file" : "other"
    },
    readFile: async (file) => {
      const target = path.join(dir, file)
      try {
        return readTextNoFollow(target)
      } catch (error) {
        throw unreadableError(target, error)
      }
    },
  }
}

/**
 * Creates a file below a root, if nothing is there yet, without following a link anywhere below the root: each
 * directory on the way is created when missing and opened without following a link, and the file is created
 * exclusively. A directory swapped for a link after an earlier check fails the walk instead of sending the write
 * outside the root. On macOS a missing directory is created by path before its open refuses a link, so a swap at
 * that moment can leave one empty directory outside; the file is never written there.
 * @param {string} root - The directory the file must stay below; a link as its last component is followed once.
 * @param {string} relative - The file's path below the root, with no `..` and not absolute.
 * @param {string} content - What to write, as UTF-8.
 * @returns {boolean} Whether the file was created; `false` when something, a link included, was already there.
 * @throws {Error} With code `ELOOP` when a directory on the way is or becomes a link, `EOUTSIDE` for a path that
 * leaves the root, or the file system's own error.
 */
export function createFileWithin(root, relative, content) {
  const parts = relative.split(/[\\/]/).filter((part) => part !== "" && part !== ".")
  if (path.isAbsolute(relative) || parts.length === 0 || parts.includes("..")) {
    throw Object.assign(new Error(`${relative} is not a file below ${root}.`), { code: "EOUTSIDE" })
  }
  const target = path.join(root, ...parts)
  if (NO_FOLLOW === 0) return createPlainFile(target, content)
  const anchor = realpathSync(root)
  const name = String(parts.pop())
  const walk = getWalkNoFollow()
  const held = []
  let file
  try {
    let current = { fd: openSync(anchor, constants.O_RDONLY | DIRECTORY | walk), location: anchor }
    held.push(current)
    for (const part of parts) {
      const next = path.join(reachFrom(current), part)
      try {
        mkdirSync(next)
      } catch (error) {
        if (ownErrorCode(error) !== "EEXIST") throw error
      }
      const location = path.join(current.location, part)
      current = { fd: openDirectory(next, walk, location), location }
      held.push(current)
    }
    // Something already there is kept and reported as such; the exclusive create below refuses it anyway.
    if (lstatSync(target, { throwIfNoEntry: false }) !== undefined) return false
    try {
      file = openSync(
        path.join(reachFrom(current), name),
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | walk,
      )
    } catch (error) {
      if (ownErrorCode(error) === "EEXIST") return false
      if (getIsLinkRefusal(error)) throw linkError(path.join(current.location, name))
      throw error
    }
    writeFileSync(file, content)
    if (process.platform !== "linux" && process.platform !== "darwin") requireSameDirectories(held)
    return true
  } finally {
    // Closed in the order they were opened: the root, each directory, then the file.
    for (const { fd } of held) closeSync(fd)
    if (file !== undefined) closeSync(file)
  }
}

/**
 * Visits everything at and below a path without following a link below its parent: each directory is opened
 * without following a link and listed, each file is read through its own handle, and a link is reported with its
 * target instead of being followed. On Linux each child is reached through its parent's descriptor and on macOS
 * every open refuses a link at any component, so a directory swapped for a link during the walk is never entered.
 * On other Unix systems only the last component of each open is guarded. Windows, which can neither refuse a link
 * at the open nor open a directory, looks at each path and then reads it.
 * @param {string} start - Where the walk starts. Its parent is resolved to its real path once; a link at `start`
 *   itself is reported as a link.
 * @param {string} label - How `start` is named in each entry's `relative`.
 * @param {(entry: { relative: string, kind: "file", bytes: Buffer } | { relative: string, kind: "link", target: string } | { relative: string, kind: "other" }) => void} visit
 *   Called for each file, link and other entry (FIFO, socket, device), with its path as `relative` plus `/name`.
 * @throws {Error} Any failure to open, list or read other than a path that is not there, which is skipped.
 */
export function walkTreeNoFollow(start, label, visit) {
  if (NO_FOLLOW === 0) {
    walkByPath(start, label, visit)
    return
  }
  let first
  try {
    first = path.join(realpathSync(path.dirname(start)), path.basename(start))
  } catch (error) {
    if (isAbsent(error)) return
    throw error
  }
  const walk = getWalkNoFollow()
  const visitAt = (from, location, rel) => {
    let fd
    try {
      fd = openSync(from, constants.O_RDONLY | walk | NON_BLOCK)
    } catch (error) {
      if (getIsLinkRefusal(error)) {
        visit({ relative: rel, kind: "link", target: readLinkTarget(location) })
        return
      }
      if (isAbsent(error)) return
      throw error
    }
    try {
      const opened = fstatSync(fd)
      if (opened.isDirectory()) {
        const reach = process.platform === "linux" ? `${PROC_FD}/${String(fd)}` : location
        for (const name of readdirSync(reach)) {
          visitAt(path.join(reach, name), path.join(location, name), path.posix.join(rel, name))
        }
      } else if (opened.isFile()) {
        visit({ relative: rel, kind: "file", bytes: readFileSync(fd) })
      } else {
        visit({ relative: rel, kind: "other" })
      }
    } finally {
      closeSync(fd)
    }
  }
  visitAt(first, first, label)
}

/**
 * @param {string} location - A path whose open was refused as a link.
 * @returns {string} The link's target.
 * @throws {Error} With code `ELOOP` when the path itself is not a link: on macOS the refusal then came from a
 *   directory above it that became a link during the walk.
 */
function readLinkTarget(location) {
  try {
    return readlinkSync(location)
  } catch (error) {
    if (ownErrorCode(error) !== "EINVAL") throw error
    throw Object.assign(new Error(`${location} is reached through a link.`), { code: "ELOOP" })
  }
}

/**
 * The walk where no open can refuse a link (Windows): each path is looked at, then listed or read.
 * @param {string} location - The path.
 * @param {string} rel - Its path as reported.
 * @param {Parameters<typeof walkTreeNoFollow>[2]} visit - As for `walkTreeNoFollow`.
 */
function walkByPath(location, rel, visit) {
  const stat = lstatSync(location, { throwIfNoEntry: false })
  if (stat === undefined) return
  if (stat.isDirectory()) {
    for (const name of readdirSync(location)) {
      walkByPath(path.join(location, name), path.posix.join(rel, name), visit)
    }
  } else if (stat.isSymbolicLink()) {
    visit({ relative: rel, kind: "link", target: readlinkSync(location) })
  } else if (stat.isFile()) {
    visit({ relative: rel, kind: "file", bytes: readFileSync(location) })
  } else {
    visit({ relative: rel, kind: "other" })
  }
}

/**
 * Creates a file exclusively where the platform has no O_NOFOLLOW (Windows), which cannot open a directory either.
 * @param {string} target - The file's path.
 * @param {string} content - What to write, as UTF-8.
 * @returns {boolean} Whether the file was created; `false` when something was already there.
 */
function createPlainFile(target, content) {
  // Something already there, a dangling link included, is kept: Windows' O_EXCL would follow a dangling link.
  if (lstatSync(target, { throwIfNoEntry: false }) !== undefined) return false
  mkdirSync(path.dirname(target), { recursive: true })
  try {
    writeFileSync(target, content, {
      flag: constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
    })
    return true
  } catch (error) {
    if (ownErrorCode(error) === "EEXIST") return false
    throw error
  }
}

/**
 * @param {{ fd: number, location: string }} directory - An opened directory.
 * @returns {string} The path to reach its children by: its descriptor on Linux, its path elsewhere.
 */
function reachFrom(directory) {
  return process.platform === "linux" ? `${PROC_FD}/${String(directory.fd)}` : directory.location
}

/**
 * @param {string} next - The path to open the directory by.
 * @param {number} walk - The no-follow flag for this platform.
 * @param {string} location - The directory's path from the root, for the error.
 * @returns {number} Its descriptor.
 * @throws {Error} With code `ELOOP` when it is a link.
 */
function openDirectory(next, walk, location) {
  try {
    return openSync(next, constants.O_RDONLY | DIRECTORY | walk)
  } catch (error) {
    // A link opened as a directory fails as ENOTDIR on some systems and ELOOP on others.
    if (getIsLinkRefusal(error)) throw linkError(location)
    if (ownErrorCode(error) === "ENOTDIR" && lstatSync(location).isSymbolicLink())
      throw linkError(location)
    throw error
  }
}

/**
 * Compares each directory opened on the way with its path again, where neither O_NOFOLLOW_ANY nor a walk by
 * descriptor is available.
 * @param {readonly { fd: number, location: string }[]} held - The root and each directory, as opened.
 * @throws {Error} With code `ELOOP` when a directory's path now leads to something other than what was opened.
 */
function requireSameDirectories(held) {
  for (const { fd, location } of held) {
    const opened = fstatSync(fd)
    const now = lstatSync(location)
    if (opened.dev !== now.dev || opened.ino !== now.ino) {
      throw Object.assign(new Error(`${location} changed while a file was created below it.`), {
        code: "ELOOP",
      })
    }
  }
}

/**
 * @param {string} location - The path that is a link.
 * @returns {Error} An error with code `ELOOP` naming it.
 */
function linkError(location) {
  return Object.assign(new Error(`${location} is a link.`), { code: "ELOOP" })
}
