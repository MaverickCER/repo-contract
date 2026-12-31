/**
 * One log file per check, written as a run goes. The check's raw output is written the moment its
 * evidence exists ({@link createEvidenceLogHandler}). The verdict is prepended to the same
 * file the moment its policy returns it ({@link createVerdictLogHandler}). The console
 * only has room for a verdict's reason. The log keeps everything the tool printed, with the part
 * worth reading first at the top. Pass the two hooks to `runRepoContract` as its `onEvidence` and
 * `onVerdict` options.
 *
 * A log is overwritten if it exists. Creating the evidence hook removes the logs of an earlier
 * run, so the folder only describes the run that just happened. A run holds the folder from `begin()` to
 * `flush()` with a `.lock` file. A second run that finds it held by a running process writes no logs and
 * says so once through `onProblem`, so two runs at once never mix their logs; a hold whose process has
 * ended is taken over. Neither hook ever throws or
 * changes what a run does: a disk problem is reported once through `onProblem` and the run
 * carries on. Writes happen in request order, in the background. `await` the store's `flush()`
 * before reading the logs or ending the process.
 * @packageDocumentation
 */
import {
  mkdir as mkdirFromFs,
  readdir as readdirFromFs,
  readFile as readFileFromFs,
  rm as rmFromFs,
} from "node:fs/promises"
import { randomBytes } from "node:crypto"
import path from "node:path"
import type { CheckEvidence, PolicyResult } from "../types.js"
import { createHolderText, getIsHolderGone } from "./lock-holder.js"
import { createExclusiveFile } from "./no-follow.js"
import { getOwnErrorCode } from "./read-if-present.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { parseOwnJson } from "../parsing/own-fields.js"
import { writeFileAtomically } from "./write-file-atomically.js"
import { getIsOneOf } from "../parsing/get-is-one-of.js"
import { getShownOutcome } from "../report/format-common.js"

/**
 * Which logs are kept: every check's, only the checks that did not pass, or none.
 * @beta
 */
export type RepoContractLogMode = "all" | "failing" | "off"

/**
 * The file operations the logs use; each defaults to its `node:fs/promises` counterpart. For
 * tests, or a non-`node:fs` environment.
 * @beta
 */
export interface RepoContractLogsFileSystem {
  /** Creates the folder, and any missing parents, if it does not exist. */
  readonly makeDirectory: (folder: string) => Promise<void>
  /** Lists the names of the entries in a folder. */
  readonly listEntries: (folder: string) => Promise<readonly string[]>
  /** Reads a file as text. */
  readonly readFile: (file: string) => Promise<string>
  /** Removes a file; a file that is already gone is not an error. */
  readonly removeFile: (file: string) => Promise<void>
  /** Writes (or overwrites) a file with the text. */
  readonly writeFile: (file: string, text: string) => Promise<void>
  /**
   * Creates a new file with the text, rejecting with code `EEXIST` when anything is already at the path. The store
   * holds the folder with it, from `begin()` to `flush()`, so two runs never mix their logs. Without it, a custom
   * `fs` writes with no hold.
   */
  readonly createExclusiveFile?: (file: string, text: string) => Promise<void>
}

/**
 * Where and how logs are written.
 * @beta
 */
export interface RepoContractLogsOptions {
  /**
   * The repository root the folder is resolved against. Defaults to the current working directory.
   * @defaultValue the current working directory
   */
  readonly cwd?: string
  /**
   * The folder, relative to `cwd`. Defaults to `reports/contract/logs`.
   * @defaultValue `"reports/contract/logs"`
   */
  readonly directory?: string
  /**
   * Which logs to keep. Defaults to `"failing"`: a log for a check that passed is removed once its verdict is known.
   * @defaultValue `"failing"`
   */
  readonly mode?: RepoContractLogMode
  /**
   * Told once, with the reason, the first time a log cannot be written. Defaults to ignoring it.
   * @defaultValue `undefined` (problems are ignored)
   */
  readonly onProblem?: (message: string) => void
  /**
   * Overrides how files are read and written. A store with its own file operations is not shared with other hooks: wire its `saveEvidence` and `insertVerdict` yourself.
   * Defaults to Node's `node:fs/promises` for every operation, in a store shared by every hook that writes to the same folder.
   * A key that is not one of the five file operations is refused with a `TypeError`, so a misspelled or 0.16 name
   * (`mkdir`, `readdir`, `rm`) never falls back to the real disk.
   * @defaultValue `node:fs/promises`, in a store shared by every hook on the same folder
   */
  readonly fs?: Partial<RepoContractLogsFileSystem>
}

