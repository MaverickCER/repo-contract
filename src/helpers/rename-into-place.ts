import { rename as renameFromFs } from "node:fs/promises"
import { setTimeout as sleepFor } from "node:timers/promises"
import { getOwnErrorCode } from "./read-if-present.js"

/** The codes Windows gives when the file to replace is open in another process. */
const OPEN_ELSEWHERE_CODES: ReadonlySet<string | undefined> = new Set(["EACCES", "EBUSY", "EPERM"])

/** How long to wait before each new try, in milliseconds: about five seconds in all. */
const WAITS_MS = [10, 20, 50, 100, 200, 400, 800, 1000, 1000, 1500] as const

/** The system calls {@link renameIntoPlace} makes; tests replace them. */
interface RenameIntoPlaceSystem {
  readonly platform: string
  readonly rename: (from: string, to: string) => Promise<void>
  readonly sleep: (milliseconds: number) => Promise<unknown>
}

/**
 * Renames a finished temporary file over its target. Windows refuses to replace a file for as long as another
 * process has it open (a second run, a virus scanner, an editor), so there the rename is tried again for about five
 * seconds. Elsewhere those errors do not pass by waiting, and are thrown at once.
 * @param from - The temporary file.
 * @param to - The file to replace.
 * @param system - The system calls; the real ones by default.
 * @throws {Error} The rename's own error.
 */
export async function renameIntoPlace(
  from: string,
  to: string,
  system: RenameIntoPlaceSystem = {
    platform: process.platform,
    rename: renameFromFs,
    sleep: sleepFor,
  },
): Promise<void> {
  for (const wait of WAITS_MS) {
    try {
      await system.rename(from, to)
      return
    } catch (error) {
      if (system.platform !== "win32" || !OPEN_ELSEWHERE_CODES.has(getOwnErrorCode(error))) {
        throw error
      }
      await system.sleep(wait)
    }
  }
  await system.rename(from, to)
}
