// The local run log `npm run contract` keeps in history.json: a developer's scratch log of recent runs. The run's
// record is its exit code and printed summary. Each entry holds a run's evidence and verdict. A check whose stdout
// was parsed (`output.success`) keeps the parsed value and drops the raw stdout, which says the same thing again: a
// test suite's JSON report would otherwise be stored twice. The log is written as compact JSON, and keeps the most
// recent runs that fit both a run count and a byte budget.

import { randomBytes } from "node:crypto"
import { appendFile, readFile, rename, rm, writeFile } from "node:fs/promises"
import { hostname } from "node:os"
import path from "node:path"

/** The most runs the log keeps. */
export const MAX_HISTORY_ENTRIES = 20

/** The default byte budget for the log's entries, as written. `REPO_CONTRACT_HISTORY_MAX_BYTES` overrides it. */
export const DEFAULT_HISTORY_MAX_BYTES = 50 * 1024 * 1024

/** The note that replaces a stdout the log drops. */
export const OMITTED_STDOUT = "[omitted from history.json: parsed into output]"

/**
 * The byte budget from the environment: `REPO_CONTRACT_HISTORY_MAX_BYTES`, a whole number of bytes, or the default.
 * @param {Record<string, string | undefined>} env - the runner's environment.
 * @returns {number} the budget.
 * @throws {RangeError} when the variable is set but is not a positive whole number.
 */
export function readHistoryMaxBytes(env) {
  const raw = env["REPO_CONTRACT_HISTORY_MAX_BYTES"]
  if (raw === undefined || raw === "") return DEFAULT_HISTORY_MAX_BYTES
  if (!/^[1-9]\d*$/.test(raw)) {
    throw new RangeError(
      `REPO_CONTRACT_HISTORY_MAX_BYTES must be a positive whole number of bytes, got "${raw}".`,
    )
  }
  return Number(raw)
}

/**
 * One run as the log stores it: each check whose stdout parsed keeps `output` and drops `stdout`.
 * @param {{ evidence: { checks: Record<string, Record<string, unknown>> }, verdict: unknown }} entry - the run.
 * @returns {{ evidence: unknown, verdict: unknown }} the entry to store.
 */
export function formatCompactEntry(entry) {
  const checks = Object.fromEntries(
    Object.entries(entry.evidence.checks).map(([id, check]) => {
      const output = check["output"]
      const parsed =
        typeof output === "object" &&
        output !== null &&
        "success" in output &&
        output.success === true
      return [
        id,
        parsed && typeof check["stdout"] === "string"
          ? { ...check, stdout: OMITTED_STDOUT }
          : check,
      ]
    }),
  )
  return { ...entry, evidence: { ...entry.evidence, checks } }
}

/**
 * The newest entries that fit both limits, oldest first. The newest entry is always kept, even when it alone is
 * over the byte budget, so the log always holds the last run.
 * @param {readonly unknown[]} history - the log, oldest first, with the new run last.
 * @param {number} [maxEntries] - the most entries to keep.
 * @param {number} [maxBytes] - the most bytes the kept entries may take as written (compact JSON).
 * @returns {unknown[]} the entries to write.
 */
export function trimHistory(
  history,
  maxEntries = MAX_HISTORY_ENTRIES,
  maxBytes = DEFAULT_HISTORY_MAX_BYTES,
) {
  const kept = []
  let bytes = 0
  for (let index = history.length - 1; index >= 0 && kept.length < maxEntries; index -= 1) {
    const size = Buffer.byteLength(JSON.stringify(history[index]), "utf8")
    if (kept.length > 0 && bytes + size > maxBytes) break
    kept.unshift(history[index])
    bytes += size
  }
  return kept
}

/** How long `updateHistory` waits for another run's lock by default, in milliseconds. */
const LOCK_WAIT_MS = 30_000
const LOCK_POLL_MS = 25

/**
 * Whether a lock's holder has certainly ended. Only a lock this machine wrote is judged: a process id means nothing on
 * another machine, as on a shared folder, so a lock from one, or one naming no machine, is always waited for. A
 * recycled process id reads as running: that lock is waited for, then the run stops naming it (never broken).
 * @param {{ pid?: unknown, host?: unknown } | undefined} held - what the lock holds.
 * @returns {boolean} true only when the lock names this machine and its process is not running. A process another
 *   user owns counts as running (EPERM).
 */
function getIsHolderGone(held) {
  if (typeof held?.pid !== "number" || held.host !== hostname()) return false
  try {
    process.kill(held.pid, 0)
    return false
  } catch (error) {
    return !(error instanceof Error && "code" in error && error.code === "EPERM")
  }
}

/**
 * @param {string} lock - the lock file.
 * @returns {Promise<{ pid?: unknown, owner?: unknown } | undefined>} what the lock holds, or undefined when it is gone
 *   or unreadable.
 */