/**
 * Where the log of a check lives, and what is written to it. No function throws.
 * @beta
 */
export interface RepoContractLogs {
  /** The folder the logs are in, relative to the repository root. */
  readonly directory: string
  /** Removes the `.log` files of an earlier run and starts empty. */
  readonly begin: () => void
  /** Writes (or overwrites) a check's log with its evidence. */
  readonly saveEvidence: (checkId: string, evidence: CheckEvidence) => void
  /**
   * Puts a verdict at the top of a check's log, replacing one already there. With the `"failing"` mode, a passing
   * check's log is removed instead.
   * @param options - The arguments, as one object.
   * @param options.checkId - the check.
   * @param options.label - what to call the result, for example `FAIL (advisory)`.
   * @param options.rationale - the verdict's whole reason.
   * @param options.passed - whether the check passed.
   */
  readonly insertVerdict: (options: {
    readonly checkId: string
    readonly label: string
    readonly rationale: string
    readonly passed: boolean
  }) => void
  /**
   * Whether a log for a check has been written this run.
   * @param checkId - the check.
   * @returns `true` when its log exists.
   */
  readonly getHasLogs: (checkId: string) => boolean
  /**
   * How many logs exist this run.
   * @returns the count.
   */
  readonly count: () => number
  /**
   * Waits for every write asked for so far.
   * @returns a promise that settles once they have finished; it never rejects.
   */
  readonly flush: () => Promise<void>
}

/**
 * The default folder, relative to the repository root.
 * @beta
 * @example
 * ```ts
 * import { REPO_CONTRACT_LOG_DIRECTORY } from "repo-contract/helpers"
 *
 * console.log(`Logs are in ${REPO_CONTRACT_LOG_DIRECTORY}`)
 * ```
 */
export const REPO_CONTRACT_LOG_DIRECTORY = path.join("reports", "contract", "logs")

/**
 * Starts the part of a log that is the check's evidence, so the verdict above it can be rewritten alone.
 * @beta
 * @example
 * ```ts
 * import { REPO_CONTRACT_LOG_EVIDENCE_MARKER } from "repo-contract/helpers"
 *
 * // Everything from the marker on is the check's evidence; what is above it is the verdict.
 * const evidenceAt = (log: string): number => log.indexOf(REPO_CONTRACT_LOG_EVIDENCE_MARKER)
 * ```
 */
export const REPO_CONTRACT_LOG_EVIDENCE_MARKER = "=== evidence ==="

const quote = (argument: string): string =>
  /^[\w./:=@%+-]+$/.test(argument) ? argument : JSON.stringify(argument)

const orNothing = (text: string): string => {
  const trimmed = text.trimEnd()
  return trimmed === "" ? "(nothing)" : trimmed
}

/**
 * @param checkId - the check.
 * @param evidence - what its process did.
 * @returns the evidence section of a log.
 */
function renderEvidence(checkId: string, evidence: CheckEvidence): string {
  const ended =
    evidence.status === "completed"
      ? `completed (exit code ${String(evidence.exitCode)})`
      : evidence.signal === null
        ? evidence.status
        : `${evidence.status} (${evidence.signal})`
  return [
    REPO_CONTRACT_LOG_EVIDENCE_MARKER,
    `Check: ${checkId}`,
    `Command: ${[evidence.command, ...evidence.args].map(quote).join(" ")}`,
    `Ended: ${ended}`,
    ...(evidence.spawnError === undefined ? [] : [`Could not start: ${evidence.spawnError}`]),
    `Started: ${evidence.startedAt}`,
    `Duration: ${String(evidence.durationMs)} ms`,
    "",
    "--- stdout ---",
    orNothing(evidence.stdout),
    "",
    "--- stderr ---",
    orNothing(evidence.stderr),
    "",
  ].join("\n")
}

// One store per folder and mode, so the two hooks, created apart, share what has been written.
const stores = new Map<string, RepoContractLogs>()

