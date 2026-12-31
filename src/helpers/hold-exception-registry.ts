import { randomBytes } from "node:crypto"
import { mkdir as mkdirFromFs, rm as rmFromFs } from "node:fs/promises"
import nodePath from "node:path"
import { setTimeout as sleepFor } from "node:timers/promises"
import { getIsObject } from "../parsing/get-is-object.js"
import { parseOwnJson } from "../parsing/own-fields.js"
import { createExclusiveFile, readRegularFile } from "./no-follow.js"
import { createHolderText, getIsHolderGone } from "./lock-holder.js"
import { getOwnErrorCode } from "./read-if-present.js"

/** How long {@link holdExceptionRegistry} waits for another holder by default, in milliseconds. */
export const REGISTRY_HOLD_WAIT_MS = 30_000
const POLL_MS = 25

/** A registry held by this process: call `release` once its write is done. */
export type ExceptionRegistryHold =
  | { readonly ok: true; readonly release: () => Promise<void> }
  | { readonly ok: false; readonly error: string }

/** The most turns a wait can take: a list holds no more. At {@link POLL_MS} each, over three years. */
const MAX_TURNS = 0xffff_ffff

/**
 * @param lock - the lock file.
 * @returns the holder's process id, machine and mark; none of them when the lock is gone or unreadable.
 */
async function readHolder(
  lock: string,
): Promise<{ readonly pid?: unknown; readonly host?: unknown; readonly owner?: unknown }> {
  try {
    const parsed = parseOwnJson(await readRegularFile(lock))
    if (getIsObject(parsed)) return parsed
  } catch {
    // Gone, a link or not JSON: the same as a lock that says nothing.
  }
  return {}
}

/**
 * Removes a lock. One that is already gone, as when two commands clear the same dead hold, is not an error.
 * @param lock - the lock file.
 */
async function removeLock(lock: string): Promise<void> {
  await rmFromFs(lock, { force: true })
}

/**
 * Tries once to take a lock, breaking a dead hold on the way.
 * @param lock - the lock file.
 * @param owner - this hold's mark.
 * @returns `undefined` once the lock is taken, or what is known of the process that holds it.
 * @throws {Error} when the lock cannot be created for another reason than that it is there.
 */
async function tryToHold(lock: string, owner: string): Promise<number | "unknown" | undefined> {
  try {
    await createExclusiveFile(lock, createHolderText(owner))
    return undefined
  } catch (error) {
    if (getOwnErrorCode(error) !== "EEXIST") throw error
  }
  const held = await readHolder(lock)
  if (getIsHolderGone(held)) {
    await removeLock(lock)
    return tryToHold(lock, owner)
  }
  return typeof held.pid === "number" ? held.pid : "unknown"
}

/**
 * Holds an exception registry, so that one command at a time reads, changes and writes it. The hold is a
 * `<path>.lock` file created exclusively and never through a link, holding this process's id, this machine's name and
 * a random mark. A hold this machine wrote whose process is no longer running is broken and taken; any other hold is
 * waited for.
 * Every writer in this package holds the registry from before it reads until after it writes, so two at once
 * never drop each other's change.
 * @param input - the registry, and how long to wait.
 * @param input.path - the registry file. Its folder is created when missing.
 * @param input.waitMs - how long to wait for another holder; 30 seconds by default.
 * @returns a hold whose `release` removes the lock while it still holds this hold's mark, or why the registry
 *   could not be held.
 * @example
 * ```ts
 * import { holdExceptionRegistry } from "repo-contract/helpers"
 *
 * const hold = await holdExceptionRegistry({ path: ".repo-contract/exceptions/waivers.json" })
 * if (!hold.ok) throw new Error(hold.error)
 * try {
 *   // read, change and write the registry
 * } finally {
 *   await hold.release()
 * }
 * ```
 * @remarks
 * Never throws. Two waiters that both find a dead holder can both take the lock (judgement: rare, needs a crashed
 * holder, and the registry is then rewritten whole by each, never torn, since every write is a rename).
 */
export async function holdExceptionRegistry(input: {
  readonly path: string
  readonly waitMs?: number
}): Promise<ExceptionRegistryHold> {
  const { path, waitMs = REGISTRY_HOLD_WAIT_MS } = input
  const lock = `${path}.lock`
  const owner = randomBytes(8).toString("hex")
  try {
    await mkdirFromFs(nodePath.dirname(path), { recursive: true })
    let holder = await tryToHold(lock, owner)
    const turns = Math.min(Math.max(Math.ceil(waitMs / POLL_MS), 0), MAX_TURNS)
    // A counted list, not a clock: the wait ends after its turns whatever the clock does.
    for (const turn of Array(turns).keys()) {
      if (holder === undefined) break
      await sleepFor(POLL_MS, turn)
      holder = await tryToHold(lock, owner)
    }
    if (holder !== undefined) {
      return {
        ok: false,
        error: `${lock} is held by process ${String(holder)}: another command is changing ${nodePath.basename(path)}, so nothing was written. Run this again once it ends, or delete ${lock} if no command is running.`,
      }
    }
  } catch (error) {
    return {
      ok: false,
      error: `Could not hold ${path}: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
  return {
    ok: true,
    release: async () => {
      if ((await readHolder(lock)).owner === owner) await removeLock(lock)
    },
  }
}
