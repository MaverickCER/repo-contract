// `repo-contract mutation plan|run`: plan a sharded mutation run, or run Stryker and print the
// report the `createMutationCheck()` preset judges. Starting processes is injected (`stryker` and `git`),
// because only bin/repo-contract.mjs may reach a process spawner. This file reads and writes files
// itself. Data goes to stdout and Stryker's own output to stderr. `plan` exits 0 or 1. `run` exits
// with Stryker's code, 0 for a reused, adopted or empty run, and 1 when the run could not start.
// A usage error exits 2.
//
// Every run is cold. A result Stryker carries over from an incremental file may come from other
// code, another concurrency or a loaded machine. A local gate would then pass what CI fails. So
// the incremental file and the previous report are deleted first, and Stryker gets `--force`.
//
// The run deletes Stryker's `tempDirName`, incremental file and report before it starts, and the
// `tempDirName` again after. It refuses any of them that resolves outside the project, symbolic links
// included. Stryker runs with one Vitest worker: a `VITEST_MAX_WORKERS` above 1 is overridden, and
// the run says so.
//
// This file parses the arguments and runs the steps. mutation-plan.mjs reads the config and plans
// shards, mutation-adopt.mjs judges a report made elsewhere, and mutation-cache.mjs keys the cache.

import {
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { checkDirectory, commandDirectory } from "./cli-options.mjs"
import { ownErrorCode, getHasPath } from "./fs-present.mjs"
import { CACHE_CHECK, CACHE_DIRECTORY, cacheInputs, isClean } from "./mutation-cache.mjs"
import { adoptionProblem, mutantFreeFiles, STATUSES } from "./mutation-adopt.mjs"
import { loadStrykerConfig, runPlan, sized, targetsOf } from "./mutation-plan.mjs"
import {
  ancestorsOf,
  ensureStrykerVitest5Compat,
  isStrictlyInside,
} from "./stryker-vitest5-compat.mjs"

export const MUTATION_USAGE = `Usage: repo-contract mutation <plan|run> [options]

Plans a sharded mutation run, or runs Stryker for the mutation check. A run is always cold: it
deletes Stryker's incremental file and passes --force, so every mutant is tested again.

  repo-contract mutation plan [--config <file>] [--json] [-C <dir>]
  repo-contract mutation run [--json] [--shard <i>/<n> [--shard-timings <report>]]
                             [--mutate <file>[,<file>...]] [--report <file>] [--config <file>]
                             [--cache read-write|read-only|off] [--confirm-timeouts <n>]
                             [--no-patch-vitest-runner] [-C <dir>]

plan prints how many shards the Stryker config's mutate set needs: one per 64 KiB of source.

run options:
  --shard <i>/<n>          Mutate slice i of n, cut by file size as 'plan' cuts it
  --shard-timings <report> Cut the slices by the time each file's mutants took in this Stryker
                           report instead, such as the merged report of the last full run. A file
                           it does not hold weighs its size at the measured files' time per byte.
                           Every shard must name the same report
  --mutate <files>         Mutate only these files; --mutate= mutates nothing and passes
  --report <file>          Judge this report and mutate nothing, after checking that it was
                           made from this checkout's plan (a merged sharded run)
  --cache <mode>           Reuse a clean run while nothing it depends on has changed
                           (default: off; the cache lives in .repo-contract/cache)
  --confirm-timeouts <n>   Re-run at most n timed-out mutants alone before a timeout counts
                           (default: 5; more timeouts than n are left as they are)
  --no-patch-vitest-runner Leave node_modules/@stryker-mutator/vitest-runner as installed. By
                           default, on Vitest 5 a runner inside the project without the
                           stryker-js#6210 fix gets its test-name separator patched, or every
                           mutant runs 0 tests. One outside the project is never patched

Common options:
  --config <file>  The Stryker config (default: the first stryker.config.* or stryker.conf.*)
  --json           Print a machine-readable report (schemaVersion 1)
  -C <dir>         Run as if started in <dir>
  -h, --help       Show this help
  -V, --version    Print the version

Exit status: plan 0, or 1 when the config cannot be read or selects no file. run: Stryker's exit
code when it ran; 0 when it reused, adopted or had nothing to mutate; 1 when it could not run.
2 for a usage error.`

const CACHE_MODES = new Set(["read-write", "read-only", "off"])

/** The command each install problem names as its fix. */
const STRYKER_INSTALL = "npm install --save-dev @stryker-mutator/core"

/**
 * Finds the project's own Stryker binary, the way npm would put it on `PATH`, so `mutation run`
 * works when called without `npx` or an npm script.
 * @param {string} cwd - the project root.
 * @returns {{ ok: true, file: string } | { ok: false, error: string }} the binary, or the problem
 *   and its fix.
 */
export function resolveStrykerBin(cwd) {
  const reinstall = `Reinstall it: ${STRYKER_INSTALL}`
  const broken = (/** @type {unknown} */ error) =>
    `The installed @stryker-mutator/core has a package.json that cannot be read (${String(error)}). ${reinstall}`
  let manifestFile
  try {
    manifestFile = createRequire(path.join(cwd, "package.json")).resolve(
      "@stryker-mutator/core/package.json",
    )
  } catch (error) {
    // Node's resolver reads the package's manifest itself and refuses one that is not JSON. Newer versions refuse
    // one they may not read with the same code, so the reason is Node's own.
    if (ownErrorCode(error) === "ERR_INVALID_PACKAGE_CONFIG") {
      return { ok: false, error: broken(error) }
    }
    return {
      ok: false,
      error: `@stryker-mutator/core is not installed in ${cwd}. Install it as a development dependency: ${STRYKER_INSTALL}`,
    }
  }
  const root = path.dirname(manifestFile)
  let bin
  try {
    bin = JSON.parse(String(readFileSync(manifestFile))).bin
  } catch (error) {
    return { ok: false, error: broken(error) }
  }
  // Object() turns a missing or null bin into an empty object, so only an own entry counts.
  const listed = Object.hasOwn(Object(bin), "stryker") ? bin.stryker : undefined
  const named = typeof bin === "string" ? bin : listed
  const file = typeof named === "string" ? path.resolve(root, named) : undefined
  if (file === undefined || path.relative(root, file).startsWith("..")) {
    return {
      ok: false,
      error: `The installed @stryker-mutator/core names no stryker binary inside itself. ${reinstall}`,
    }
  }
  if (!getHasPath(file)) {
    return { ok: false, error: `The installed @stryker-mutator/core has no ${file}. ${reinstall}` }
  }
  return { ok: true, file }
}

/** How much of the end of Stryker's output {@link startStryker} keeps, in characters. */
const OUTPUT_TAIL_CHARACTERS = 4_000

/**
 * Starts the project's own Stryker with this Node and no shell, so no argument is re-split and
 * `PATH` does not matter. When not quiet, its stdout and stderr are forwarded as they arrive and the
 * end of them is kept, so a run that writes no report can say why wherever its stderr goes (a
 * contract runner keeps a check's stderr in its own log, not on the terminal).
 * @param {readonly string[]} args - Stryker's arguments.
 * @param {{ cwd: string, quiet: boolean, env?: Record<string, string> }} options - where and how.
 * @param {{ spawn: Function, env: Record<string, string | undefined> }} host - how to start a process, and the
 *   environment it gets under `options.env`. Handed in, because only bin/repo-contract.mjs may reach either.
 * @param {(text: string) => void} [forward] - where its output goes when not quiet; stderr by default.
 * @returns {Promise<{ exitCode: number | null, output?: string, error?: string }>} how it ended, with
 *   the last {@link OUTPUT_TAIL_CHARACTERS} characters of its output when not quiet, or why it could not start.
 */
export function startStryker(
  args,
  { cwd, quiet, env },
  host,
  forward = (text) => process.stderr.write(text),
) {
  const resolved = resolveStrykerBin(cwd)
  if (!resolved.ok) return Promise.resolve({ exitCode: null, error: resolved.error })
  return new Promise((resolve) => {
    const sink = quiet ? "ignore" : "pipe"
    const child = host.spawn(process.execPath, [resolved.file, ...args], {
      cwd,
      env: env === undefined ? host.env : { ...host.env, ...env },
      shell: false,
      stdio: ["ignore", sink, sink],
    })
    let output = ""
    const keep = (chunk) => {
      const text = String(chunk)
      forward(text)
      output = (output + text).slice(-OUTPUT_TAIL_CHARACTERS)
    }
    if (!quiet) {
      child.stdout?.on("data", keep)
      child.stderr?.on("data", keep)
    }
    child.on("error", (error) => resolve({ exitCode: null, error: error.message }))
    child.on("close", (exitCode) => resolve(quiet ? { exitCode } : { exitCode, output }))
  })
}

/** What a re-run says about a timed-out mutant it caught. */
export const CAUGHT_ALONE = "timed out in the full run and was caught when run alone"

const SHARD = /^([1-9]\d*)\/([1-9]\d*)$/

const NO_PATCH = "--no-patch-vitest-runner"

const VALUE_OPTIONS = {
  plan: new Set(["--config", "-C"]),
  run: new Set([
    "--shard",
    "--shard-timings",
    "--mutate",
    "--report",
    "--config",
    "--cache",
    "--confirm-timeouts",
    "-C",
  ]),
}

/**
 * Checks one option's value and stores it.
 * @param {Record<string, unknown>} options - The options so far; changed in place.
 * @param {string} name - The option.
 * @param {string} value - Its value.
 * @returns {string | undefined} A usage error, or `undefined`.
 */
function setOption(options, name, value) {
  if (name === "--shard") {
    const match = SHARD.exec(value)
    if (match === null || Number(match[1]) > Number(match[2])) {
      return "option '--shard' needs <index>/<total> with 1 <= index <= total"
    }
    options.shard = value
  } else if (name === "--shard-timings") {
    options.shardTimings = value
  } else if (name === "--mutate") {
    options.mutate = value === "" ? [] : value.split(",")
  } else if (name === "--cache") {
    if (!CACHE_MODES.has(value)) return "option '--cache' needs read-write, read-only or off"
    options.cache = value
  } else if (name === "--confirm-timeouts") {
    if (!/^\d+$/.test(value)) return "option '--confirm-timeouts' needs a whole number"
    options.confirmTimeouts = Number(value)
  } else if (name === "-C") {
    options.cwd = value
  } else {
    options[name.slice(2)] = value
  }
  return undefined
}

/**
 * Parses the arguments after `mutation`.
 * @param {readonly string[]} argv - The arguments.
 * @returns {object} `help`, `version`, a usage `error`, or the subcommand and its options.
 */
export function parseMutationArgs(argv) {
  if (argv.some((arg) => arg === "--help" || arg === "-h")) return { kind: "help" }
  if (argv.some((arg) => arg === "--version" || arg === "-V")) return { kind: "version" }
  const [kind, ...rest] = argv
  if (kind === undefined) return { kind: "error", message: "a subcommand is required: plan or run" }
  if (kind !== "plan" && kind !== "run") {
    return { kind: "error", message: `unknown subcommand '${kind}': use plan or run` }
  }
  const options =
    kind === "plan"
      ? { json: false }
      : { json: false, cache: "off", confirmTimeouts: 5, patchVitestRunner: true }
  // A `for...of` over the entries cannot loop forever, whatever the body does to its position.
  let valueTaken = false
  for (const [index, arg] of rest.entries()) {
    if (valueTaken) {
      valueTaken = false
      continue
    }
    const equals = arg.startsWith("--") ? arg.indexOf("=") : -1
    const name = equals === -1 ? arg : arg.slice(0, equals)
    if (name === "--json") {
      if (equals !== -1) return { kind: "error", message: "option '--json' does not take a value" }
      options.json = true
      continue
    }
    if (name === NO_PATCH && kind === "run") {
      if (equals !== -1)
        return { kind: "error", message: `option '${NO_PATCH}' does not take a value` }
      options.patchVitestRunner = false
      continue
    }
    if (!VALUE_OPTIONS[kind].has(name)) {
      return {
        kind: "error",
        message: arg.startsWith("-") ? `unknown option '${arg}'` : `unexpected argument '${arg}'`,
      }
    }
    const value = equals === -1 ? rest[index + 1] : arg.slice(equals + 1)
    // Only `--mutate=` may be empty: it is how an empty list is written.
    const emptyAllowed = name === "--mutate" && equals !== -1
    if (value === undefined || (value === "" && !emptyAllowed) || value.startsWith("-")) {
      return { kind: "error", message: `option '${name}' needs a value` }
    }
    valueTaken = equals === -1
    const problem = setOption(options, name, value)
    if (problem !== undefined) return { kind: "error", message: problem }
  }
  if (options.report !== undefined && options.shard !== undefined) {
    return { kind: "error", message: "options '--report' and '--shard' cannot be used together" }
  }
  if (options.shardTimings !== undefined && options.shard === undefined) {
    return { kind: "error", message: "option '--shard-timings' needs '--shard'" }
  }
  return { kind, options }
}

/**
 * Each mutated file's weight for cutting shards by measured cost. A file the report measured weighs
 * its time. A file it did not measure, such as one added since, weighs its size at the measured
 * files' rate: their total time over their total bytes. With no measured bytes there is no rate, so
 * an unmeasured file is left out and planShards gives it the measured files' mean.
 * @param {readonly { path: string, bytes: number }[]} sizes - Each target with its file's size.
 * @param {Readonly<Record<string, number>>} timingsMs - Milliseconds per file, from getFileTimingsMs.
 * @returns {Record<string, number>} Milliseconds per target, measured or estimated.
 */
export function getShardWeightsMs(sizes, timingsMs) {
  const measured = sizes.filter(({ path: file }) => Object.hasOwn(timingsMs, file))
  const weights = Object.create(null)
  for (const { path: file } of measured) weights[file] = timingsMs[file]
  const measuredBytes = measured.reduce((total, { bytes }) => total + bytes, 0)
  if (measuredBytes === 0) return weights
  const measuredMs = measured.reduce((total, { path: file }) => total + timingsMs[file], 0)
  for (const { path: file, bytes } of sizes) {
    if (!Object.hasOwn(weights, file)) weights[file] = (bytes * measuredMs) / measuredBytes
  }
  return weights
}

/**
 * The time each file's mutants took in a Stryker report, for cutting shards by measured cost.
 * @param {unknown} report - A parsed Stryker JSON report.
 * @returns {Record<string, number> | undefined} Milliseconds per file, summed over its mutants'
 *   `duration` (a mutant without one, such as an ignored mutant, adds nothing), for each file with
 *   a mutant list; `undefined` when the report holds no `files` object.
 */
export function getFileTimingsMs(report) {
  const files = report?.files
  if (typeof files !== "object" || files === null || Array.isArray(files)) return undefined
  const timings = Object.create(null)
  for (const [file, entry] of Object.entries(files)) {
    const mutants = entry?.mutants
    // A file with no mutant list was not measured, so it is left out and getShardWeightsMs estimates it.
    if (!Array.isArray(mutants)) continue
    timings[file] = mutants.reduce(
      (total, mutant) => (Number.isFinite(mutant?.duration) ? total + mutant.duration : total),
      0,
    )
  }
  return timings
}

/**
 * @param {string} file - A report.
 * @returns {any} The parsed report, or `undefined` when it is missing or not JSON.
 */
function readReport(file) {
  try {
    return JSON.parse(String(readFileSync(file)))
  } catch {
    // A missing or unparsable report reads as no report.
  }
  return undefined
}

/**
 * @param {any} mutant - A timed-out mutant of the full run, which has a location.
 * @param {any} other - A mutant of a re-run.
 * @returns {boolean} Whether they are the same mutation of the same code.
 */
function sameMutant(mutant, other) {
  const { mutatorName, replacement, location } = other ?? {}
  return (
    mutant.mutatorName === mutatorName &&
    mutant.replacement === replacement &&
    mutant.location.start.line === location?.start?.line &&
    // Equal lines mean the re-run's mutant has a start.
    mutant.location.start.column === location.start.column
  )
}

/** How many survivors that ran no tests the warning names before it counts the rest. */
const UNTESTED_NAMED = 10

/**
 * Names on stderr each Survived mutant whose report says it ran no tests (`testsCompleted: 0`). Such a survivor
 * says more about the test runner than the tests: extra Vitest workers once made every mutant run none. A report
 * without the count says nothing.
 * @param {Record<string, any>} input - The command's input: `stderr`.
 * @param {unknown} report - The parsed Stryker report.
 */
function warnUntested(input, report) {
  const untested = Object.entries(report?.files ?? {}).flatMap(([file, entry]) => {
    const mutants = entry?.mutants
    if (!Array.isArray(mutants)) return []
    return mutants
      .filter((mutant) => mutant?.status === "Survived" && mutant.testsCompleted === 0)
      .map((mutant) => {
        const start = mutant.location?.start
        return start === undefined ? file : `${file}:${String(start.line)}:${String(start.column)}`
      })
  })
  if (untested.length === 0) return
  const named = untested.slice(0, UNTESTED_NAMED).join(", ")
  const rest = untested.length - UNTESTED_NAMED
  input.stderr(
    `[mutation] ${String(untested.length)} survived mutant(s) ran no tests, so the test runner may have failed rather than the tests: ${named}${rest > 0 ? ` and ${String(rest)} more` : ""}. Run them again alone with VITEST_MAX_WORKERS unset or 1 before counting them.\n`,
  )
}

/**
 * The environment Stryker gets on top of this process's own: one Vitest worker whenever
 * `VITEST_MAX_WORKERS` asks for any other number. With more than one, Stryker's Vitest runner can run
 * no tests for a mutant and record it as survived. Vitest reads the variable with `parseInt`, so the
 * same reading decides here, and an empty value is unset.
 * @param {Record<string, any>} input - The command's input: `env` and `stderr`.
 * @returns {Record<string, string> | undefined} `{ VITEST_MAX_WORKERS: "1" }`, or nothing to change.
 */
function workerEnv(input) {
  const workers = input.env?.VITEST_MAX_WORKERS
  if (!workers || Number.parseInt(workers, 10) === 1) return undefined
  input.stderr(
    `[mutation] VITEST_MAX_WORKERS is ${JSON.stringify(workers)}: Stryker runs with 1 Vitest worker. With more, Stryker's Vitest runner can run no tests for a mutant and record it as survived.\n`,
  )
  return { VITEST_MAX_WORKERS: "1" }
}

/**
 * Runs each timed-out mutant again, alone, at concurrency 1. A machine that swaps or pauses can
 * stall one test run for minutes, and Stryker then reports that mutant as a timeout; alone, it is
 * caught. One that times out again stays a timeout. More than `limit` timeouts is a broken run,
 * and it is left as it is.
 * @param {object} run - What the re-runs need.
 * @param {string} run.cwd - The project.
 * @param {string} run.reportFile - Where Stryker writes its report.
 * @param {string} run.config - The config file.
 * @param {number} run.limit - The most timeouts to re-run.
 * @param {(args: string[], options: object) => Promise<{ exitCode: number | null }>} run.stryker - Runs Stryker.
 * @returns {Promise<{ rerun: number, caught: number }>} How many were re-run and caught.
 */
async function confirmTimeouts({ cwd, reportFile, config, limit, stryker, env }) {
  const report = readReport(reportFile)
  const timedOut = Object.entries(report?.files ?? {})
    .filter(([, entry]) => Array.isArray(entry?.mutants))
    .flatMap(([file, entry]) =>
      entry.mutants
        .filter((mutant) => mutant?.status === "Timeout" && mutant.location?.start !== undefined)
        .map((mutant) => ({ file, mutant })),
    )
  if (timedOut.length === 0 || timedOut.length > limit) return { rerun: 0, caught: 0 }
  let caught = 0
  for (const { file, mutant } of timedOut) {
    rmSync(reportFile, { force: true })
    const range = `${file}:${String(mutant.location.start.line)}-${String(mutant.location.end.line)}`
    await stryker(
      ["run", config, "--force", "--reporters", "json", "--concurrency", "1", "--mutate", range],
      { cwd, quiet: true, env },
    )
    const again = readReport(reportFile)?.files?.[file]?.mutants?.find((other) =>
      sameMutant(mutant, other),
    )
    if (again !== undefined && STATUSES.has(again.status) && again.status !== "Timeout") {
      mutant.status = again.status
      mutant.statusReason = CAUGHT_ALONE
      caught += 1
    }
  }
  // Each re-run wrote its own report where the full run's was: put the full run's back.
  writeFileSync(reportFile, JSON.stringify(report))
  return { rerun: timedOut.length, caught }
}

/**
 * Says on stderr what happened to the installed Stryker Vitest runner.
 * @param {Record<string, any>} input - The command's input.
 * @param {import("./stryker-vitest5-compat.mjs").CompatResult | undefined} compat - What the patch did,
 *   or `undefined` when the run was told to leave the runner alone.
 * @returns {void}
 */
function reportRunnerPatch(input, compat) {
  if (compat === undefined) {
    input.stderr(
      `[mutation] ${NO_PATCH}: @stryker-mutator/vitest-runner is left as installed. On Vitest 5, a runner without the stryker-js#6210 fix runs 0 tests per mutant.\n`,
    )
  } else if (compat.status === "patched") {
    input.stderr(
      `[mutation] Vitest ${compat.vitestVersion}: patched @stryker-mutator/vitest-runner's test-name separator to match Vitest 5 (stryker-js#6210). Pass ${NO_PATCH} to leave node_modules alone.\n`,
    )
  } else if (compat.status === "outside-project") {
    input.stderr(
      `[mutation] Vitest ${compat.vitestVersion}: skipped the stryker-js#6210 patch. The @stryker-mutator/vitest-runner that needs it is at ${compat.runnerDir}, outside this project, so it was left untouched. To apply it, run 'repo-contract mutation run' from the project whose node_modules holds it. Until then, every mutant may run 0 tests.\n`,
    )
  } else if (compat.unreadable !== undefined) {
    input.stderr(
      `[mutation] cannot read ${compat.unreadable}, so @stryker-mutator/vitest-runner was left as installed. If every mutant survives having run 0 tests, reinstall it and see stryker-js#6210.\n`,
    )
  } else if (compat.status === "unrecognised") {
    input.stderr(
      `[mutation] Vitest ${compat.vitestVersion} with an @stryker-mutator/vitest-runner this package does not recognise: if every mutant survives having run 0 tests, see stryker-js#6210.\n`,
    )
  }
}

/**
 * Resolves symbolic links in the part of a path that exists. The rest cannot hold a link yet.
 * @param {string} target - An absolute path.
 * @returns {string} The path with its nearest existing ancestor replaced by that one's realpath.
 */
function realpathOfExisting(target) {
  // A dangling link has no realpath; it is skipped, and its parent decides.
  const existing = ancestorsOf(target).find((dir) => getHasPath(dir))
  return path.join(realpathSync(existing), path.relative(existing, target))
}

/**
 * Whether the run may delete `name`. The run deletes Stryker's sandbox recursively, and the
 * incremental file and report. An empty name or `.` is the project, and `..` its parent. A
 * symbolic link inside the project can lead out of it, so links are resolved first.
 * @param {string} cwd - The project.
 * @param {unknown} name - `tempDirName`, `incrementalFile` or `jsonReporter.fileName`.
 * @returns {boolean} Whether it is a relative path that resolves strictly inside the project.
 */
function isDeletableInside(cwd, name) {
  // `""` and `.` resolve to the project itself, which is not strictly inside it.
  if (typeof name !== "string" || path.isAbsolute(name)) return false
  const target = path.resolve(cwd, name)
  return (
    isStrictlyInside(cwd, target) && isStrictlyInside(realpathSync(cwd), realpathOfExisting(target))
  )
}

/**
 * @param {string} cwd - The project.
 * @param {string} name - A path strictly inside the project.
 * @returns {string} Where it leads, relative to the project, with links resolved and `/` between parts.
 */
function resolvedInside(cwd, name) {
  const real = realpathOfExisting(path.resolve(cwd, name))
  return path.relative(realpathSync(cwd), real).split(path.sep).join("/")
}

/** What Stryker makes inside its temporary folder, and what macOS adds to any folder. */
const STRYKER_ENTRY = /^(?:sandbox-|backup-|\.DS_Store$)/

/**
 * @param {string} cwd - The project.
 * @param {string} relative - Where a setting leads, relative to the project.
 * @returns {boolean} Whether a folder between the project and it holds its own `.git`.
 */
function inNestedRepository(cwd, relative) {
  const parts = relative.split("/").slice(0, -1)
  return parts.some((_, index) => getHasPath(path.join(cwd, ...parts.slice(0, index + 1), ".git")))
}

/** How a Stryker report or incremental file starts, whole or cut short: an object with `files`. */
const STRYKER_OUTPUT = /^\{[\s\S]{0,4096}?"(?:files"\s*:\s*\{|schemaVersion"\s*:)/

/**
 * @param {string} file - An existing file the run would delete.
 * @returns {boolean} Whether it is empty or holds a Stryker report: what an earlier run left.
 */
function isStrykerOutput(file) {
  const text = readFileSync(file, "utf8").trim()
  return text === "" || text === "{}" || STRYKER_OUTPUT.test(text)
}

/**
 * @param {string} cwd - The project.
 * @param {string} name - A setting the run would delete.
 * @param {boolean} folder - Whether it is a folder the run removes with everything in it.
 * @returns {string | undefined} Why deleting it could destroy something the run did not make.
 */
function deletionProblem(cwd, name, folder) {
  const parts = [...String(name).split(/[\\/]/), ...resolvedInside(cwd, name).split("/")]
  if (parts.some((part) => part.toLowerCase() === ".git")) return "it is inside .git"
  if (inNestedRepository(cwd, resolvedInside(cwd, name))) {
    return "it is inside another git repository"
  }
  const target = path.resolve(cwd, name)
  if (!getHasPath(target)) return undefined
  if (!folder) {
    if (statSync(target).isDirectory()) return "it is a folder"
    return isStrykerOutput(target) ? undefined : "it is not a Stryker report"
  }
  const foreign =
    !statSync(target).isDirectory() ||
    readdirSync(target).some((entry) => !STRYKER_ENTRY.test(entry))
  return foreign ? "it holds files the run did not create" : undefined
}

/**
 * Deletes a path the run is about to recreate. The settings were checked once at the start of the run;
 * a link planted since then could point a folder of the path out of the project, so the path is checked
 * again here, as close to the delete as the platform allows, and nothing is deleted when it resolves
 * outside the project.
 * @param {string} cwd - The project.
 * @param {string} name - A relative path inside the project.
 * @param {{ recursive?: boolean }} [options] - `recursive` removes a folder and what it holds.
 * @throws {Error} When the path resolves outside the project, is inside `.git`, or holds
 *   something the run did not make.
 */
function removeInside(cwd, name, options = {}) {
  if (!isDeletableInside(cwd, name)) {
    throw new Error(`Refusing to delete ${JSON.stringify(name)}: it resolves outside the project.`)
  }
  const recursive = options.recursive === true
  const problem = deletionProblem(cwd, name, recursive)
  if (problem !== undefined) {
    throw new Error(
      `Refusing to delete ${JSON.stringify(name)}: ${problem}. Point the setting at a path only the run uses.`,
    )
  }
  rmSync(path.resolve(cwd, name), { recursive, force: true })
}

/**
 * @param {Record<string, any>} input - The command's input.
 * @param {Record<string, any>} layout - What `layoutOf` returned.
 * @returns {Promise<string | undefined>} Why the run must not delete one of the configured paths.
 */
async function unsafeSetting(input, { cwd, configFile, tempDir, incremental, reportPath }) {
  const settings = [
    ["tempDirName", tempDir, true],
    ["incrementalFile", incremental, false],
    ["jsonReporter.fileName", reportPath, false],
  ]
  const named = (setting, value) => `${configFile} sets ${setting} to ${JSON.stringify(value)}.`
  const outside = settings.find(([, value]) => !isDeletableInside(cwd, value))
  if (outside !== undefined) {
    return `${named(outside[0], outside[1])} It must be a relative path inside the project, because the run deletes it. Nothing was run or deleted.`
  }
  const targets = settings.map(([, value]) => resolvedInside(cwd, value))
  // Outside a repository git lists nothing, and without git nothing can be tracked. The whole list
  // is read and compared without case, because the disk may treat two spellings as one file.
  const fold = (file) => file.normalize("NFC").toLowerCase()
  let listed
  try {
    listed = await input.runGit(["ls-files", "--cached", "-z"], cwd)
  } catch (error) {
    // git missing (ENOENT): nothing can be tracked. Any other failure, such as output past the buffer, leaves the
    // list unknown, and an unknown list must not pass as "nothing tracked" before a recursive delete.
    const code = ownErrorCode(error)
    if (code !== "ENOENT") {
      return `git could not list the files it tracks (${code ?? "UNKNOWN"}), so the run cannot tell whether it would delete one. Nothing was run or deleted.`
    }
  }
  const tracked = typeof listed === "string" ? listed.split("\0").map(fold) : undefined
  for (const [index, [setting, value, folder]] of settings.entries()) {
    const target = targets[index]
    const wanted = fold(target)
    // Tracked itself, holding a tracked file, or below a tracked entry such as a submodule.
    const problem = tracked?.some(
      // The empty entry after the last NUL matches nothing: every target is a relative path.
      (file) => file === wanted || file.startsWith(`${wanted}/`) || wanted.startsWith(`${file}/`),
    )
      ? "git tracks it"
      : deletionProblem(cwd, value, folder)
    if (problem !== undefined) {
      return `${named(setting, value)} The run deletes it, and ${problem}. Point it at a path only the run uses. Nothing was run or deleted.`
    }
  }
  return undefined
}

/**
 * Runs `mutation run`. Anything thrown on the way ends as an `error` report, so a missing file or
 * a failed write prints its cause instead of a stack trace.
 * @param {Record<string, any>} input - The command's input.
 * @param {Record<string, any>} options - The parsed options.
 * @param {string} cwd - The project.
 * @returns {Promise<number>} The exit status.
 */
async function runRun(input, options, cwd) {
  const base = {
    report: "",
    exitCode: null,
    shard: options.shard ?? null,
    mutate: options.mutate ?? null,
    timeouts: { rerun: 0, caught: 0 },
    inputs: null,
  }
  const finish = ({ state, message, ...report }) => {
    const full = { schemaVersion: 1, state, ...base, ...report, message }
    input.stdout(options.json ? `${JSON.stringify(full)}\n` : `${full.message}\n`)
    if (full.state === "ran") return full.exitCode ?? 1
    return full.state === "error" ? 1 : 0
  }
  try {
    return await runSteps(input, options, cwd, finish)
  } catch (thrown) {
    const cause = thrown instanceof Error ? thrown.message : String(thrown)
    return finish({
      state: "error",
      message: `The mutation run stopped: ${cause}. No report was judged.`,
    })
  }
}

/**
 * The steps of `mutation run`, from the config to the report.
 * @param {Record<string, any>} input - The command's input.
 * @param {Record<string, any>} options - The parsed options.
 * @param {string} cwd - The project.
 * @param {(report: Record<string, any>) => number} finish - Prints a report and returns the exit status.
 * @returns {Promise<number>} The exit status.
 */
async function runSteps(input, options, cwd, finish) {
  const error = (message) => finish({ state: "error", message })
  const directoryProblem = checkDirectory(cwd)
  if (directoryProblem !== undefined) return error(directoryProblem)

  if (options.mutate?.length === 0) {
    return options.report === undefined
      ? finish({
          state: "nothing-to-mutate",
          message: "Nothing to mutate: the mutate list is empty.",
        })
      : error(
          `${options.report} cannot be judged: the mutate list is empty, so it can be evidence of nothing.`,
        )
  }
  const loaded = await loadStrykerConfig(cwd, options.config)
  if (!loaded.ok) return error(loaded.error)
  const { config, file: configFile } = loaded
  const targets = options.mutate ?? targetsOf(cwd, config)

  if (options.report !== undefined) {
    const problem = await adoptionProblem(
      cwd,
      options.report,
      targets,
      input.mutantFree ?? mutantFreeFiles,
    )
    if (problem !== undefined) return error(problem)
    return finish({
      state: "adopted",
      report: options.report,
      message: `Judged ${options.report}; no mutant was run here.`,
    })
  }

  let restricted = options.mutate
  if (options.shard !== undefined) {
    const [index, total] = options.shard.split("/").map(Number)
    if (total > targets.length) {
      return error(
        `--shard ${options.shard} asks for ${String(total)} shards, but only ${String(targets.length)} file(s) are mutated.`,
      )
    }
    const sizes = sized(cwd, targets)
    let timingsMs
    if (options.shardTimings === undefined) {
      timingsMs = Object.fromEntries(sizes.map((target) => [target.path, target.bytes]))
    } else {
      const measured = getFileTimingsMs(readReport(path.resolve(cwd, options.shardTimings)))
      if (measured === undefined) {
        return error(
          `--shard-timings ${options.shardTimings} is not a Stryker JSON report: it is missing, is not JSON, or holds no files.`,
        )
      }
      timingsMs = getShardWeightsMs(sizes, measured)
    }
    restricted = input.affected.planShards({ targets, timingsMs, shards: total }).shards[index - 1]
  }

  const reportPath = config.jsonReporter?.fileName ?? "reports/mutation/mutation.json"
  const incremental = config.incrementalFile ?? "reports/stryker-incremental.json"
  const tempDir = config.tempDirName ?? ".stryker-tmp"
  const unsafe = await unsafeSetting(input, { cwd, configFile, tempDir, incremental, reportPath })
  if (unsafe !== undefined) return error(unsafe)
  const reportFile = path.resolve(cwd, reportPath)
  const restriction = restricted === undefined ? "" : restricted.join(",")

  let cache
  let keyed
  if (options.cache !== "off") {
    keyed = await cacheInputs({
      cwd,
      git: input.runGit,
      config,
      restriction: `${options.shard ?? ""}\0${restriction}`,
      generated: [
        "node_modules",
        "reports",
        "coverage",
        tempDir,
        CACHE_DIRECTORY,
        reportPath,
        incremental,
      ],
      affected: input.affected,
    })
    if (keyed === undefined) {
      input.stderr("[mutation] the cache is off for this run: git cannot list the files.\n")
    } else {
      cache = input.affected.createCache({
        store: input.helpers.createFileCacheStore(path.join(cwd, CACHE_DIRECTORY)),
        mode: options.cache,
        getNow: input.getNow,
      })
      const found = await cache.findEntry(CACHE_CHECK, keyed.key)
      if (found.hit) {
        // A cleaned checkout has no reports/ yet, and the cache key never depends on it.
        mkdirSync(path.dirname(reportFile), { recursive: true })
        writeFileSync(reportFile, JSON.stringify(found.entry.value))
        return finish({
          state: "reused",
          report: reportPath,
          inputs: keyed.key,
          message: `Reused a clean run: nothing it depends on has changed (inputs ${keyed.key.slice(0, 12)}).`,
        })
      }
    }
  }

  removeInside(cwd, incremental)
  removeInside(cwd, reportPath)
  // An earlier run that was stopped leaves its sandbox behind.
  removeInside(cwd, tempDir, { recursive: true })
  const env = workerEnv(input)
  reportRunnerPatch(input, options.patchVitestRunner ? ensureStrykerVitest5Compat(cwd) : undefined)

  const started = Date.now()
  const args = [
    "run",
    configFile,
    "--force",
    "--reporters",
    "json,clear-text",
    ...(restricted === undefined ? [] : ["--mutate", restriction]),
  ]
  const result = await input.stryker(args, { cwd, quiet: false, env })
  if (result.error !== undefined) {
    removeInside(cwd, tempDir, { recursive: true })
    return error(`Stryker could not start: ${result.error}`)
  }
  if (!getHasPath(reportFile)) {
    removeInside(cwd, tempDir, { recursive: true })
    return finish({
      state: "error",
      exitCode: result.exitCode,
      message:
        result.output === undefined || result.output === ""
          ? `Stryker exited ${String(result.exitCode)} without writing ${reportPath}, and printed nothing.`
          : `Stryker exited ${String(result.exitCode)} without writing ${reportPath}. The end of its output:\n${result.output}`,
    })
  }
  const timeouts = await confirmTimeouts({
    cwd,
    reportFile,
    config: configFile,
    limit: options.confirmTimeouts,
    stryker: input.stryker,
    env,
  })
  removeInside(cwd, tempDir, { recursive: true })

  const report = readReport(reportFile)
  warnUntested(input, report)
  if (cache !== undefined && result.exitCode === 0 && isClean(report)) {
    await cache.store({
      check: CACHE_CHECK,
      key: keyed.key,
      inputs: keyed.inputs,
      value: report,
      durationMs: Date.now() - started,
    })
  }
  const scope =
    options.shard !== undefined
      ? `shard ${options.shard} cold: ${String(restricted.length)} file(s)`
      : restricted === undefined
        ? "every mutant cold"
        : `${String(restricted.length)} file(s) cold`
  return finish({
    state: "ran",
    report: reportPath,
    exitCode: result.exitCode,
    timeouts,
    inputs: keyed?.key ?? null,
    message: `Stryker ran ${scope}.`,
  })
}

/**
 * Runs `repo-contract mutation`.
 * @param {Record<string, any>} input - argv, cwd, version, stdout, stderr, `env` (this process's
 *   environment), the `affected` and `helpers` engines, `stryker` (runs Stryker with its output on
 *   stderr and `env` added to its environment), `git` (runs git in a directory), `getNow`, and for
 *   tests `mutantFree`.
 * @returns {Promise<number>} The exit status.
 */
export async function runMutation(input) {
  const parsed = parseMutationArgs(input.argv)
  if (parsed.kind === "help") {
    input.stdout(`${MUTATION_USAGE}\n`)
    return 0
  }
  if (parsed.kind === "version") {
    input.stdout(`${input.version}\n`)
    return 0
  }
  if (parsed.kind === "error") {
    input.stderr(
      `repo-contract mutation: ${parsed.message}\nTry 'repo-contract mutation --help' for more information.\n`,
    )
    return 2
  }
  const cwd = commandDirectory(input.cwd, parsed.options.cwd)
  return parsed.kind === "plan"
    ? runPlan(input, parsed.options, cwd)
    : runRun(input, parsed.options, cwd)
}