// The file operations `fs` may override, and the 0.16 names of the renamed ones. The defaults are spread under
// `fs`, so a key outside this list would be ignored and the default would touch the real disk instead.
const FILE_OPERATIONS: readonly (keyof RepoContractLogsFileSystem)[] = [
  "makeDirectory",
  "listEntries",
  "readFile",
  "removeFile",
  "writeFile",
  "createExclusiveFile",
]
const RENAMED_FILE_OPERATIONS: Readonly<Record<string, keyof RepoContractLogsFileSystem>> = {
  mkdir: "makeDirectory",
  readdir: "listEntries",
  rm: "removeFile",
}

/**
 * Refuses an `fs` key that is not a file operation, naming the current name for a renamed one.
 * @param fileSystem - the caller's `fs` option.
 * @throws {TypeError} when `fileSystem` has a key outside {@link FILE_OPERATIONS}.
 */
function assertFileOperations(fileSystem: object): void {
  for (const key of Object.keys(fileSystem)) {
    if (getIsOneOf(FILE_OPERATIONS, key)) continue
    const renamed = Object.hasOwn(RENAMED_FILE_OPERATIONS, key)
      ? RENAMED_FILE_OPERATIONS[key]
      : undefined
    if (renamed !== undefined) {
      throw new TypeError(
        `createRepoContractLogs takes no "${key}" file operation; it is now "${renamed}"`,
      )
    }
    throw new TypeError(
      `createRepoContractLogs takes no "${key}" file operation; fs takes ${FILE_OPERATIONS.join(", ")}`,
    )
  }
}

/**
 * @param fs - The store's file operations.
 * @param lock - The hold file.
 * @returns What the hold says, or undefined when it is gone or unreadable.
 */
async function readLogLock(
  fs: RepoContractLogsFileSystem,
  lock: string,
): Promise<{ readonly pid: unknown; readonly host: unknown; readonly owner: unknown } | undefined> {
  try {
    const parsed = parseOwnJson(await fs.readFile(lock))
    if (getIsObject(parsed)) return { pid: parsed.pid, host: parsed.host, owner: parsed.owner }
  } catch {
    // Gone, or not JSON: the same as a hold that says nothing.
  }
  return undefined
}

/**
 * Takes the folder for this run: creates the hold with `createExclusiveFile`, or finds it already this run's. A hold
 * this machine wrote whose process has ended is removed and taken ({@link getIsHolderGone}).
 * @param fs - The store's file operations.
 * @param lock - The hold file.
 * @param owner - This store's own mark (not a secret).
 * @returns Undefined when this run holds the folder (or `fs` cannot hold it), or the pid of the running process
 *   that does.
 */
async function takeLogLock(
  fs: RepoContractLogsFileSystem,
  lock: string,
  owner: string,
): Promise<number | string | undefined> {
  const create = fs.createExclusiveFile
  if (create === undefined) return undefined
  // Who holds the folder, or nothing once a hold no one stands behind has been removed.
  const holdOnce = async (): Promise<{ readonly holder?: number | string } | undefined> => {
    try {
      await create(lock, createHolderText(owner))
      return {}
    } catch (error) {
      if (getOwnErrorCode(error) !== "EEXIST") throw error
    }
    const held = await readLogLock(fs, lock)
    if (held?.owner === owner) return {}
    // An unreadable hold, or one gone since the create failed, is retried; one whose holder may still run is kept.
    if (held !== undefined && !getIsHolderGone(held)) {
      return { holder: typeof held.pid === "number" ? held.pid : "unknown" }
    }
    await fs.removeFile(lock)
    return undefined
  }
  const answer = (await holdOnce()) ?? (await holdOnce())
  return answer === undefined ? "unknown" : answer.holder
}

/**
 * Gives the folder back, only when the hold is still this run's.
 * @param fs - The store's file operations.
 * @param lock - The hold file.
 * @param owner - This store's own mark.
 * @returns Resolves once the hold is gone, or left to the run that owns it.
 */
async function releaseLogLock(
  fs: RepoContractLogsFileSystem,
  lock: string,
  owner: string,
): Promise<void> {
  if (fs.createExclusiveFile === undefined) return
  const held = await readLogLock(fs, lock)
  if (held?.owner === owner) await fs.removeFile(lock)
}

