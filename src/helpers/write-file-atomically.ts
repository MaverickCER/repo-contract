import { randomBytes } from "node:crypto"
import { rm as rmFromFs } from "node:fs/promises"
import { createExclusiveFile } from "./no-follow.js"
import { renameIntoPlace } from "./rename-into-place.js"

/**
 * Writes a file so that a reader, or a second run writing the same path, never sees part of it. The
 * text goes to a new temporary file in the same directory, created with `O_EXCL` and without
 * following a link, and is then renamed over the target. A rename replaces a link at the target
 * instead of writing through it. On Windows, where a file open in another process cannot be replaced, the rename is
 * tried again for about five seconds. The last writer's whole text stands; none is ever mixed.
 * @param target - The file to create or replace. Its directory must exist.
 * @param text - The content, written as UTF-8.
 * @returns Resolves once the whole text is in place at `target`.
 * @throws {Error} If the temporary file cannot be created or renamed, for example `ENOENT` when the directory is missing. The temporary file is removed first; create the directory and call again.
 * @example
 * ```ts
 * import { writeFileAtomically } from "repo-contract/helpers"
 *
 * await writeFileAtomically("reports/verdict.json", JSON.stringify({ ok: true }))
 * ```
 * @public
 */
export async function writeFileAtomically(target: string, text: string): Promise<void> {
  const temporary = `${target}.${String(process.pid)}.${randomBytes(6).toString("hex")}.tmp`
  try {
    await createExclusiveFile(temporary, text)
    await renameIntoPlace(temporary, target)
  } catch (error) {
    await rmFromFs(temporary, { force: true })
    throw error
  }
}
