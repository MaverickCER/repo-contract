import { hostname } from "node:os"
import { getOwnErrorCode } from "./read-if-present.js"

/**
 * The text a lock file holds: this process's id, this machine's name and the holder's own mark (not a secret).
 * @param owner - the holder's mark.
 * @returns the JSON text to write into the lock.
 */
export function createHolderText(owner: string): string {
  return JSON.stringify({ pid: process.pid, host: hostname(), owner })
}

/**
 * Whether a lock's holder has certainly ended, so the lock may be broken. Only a lock this machine wrote can be
 * judged: its process id is checked here. A lock from another machine, as on a shared or network folder, or one that
 * names no machine, is never judged ended, since a process id means nothing across machines.
 * @param held - what the lock holds.
 * @param held.pid - the holder's process id.
 * @param held.host - the machine that wrote the lock.
 * @returns true only when the lock names this machine and its process is not running.
 * @remarks
 * A process id the system has since given to another process reads as running, so that lock is waited for and the
 * writer then stops, naming the process (a false refusal, never a broken lock). Node.js has no portable way to read
 * another process's start time, which would tell the two apart.
 */
export function getIsHolderGone(held: {
  readonly pid?: unknown
  readonly host?: unknown
}): boolean {
  if (typeof held.pid !== "number" || held.host !== hostname()) return false
  try {
    process.kill(held.pid, 0)
    return false
  } catch (error) {
    // EPERM: the process runs under another user.
    return getOwnErrorCode(error) !== "EPERM"
  }
}