/**
 * The logs for one folder. The same options give the same logs, so a hook created here and another created
 * elsewhere agree on which files exist.
 * @param options - where and how to write.
 * @returns the log store.
 * @example
 * ```ts
 * import { createRepoContractLogs } from "repo-contract/helpers"
 *
 * const logs = createRepoContractLogs({ mode: "all", onProblem: (message) => console.warn(message) })
 * logs.begin()
 * ```
 * @beta
 * @remarks
 * Throws only when `fs` has a key that is not a file operation, such as the 0.16 name `mkdir`; what it returns
 * never throws. A write that fails is passed once to `onProblem`.
 * @throws {TypeError} when `options.fs` has a key other than `makeDirectory`, `listEntries`, `readFile`,
 * `removeFile` or `writeFile`; for `mkdir`, `readdir` and `rm` the message names the new name.
 */
export function createRepoContractLogs(options: RepoContractLogsOptions = {}): RepoContractLogs {
  const directory = options.directory ?? REPO_CONTRACT_LOG_DIRECTORY
  const mode = options.mode ?? "failing"
  const folder = path.resolve(options.cwd ?? process.cwd(), directory)
  const key = `${folder}\0${mode}`
  if (options.fs !== undefined) assertFileOperations(options.fs)
  const existing = options.fs === undefined ? stores.get(key) : undefined
  if (existing !== undefined) return existing
  const fs: RepoContractLogsFileSystem = {
    makeDirectory: async (target) => {
      await mkdirFromFs(target, { recursive: true })
    },
    listEntries: (target) => readdirFromFs(target),
    readFile: (target) => readFileFromFs(target).then((buffer) => buffer.toString()),
    removeFile: (target) => rmFromFs(target, { force: true }),
    writeFile: (target, text) => writeFileAtomically(target, text),
    createExclusiveFile: (target, text) => createExclusiveFile(target, text),
    ...options.fs,
  }
  if (options.fs !== undefined && !Object.hasOwn(options.fs, "createExclusiveFile")) {
    Reflect.deleteProperty(fs, "createExclusiveFile")
  }
  const lock = path.join(folder, ".lock")
  const owner = randomBytes(8).toString("hex")
  let blocked = false

  const written = new Set<string>()
  let reported = false
  // Writes run one after another in request order. A verdict then always lands on the log it
  // belongs to, whichever hook asked first.
  let queue: Promise<void> = Promise.resolve()
  const tell = (problem: string): void => {
    options.onProblem?.(problem)
  }
  const enqueue = (action: () => Promise<void>): void => {
    queue = queue.then(action).catch((error: unknown) => {
      if (reported) return
      reported = true
      tell(`could not write a log: ${error instanceof Error ? error.message : String(error)}`)
    })
  }
  // A check id is a key in the caller's config, so it is encoded into one file name. A separator
  // or `..` in it can never reach outside the folder or create a nested path.
  const file = (checkId: string): string => path.join(folder, `${encodeURIComponent(checkId)}.log`)

  const store: RepoContractLogs = {
    directory,
    begin: () => {
      written.clear()
      reported = false
      blocked = false
      if (mode === "off") return
      enqueue(async () => {
        await fs.makeDirectory(folder)
        const holder = await takeLogLock(fs, lock, owner)
        if (holder !== undefined) {
          blocked = true
          tell(
            `another run (process ${String(holder)}) is writing logs in ${folder}; this run writes none, so the two never mix`,
          )
          return
        }
        for (const name of await fs.listEntries(folder)) {
          if (name.endsWith(".log")) await fs.removeFile(path.join(folder, name))
        }
      })
    },
    saveEvidence: (checkId, evidence) => {
      if (mode === "off") return
      written.add(checkId)
      enqueue(async () => {
        if (blocked) {
          written.delete(checkId)
          return
        }
        await fs.makeDirectory(folder)
        await fs.writeFile(file(checkId), renderEvidence(checkId, evidence))
      })
    },
    insertVerdict: ({ checkId, label, rationale, passed }) => {
      // In off mode nothing is ever written, so `written` is empty and this also covers it.
      if (!written.has(checkId)) return
      if (mode === "failing" && passed) {
        written.delete(checkId)
        enqueue(async () => {
          if (!blocked) await fs.removeFile(file(checkId))
        })
        return
      }
      enqueue(async () => {
        if (blocked) return
        const current = await fs.readFile(file(checkId))
        const markedAt = current.indexOf(REPO_CONTRACT_LOG_EVIDENCE_MARKER)
        const evidence = markedAt === -1 ? current : current.slice(markedAt)
        await fs.writeFile(
          file(checkId),
          `Verdict: ${label}\n\n${rationale.trimEnd()}\n\n${evidence}`,
        )
      })
    },
    getHasLogs: (checkId) => written.has(checkId),
    count: () => written.size,
    flush: () => {
      enqueue(() => releaseLogLock(fs, lock, owner))
      return queue
    },
  }
  if (options.fs === undefined) stores.set(key, store)
  return store
}