async function readLock(lock) {
  try {
    const parsed = JSON.parse(await readFile(lock, "utf8"))
    return typeof parsed === "object" && parsed !== null ? parsed : undefined
  } catch {
    return undefined
  }
}

/**
 * Takes the lock: creates it with O_EXCL (`wx`), so only one run holds it. A lock this machine wrote whose holder is
 * no longer running is removed and taken; one a running process holds is waited for, up to `waitMs`. Two waiters that both find a dead
 * holder can both take the lock (judgement: rare, and the log is then short one run, never torn, since every write
 * is a rename).
 * @param {string} lock - the lock file.
 * @param {string} owner - this run's own mark (not a secret), written into the lock.
 * @param {number} waitMs - how long to wait for a running holder.
 * @returns {Promise<void>} once the lock is this run's.
 * @throws {Error} naming the lock and its holder when it is still held after `waitMs`.
 */
async function takeLock(lock, owner, waitMs) {
  const deadline = Date.now() + waitMs
  for (;;) {
    try {
      await writeFile(lock, JSON.stringify({ pid: process.pid, host: hostname(), owner }), {
        flag: "wx",
      })
      return
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error
    }
    const held = await readLock(lock)
    const pid = typeof held?.pid === "number" ? held.pid : undefined
    if (getIsHolderGone(held)) {
      await rm(lock, { force: true })
      continue
    }
    if (Date.now() >= deadline) {
      throw new Error(
        `${path.basename(lock)} is held by process ${String(pid ?? "unknown")}: another run is writing ${path.basename(lock, ".lock")}. Wait for it, or delete ${lock} if no run is going.`,
      )
    }
    await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_MS))
  }
}

/**
 * Reads the log, applies `update` and writes the result, holding a lock so that two runs at once never lose an entry,
 * and writing through a temporary file renamed into place so that a reader never meets part of one. An unreadable
 * log is reset with a warning: it is a scratch log, and a run must still print its summary.
 * @param {object} input - what to update.
 * @param {string} input.file - the log, history.json.
 * @param {(history: unknown[]) => unknown[]} input.update - the new log from the current one.
 * @param {number} [input.waitMs] - how long to wait for another run's lock; 30 seconds by default.
 * @param {(line: string) => void} [input.warn] - where the reset warning goes; console.warn by default.
 * @returns {Promise<unknown[]>} the log as written.
 * @throws {Error} when another running process still holds the lock after `waitMs`, or the file cannot be written.
 */
export async function updateHistory({ file, update, waitMs = LOCK_WAIT_MS, warn = console.warn }) {
  const lock = `${file}.lock`
  const owner = randomBytes(8).toString("hex")
  await takeLock(lock, owner, waitMs)
  try {
    let history = []
    try {
      const parsed = JSON.parse(await readFile(file, "utf8"))
      if (!Array.isArray(parsed)) throw new Error("history.json must contain a JSON array.")
      history = parsed
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
        warn(
          `[run-contract] ${path.basename(file)} was unreadable (${error instanceof Error ? error.message : String(error)}); resetting it.`,
        )
      }
    }
    const next = update(history)
    const temporary = `${file}.${String(process.pid)}.${owner}.tmp`
    try {
      await writeFile(temporary, `${JSON.stringify(next)}\n`, { encoding: "utf8", flag: "wx" })
      await rename(temporary, file)
    } catch (error) {
      await rm(temporary, { force: true })
      throw error
    }
    return next
  } finally {
    await releaseLock(lock, owner)
  }
}

/**
 * Removes the lock only while it still holds this run's mark, so a lock another run took over is left alone.
 * @param {string} lock - the lock file.
 * @param {string} owner - this run's mark.
 * @returns {Promise<void>} once the lock is released or found to be another run's.
 */
async function releaseLock(lock, owner) {
  const held = await readLock(lock)
  if (held?.owner === owner) await rm(lock, { force: true })
}

/**
 * Appends one line to a log, such as runs.jsonl, holding the same lock as `updateHistory` (`<file>.lock`). An append
 * is one write on a local POSIX file, but not on Windows or a network mount, where two runs at once could tear a line;
 * the lock makes every platform behave the same.
 * @param {object} input - what to append.
 * @param {string} input.file - the log.
 * @param {string} input.line - the text, ending in a newline.
 * @param {number} [input.waitMs] - how long to wait for another run's lock; 30 seconds by default.
 * @returns {Promise<void>} once the line is written.
 * @throws {Error} when another running process still holds the lock after `waitMs`, or the file cannot be written.
 */
export async function appendLine({ file, line, waitMs = LOCK_WAIT_MS }) {
  const lock = `${file}.lock`
  const owner = randomBytes(8).toString("hex")
  await takeLock(lock, owner, waitMs)
  try {
    await appendFile(file, line, "utf8")
  } finally {
    await releaseLock(lock, owner)
  }
}
