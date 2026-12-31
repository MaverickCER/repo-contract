import { lstat as lstatFromFs } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { createExclusiveFile, isLinkRefused, readRegularFile } from "./no-follow.js"
import { type ExceptionRegistryRecord, serializeExceptionRegistry } from "./reconcile-exceptions.js"
import { getOwnErrorCode } from "./read-if-present.js"
import { renameIntoPlace } from "./rename-into-place.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { ownEntry } from "../parsing/own-fields.js"

/**
 * Whether `error` carries `code === "ENOENT"`: a missing file. The symlink probe and the "already
 * up to date" comparison both treat it as "no file yet", never a failure. Reads `.code`
 * defensively: every filesystem capability here is caller-overridable and could reject with
 * something other than an `Error` instance.
 * @param error - the caught value.
 * @returns `true` for an `ENOENT`.
 */
function getIsEnoent(error: unknown): boolean {
  return getOwnErrorCode(error) === "ENOENT"
}

/**
 * Writes one exception registry to disk in its canonical form (`serializeExceptionRegistry`),
 * atomically and idempotently: the sole filesystem-writing primitive in `repo-contract/helpers`.
 *
 * - **A record that is not an object with a string `id`** -> `{ ok: false }` naming its index.
 *   Nothing is read or written.
 * - **Symlinked target** -> `{ ok: false }`: a governance registry is never a symlink, and writing
 *   through one would escape `.repo-contract/exceptions/`. The default `readFile` opens the target
 *   without following a link and reads through that handle, so a link swapped in after the
 *   `getIsSymlink` check still fails. The temp file is created with `O_EXCL` and no-follow, so
 *   nothing already at its path is written through, and `rename` replaces a link rather than
 *   following it.
 * - **No file yet** -> written.
 * - **On-disk bytes already equal the canonical form** -> `{ ok: true, written: false }`, no
 *   write. A reconcile that changed nothing never dirties the working tree.
 * - **Different** -> the canonical bytes go to a sibling temp file (`<path>.<uuid>.tmp`), which is
 *   `rename`d over the target. The target is replaced atomically and never holds partial content.
 *   A `rename` failure (e.g. a Windows lock on the target) returns `{ ok: false }`. The temp file
 *   stays in place: it has a uuid name and the run has already failed. `.gitignore` covers
 *   `.repo-contract/exceptions/*.tmp`.
 *
 * Path containment is the caller's responsibility: repo-contract's checks always pass
 * `.repo-contract/exceptions/<name>.json`. `readFile`/`writeFile`/`rename`/`getIsSymlink` default to
 * `node:fs/promises` and are overridable for tests or a non-`node:fs` environment, mirroring
 * `loadExceptionRegistry`'s `readFile` parameter.
 * @param input - The target path, the records to persist, and (optional) filesystem-capability overrides.
 * @param input.path - Where to write. Passed verbatim to every capability.
 * @param input.records - The reconciled records; serialized via `serializeExceptionRegistry`.
 * @param input.readFile - Reads the current file. Default: opens it without following a link, checks the handle is a regular file, and reads through it.
 * @param input.writeFile - Writes the temp file. Default: creates it with `O_EXCL` and no-follow, then writes through that handle.
 * @param input.rename - Replaces the target with the temp file. Default: `node:fs/promises` `rename`.
 * @param input.getIsSymlink - Whether `path` is a symlink. Default: `lstat(path).isSymbolicLink()`, treating a missing path as not a symlink.
 * @returns `{ ok: true, written }` on success, or `{ ok: false, error }` for a symlink, an unreadable target, a failed write/rename, or the 0.16 option name `isSymlink` (now `getIsSymlink`).
 * @example
 * ```ts
 * import { writeExceptionRegistry } from "repo-contract/helpers"
 *
 * const result = await writeExceptionRegistry({
 *   path: ".repo-contract/exceptions/waivers.json",
 *   records: [{ id: "waiver:a", version: 2, justification: "" }],
 * })
 * if (!result.ok) throw new Error(result.error)
 * ```
 * @public
 */
export async function writeExceptionRegistry(input: {
  readonly path: string
  readonly records: readonly ExceptionRegistryRecord[]
  readonly readFile?: (path: string) => Promise<string>
  readonly writeFile?: (path: string, data: string) => Promise<void>
  readonly rename?: (from: string, to: string) => Promise<void>
  readonly getIsSymlink?: (path: string) => Promise<boolean>
}): Promise<
  { readonly ok: true; readonly written: boolean } | { readonly ok: false; readonly error: string }
> {
  // The 0.16 name would be ignored, and the default link check would run in place of the caller's.
  if (Object.hasOwn(input, "isSymlink")) {
    return {
      ok: false,
      error: `${input.path}: writeExceptionRegistry takes no "isSymlink" option; pass the link check as "getIsSymlink", so nothing was written.`,
    }
  }
  const {
    path,
    records,
    readFile = readRegularFile,
    writeFile = createExclusiveFile,
    rename = (from: string, to: string) => renameIntoPlace(from, to),
    getIsSymlink = defaultIsSymlink,
  } = input

  // Callers outside TypeScript can pass anything, and serializing a non-record would throw.
  const malformed = records.findIndex(
    (record: unknown) => !getIsObject(record) || typeof ownEntry(record, "id") !== "string",
  )
  if (malformed !== -1) {
    return {
      ok: false,
      error: `${path}: exceptions[${String(malformed)}] is not a record with a string id, so nothing was written.`,
    }
  }

  if (await getIsSymlink(path)) return symlinkRefusal(path)

  const serialized = serializeExceptionRegistry(records)

  let current: string | undefined
  try {
    current = await readFile(path)
  } catch (error) {
    if (isLinkRefused(error)) return symlinkRefusal(path)
    if (!getIsEnoent(error)) {
      return { ok: false, error: `Could not read ${path}: ${String(error)}` }
    }
  }
  if (current === serialized) return { ok: true, written: false }

  const tempPath = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(tempPath, serialized)
  } catch (error) {
    return { ok: false, error: `Could not write ${tempPath}: ${String(error)}` }
  }

  try {
    await rename(tempPath, path)
  } catch (error) {
    return {
      ok: false,
      error: `Could not replace ${path} with the reconciled registry (temp file left at ${tempPath}): ${String(error)}`,
    }
  }

  return { ok: true, written: true }
}

/**
 * @param target - the registry's path.
 * @returns the failure for a registry that is a link.
 */
function symlinkRefusal(target: string): { readonly ok: false; readonly error: string } {
  return {
    ok: false,
    error: `${target} is a symlink; an exception registry must be a regular file inside .repo-contract/exceptions/.`,
  }
}

/**
 * The default `getIsSymlink`: `lstat(path).isSymbolicLink()`, with a missing path reported as not a
 * symlink. A non-`ENOENT` `lstat` failure propagates: an unreadable path is not treated as safe.
 * @param target - the path to probe.
 * @returns whether `target` is a symbolic link.
 */
async function defaultIsSymlink(target: string): Promise<boolean> {
  try {
    return (await lstatFromFs(target)).isSymbolicLink()
  } catch (error) {
    // A missing path is "not a symlink". Any other `lstat` failure is rethrown, never treated as a
    // safe non-symlink: a non-directory path component (ENOTDIR) or a permissions fault (EACCES).
    if (getIsEnoent(error)) return false
    throw error
  }
}