/**
 * The `onEvidence` hook that saves each check's raw output to its log. Creating it removes the logs of an
 * earlier run.
 * @param options - where and how to write.
 * @returns the hook to pass as `onEvidence`.
 * @example
 * ```ts
 * import { spawn } from "node:child_process"
 * import { defineRepoContract, runRepoContract } from "repo-contract"
 * import { createEvidenceLogHandler, createVerdictLogHandler } from "repo-contract/helpers"
 * import { createTypecheckCheck } from "repo-contract/presets"
 *
 * const contract = defineRepoContract({ spawn, env: process.env, checks: { typecheck: createTypecheckCheck() } })
 * await runRepoContract(contract, {
 *   onEvidence: createEvidenceLogHandler(),
 *   onVerdict: createVerdictLogHandler(),
 * })
 * ```
 * @beta
 * @remarks
 * Throws only when `fs` has a key that is not a file operation, such as the 0.16 name `mkdir`; what it returns
 * never throws. A write that fails is passed once to `onProblem`.
 * @throws {TypeError} when `options.fs` has a key other than `makeDirectory`, `listEntries`, `readFile`,
 * `removeFile` or `writeFile`; for `mkdir`, `readdir` and `rm` the message names the new name.
 */
export function createEvidenceLogHandler(
  options: RepoContractLogsOptions = {},
): (checkId: string, evidence: CheckEvidence) => void {
  const logs = createRepoContractLogs(options)
  logs.begin()
  return (checkId, evidence) => {
    logs.saveEvidence(checkId, evidence)
  }
}

/**
 * The `onVerdict` hook that puts each check's verdict at the top of its log. With the default `"failing"` mode, the
 * log of a check that passed is removed.
 * @param options - where and how to write; the same options as {@link createEvidenceLogHandler}.
 * @returns the hook to pass as `onVerdict`.
 * @example
 * ```ts
 * import { spawn } from "node:child_process"
 * import { defineRepoContract, runRepoContract } from "repo-contract"
 * import { createEvidenceLogHandler, createVerdictLogHandler } from "repo-contract/helpers"
 * import { createTypecheckCheck } from "repo-contract/presets"
 *
 * const contract = defineRepoContract({ spawn, env: process.env, checks: { typecheck: createTypecheckCheck() } })
 * const options = { directory: "reports/logs" }
 * await runRepoContract(contract, {
 *   onEvidence: createEvidenceLogHandler(options),
 *   onVerdict: createVerdictLogHandler(options),
 * })
 * ```
 * @beta
 * @remarks
 * Throws only when `fs` has a key that is not a file operation, such as the 0.16 name `mkdir`; what it returns
 * never throws. A write that fails is passed once to `onProblem`.
 * @throws {TypeError} when `options.fs` has a key other than `makeDirectory`, `listEntries`, `readFile`,
 * `removeFile` or `writeFile`; for `mkdir`, `readdir` and `rm` the message names the new name.
 */
export function createVerdictLogHandler(
  options: RepoContractLogsOptions = {},
): (checkId: string, result: PolicyResult) => void {
  const logs = createRepoContractLogs(options)
  return (checkId, result) => {
    logs.insertVerdict({
      checkId,
      label: getShownOutcome(result).toUpperCase(),
      rationale: result.rationale,
      passed: result.outcome === "pass",
    })
  }
}
