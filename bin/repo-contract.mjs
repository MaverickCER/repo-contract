#!/usr/bin/env node
// The one executable this package ships. `repo-contract --help` lists its commands: `init`,
// `affected`, `doctor`, `metrics`, `merge-mutation`, `cache`, `quick-start`, `explain`, `except`,
// `exceptions`, `mutation`, `npm-script`, `mcp`, `security-network` and `suppression-governance`,
// plus the five preset scans (`createChangesetCheck()`, `createCodeownersCheck()`, `createEditorconfigCheck()`, `adr-governance` and
// `github-actions`) that their presets run, which get git and the environment from here.
// `mcp` serves the contract to an agent: its `run_contract` tool starts the project's own
// contract script, and its other tools start this CLI again with fixed arguments.
// specs/surface.md#the-command-line describes every command.
// `init` reads no environment: it reads the local package.json and writes local files, and with
// `--install` it runs the package manager its lockfile names. `metrics`, `merge-mutation`, `cache`, `except` and `exceptions` read and write files only.
// `explain` loads the project's config through the project's tsx and starts no check. `affected`
// and `doctor` must run git and read files, and `affected` also loads the project's TypeScript.
// `quick-start` runs npm and the README's commands, `npm-script` runs one npm script, and
// `mutation run` runs Stryker (and git, with the cache on). This entry point is the only shipped
// code that supplies them (see "What `affected` takes from the machine" below and
// specs/capabilities.md#the-library-bundles-and-the-entry-point).
// The `AmbientCapabilities` check scans the published tarball and exempts only this entry point,
// so the library bundles under dist/ stay free of both capabilities.

import { execFile, execFileSync, spawn, spawnSync } from "node:child_process"
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { checkDirectory } from "./cli-options.mjs"
// Only ENOENT and ENOTDIR mean "not there"; any other failure throws REPO_CONTRACT_FS_UNREADABLE.
import { isAbsent, getHasPath, readTextIfPresent } from "./fs-present.mjs"
import { createSetupReaders } from "./no-follow.mjs"
import { outputTail, stopProcessGroup } from "./npm-script-cli.mjs"
import { PRESET_SCANS, runPresetScan } from "./scans/run-scan.mjs"

// --- What `affected` takes from the machine: git, files and the project's TypeScript.
// Kept in this entry point, not a module beside it, because AmbientCapabilities exempts only the
// entry points named in package.json. So this file is the one place in the package that spawns a
// process or reads the environment (specs/capabilities.md#the-library-bundles-and-the-entry-point).
/** Output beyond this is an operational failure, never silently treated as "no changes". */
const MAX_BUFFER = 512 * 1024 * 1024

/**
 * The environment to run git in. A hook run from a worktree of a bare repository sets `GIT_DIR`
 * and related variables. They would override the directory the caller asked about.
 * @returns {NodeJS.ProcessEnv} A copy of the environment without those variables.
 */
function gitEnvironment() {
  const env = { ...process.env }
  for (const name of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  ]) {
    delete env[name]
  }
  return env
}

/**
 * Builds the git and file capabilities for a repository.
 * @param {string} dir - The repository (or a directory inside it).
 * @returns {{ runGit: Function, readFile: Function }} The capabilities the engine needs.
 */
function createCapabilities(dir) {
  return {
    runGit: (args) =>
      new Promise((resolve, reject) => {
        execFile(
          "git",
          [...args],
          { cwd: dir, env: gitEnvironment(), maxBuffer: MAX_BUFFER, encoding: "utf8" },
          (error, stdout) => {
            if (error === null) {
              resolve(stdout)
            } else if (
              error.code === "ENOENT" ||
              error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER"
            ) {
              // git missing, or output too large: not "git said no"; the command cannot run.
              reject(error)
            } else {
              resolve(undefined)
            }
          },
        )
      }),
    readFile: (file) => readTextIfPresent(path.resolve(dir, file)),
  }
}

/**
 * Loads the TypeScript the project itself has installed.
 * @param {string} dir - The project directory.
 * @returns {Promise<object>} The `typescript` module.
 */
async function loadTypeScript(dir) {
  return createRequire(path.join(dir, "package.json"))("typescript")
}

/**
 * Builds the file and registry access the `security-network` and `suppression-governance` scans
 * need. Symbolic links list as "other", so the walker never follows one out of the project.
 * @param {string} dir - The project directory.
 * @param {object} helpers - `loadExceptionRegistry`, `writeExceptionRegistry` and `holdExceptionRegistry`.
 * @returns {object} The capabilities the scans take.
 */
function createScanCapabilities(dir, helpers) {
  const resolve = (file) => path.resolve(dir, file)
  return {
    readDirectory: async (directory) => {
      try {
        const entries = await readdir(resolve(directory), { withFileTypes: true })
        return entries.map((entry) => ({
          name: entry.name,
          kind: entry.isSymbolicLink()
            ? "other"
            : entry.isDirectory()
              ? "directory"
              : entry.isFile()
                ? "file"
                : "other",
        }))
      } catch (error) {
        if (isAbsent(error)) return []
        throw error
      }
    },
    readFile: (file) => readFile(resolve(file), "utf8"),
    loadRegistry: (registryPath, schema) =>
      helpers.loadExceptionRegistry({ path: resolve(registryPath), schema }),
    writeRegistry: async (registryPath, records) => {
      const target = resolve(registryPath)
      try {
        await mkdir(path.dirname(target), { recursive: true })
      } catch (error) {
        return { ok: false, error: `Could not create the exceptions directory: ${error.message}` }
      }
      return helpers.writeExceptionRegistry({ path: target, records })
    },
    holdRegistry: (registryPath) => helpers.holdExceptionRegistry({ path: resolve(registryPath) }),
  }
}

// --- What `quick-start` takes from the machine: npm, and a shell for the README's commands.
const IS_WINDOWS = process.platform === "win32"

/**
 * The environment the quick start runs in. `npm run` sets variables that describe the package
 * being run, such as its directory; a nested npm in the empty project must not read them.
 * @returns {NodeJS.ProcessEnv} A copy of the environment without them.
 */
function quickStartEnvironment() {
  const env = { ...process.env }
  for (const name of Object.keys(env)) {
    if (
      /^(npm_package_|npm_lifecycle_|npm_config_local_prefix$|npm_command$|INIT_CWD$)/i.test(name)
    ) {
      delete env[name]
    }
  }
  return env
}

/**
 * Runs one program and keeps the tail of its output. Argv-only unless `shell` is set, so on POSIX
 * an argument never meets a shell. A POSIX child leads its own process group, so a timeout or an
 * abort stops it and everything it started together. Each stream keeps only its tail, so a
 * program that floods its output cannot exhaust memory.
 * @param {string} program - The program to start.
 * @param {readonly string[]} args - Its arguments.
 * @param {{ cwd: string, timeoutMs?: number, shell: boolean, signal?: AbortSignal }} options - Where it runs, when it is stopped, and whether a shell starts it.
 * @returns {Promise<{ exitCode: number | null, timedOut: boolean, stdout: string, stderr: string }>}
 *   How it ended. A stopped run has no exit code. Never rejects: a program that cannot start ends with its error on stderr.
 */
function execBounded(program, args, { cwd, timeoutMs, shell, signal }) {
  return new Promise((resolve) => {
    const child = spawn(program, args, {
      cwd,
      env: quickStartEnvironment(),
      shell,
      detached: !IS_WINDOWS,
      stdio: ["ignore", "pipe", "pipe"],
    })
    const stdout = outputTail()
    const stderr = outputTail()
    let timedOut = false
    child.stdout.setEncoding("utf8").on("data", stdout.push)
    child.stderr.setEncoding("utf8").on("data", stderr.push)
    const stop = () => {
      if (IS_WINDOWS) execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], () => {})
      else stopProcessGroup((pid, sig) => process.kill(pid, sig), child.pid)
    }
    const timer =
      timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            timedOut = true
            stop()
          }, timeoutMs)
    signal?.addEventListener("abort", stop, { once: true })
    const settle = (result) => {
      clearTimeout(timer)
      signal?.removeEventListener("abort", stop)
      resolve(result)
    }
    child.on("error", (error) => {
      settle({
        exitCode: null,
        timedOut,
        stdout: stdout.text(),
        stderr: `${stderr.text()}${error.message}`,
      })
    })
    // A stopped run has no exit code on any platform. taskkill /F would otherwise report 1.
    child.on("close", (exitCode) => {
      settle({
        exitCode: timedOut || signal?.aborted === true ? null : exitCode,
        timedOut,
        stdout: stdout.text(),
        stderr: stderr.text(),
      })
    })
  })
}

/**
 * Starts a process and collects its exit and output. On Windows `npm` is a `.cmd` file that only
 * a shell can start, so arguments with spaces are quoted for it.
 * @param {string} command - The program.
 * @param {readonly string[]} args - Its arguments.
 * @param {{ cwd: string }} options - Where to run it.
 * @returns {Promise<{ exitCode: number | null, stdout: string, stderr: string }>} The result.
 */
function execCapability(command, args, { cwd }) {
  return new Promise((resolve) => {
    const quoted = IS_WINDOWS ? args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)) : args
    const child = spawn(command, quoted, { cwd, env: quickStartEnvironment(), shell: IS_WINDOWS })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => (stdout += chunk))
    child.stderr.on("data", (chunk) => (stderr += chunk))
    child.on("error", (error) =>
      resolve({ exitCode: null, stdout, stderr: `${stderr}${error.message}` }),
    )
    child.on("close", (exitCode) => resolve({ exitCode, stdout, stderr }))
  })
}

/**
 * Runs one command line in the platform shell, and stops it, with every process it started, once
 * `timeoutMs` passes. On POSIX the shell leads its own process group, so one signal reaches all.
 * @param {string} command - The command line.
 * @param {{ cwd: string, timeoutMs: number }} options - Where to run it, and for how long.
 * @returns {Promise<{ exitCode: number | null, timedOut: boolean, output: string }>} The result.
 */
function shellCapability(command, { cwd, timeoutMs }) {
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd,
      env: quickStartEnvironment(),
      shell: true,
      detached: !IS_WINDOWS,
      stdio: ["ignore", "pipe", "pipe"],
    })
    // One tail for both streams, as the report shows them interleaved. A flood cannot fill memory.
    const output = outputTail()
    let timedOut = false
    child.stdout.setEncoding("utf8").on("data", output.push)
    child.stderr.setEncoding("utf8").on("data", output.push)
    const timer = setTimeout(() => {
      timedOut = true
      if (IS_WINDOWS) execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], () => {})
      else stopProcessGroup((pid, signal) => process.kill(pid, signal), child.pid)
    }, timeoutMs)
    child.on("error", (error) => {
      clearTimeout(timer)
      resolve({ exitCode: null, timedOut, output: `${output.text()}${error.message}` })
    })
    // A stopped run has no exit code on any platform. taskkill /F would otherwise report 1.
    child.on("close", (exitCode) => {
      clearTimeout(timer)
      resolve({ exitCode: timedOut ? null : exitCode, timedOut, output: output.text() })
    })
  })
}

const ROOT_USAGE = `Usage: repo-contract <command> [options]

Commands:
  repo-contract init            Scaffold repo-contract.config.mts and scripts/contract.mjs
  repo-contract run             Run a tier with no config (--tier basic), or this project's contract
  repo-contract affected        Show which tests and mutation targets the current changes can affect
  repo-contract merge-mutation  Combine the mutation reports of a sharded run (fails if a shard is missing)
  repo-contract metrics         Summarize the run log: pass rate, cache hits, time saved, failures by check
  repo-contract doctor          Find settings that slow or break affected-scope runs, and fix the safe ones
  repo-contract cache           Inspect and tidy the computation cache (stats, clear, prune, why)
  repo-contract quick-start     Run the README's marked quick start against the packed tarball
  repo-contract explain         Show what the config runs and every setting looser than its tier
  repo-contract except <id>     Fill in one exception record and list what it still lacks
  repo-contract exceptions      Count the exception records by registry and type
  repo-contract mutation        Plan a sharded mutation run, or run Stryker for the mutation check
  repo-contract npm-script      Run one npm script for the createNpmScriptCheck check
  repo-contract mcp             Serve the contract to a coding agent (Model Context Protocol)
  repo-contract security-network
                                Report network capability in shipped source for the createSecurityNetworkCheck check
  repo-contract suppression-governance
                                List suppression comments for the createSuppressionGovernanceCheck check

Preset scans, run by their checks:
  repo-contract changeset       repo-contract codeowners      repo-contract editorconfig
  repo-contract adr-governance  repo-contract github-actions

Options:
  -h, --help     Show this help
  -V, --version  Print the version

Run 'repo-contract <command> --help' for more on a command. Checks themselves run via
\`npm run contract\`, never through this CLI.`

/**
 * Reports a usage error the conventional way: the problem and a pointer on stderr, nothing on stdout.
 * @param message - What was wrong.
 * @param pointer - The command that shows help.
 */
function usageError(message, pointer) {
  console.error(`${message}\nTry '${pointer}' for more information.`)
  process.exitCode = 2
}

// The two lines every config `init` writes needs: the consumer's own spawn and environment. They
// are plain text here because AmbientCapabilities scans the published files as text and exempts
// only this entry point; bin/templates.mjs takes them as `lines`. The consumer's file runs them,
// this package never does.
const GENERATED_CONFIG_LINES = Object.freeze({
  spawnImport: 'import { spawn } from "node:child_process"',
  envEntry: [
    "// GitHub Actions step files (GITHUB_ENV, GITHUB_OUTPUT, GITHUB_PATH, GITHUB_STATE and",
    "  // GITHUB_STEP_SUMMARY) let a check change later workflow steps, so checks do not get them.",
    "  // To pass one to a check that writes it, name it:",
    '  // env: withholdStepFiles(process.env, { stepFiles: ["GITHUB_OUTPUT"] }),',
    "  env: withholdStepFiles(process.env),",
  ].join("\n"),
})

async function main() {
  const [, , command, ...rest] = process.argv

  if (command === "--help" || command === "-h") {
    console.log(ROOT_USAGE)
    return
  }

  if (command === "--version" || command === "-V") {
    console.log(
      JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version,
    )
    return
  }

  if (command !== undefined && Object.hasOwn(PRESET_SCANS, command)) {
    const entry = PRESET_SCANS[command]
    const { usage, scan } = await entry.load()
    process.exitCode = runPresetScan({
      name: command,
      usage,
      arity: entry.arity,
      scan,
      argv: rest,
      version: JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
        .version,
      // The scans run git and read their own skip variable; this entry is the one place allowed to
      // hand them a child process and the environment.
      cp: { execFileSync, spawnSync },
      processEnv: process.env,
      cwd: process.cwd(),
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
    })
    return
  }

  if (command === undefined) {
    console.error(ROOT_USAGE)
    process.exitCode = 2
    return
  }

  if (command === "affected") {
    const { runAffected } = await import("./affected-cli.mjs")
    process.exitCode = await runAffected({
      argv: rest,
      cwd: process.cwd(),
      version: JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
        .version,
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
      engine: await import("../dist/affected.js"),
      checkDirectory,
      createCapabilities,
      loadTypeScript,
    })
    return
  }

  if (command === "security-network" || command === "suppression-governance") {
    const helpers = await import("../dist/helpers.js")
    const { runSecurityNetwork } = await import("./security-network-cli.mjs")
    const { runSuppressionGovernance } = await import("./suppression-governance-cli.mjs")
    process.exitCode = await (
      command === "security-network" ? runSecurityNetwork : runSuppressionGovernance
    )({
      argv: rest,
      cwd: process.cwd(),
      version: JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
        .version,
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
      engine: helpers,
      checkDirectory,
      createCapabilities: (dir) => createScanCapabilities(dir, helpers),
      loadTypeScript,
    })
    return
  }

  if (command === "quick-start") {
    const { runQuickStart } = await import("./quick-start-cli.mjs")
    process.exitCode = await runQuickStart({
      argv: rest,
      cwd: process.cwd(),
      version: JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
        .version,
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
      exec: execCapability,
      shell: shellCapability,
      getNow: () => Date.now(),
    })
    return
  }

  if (command === "merge-mutation") {
    const { runMergeMutation } = await import("./merge-mutation-cli.mjs")
    process.exitCode = await runMergeMutation({
      argv: rest,
      cwd: process.cwd(),
      version: JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
        .version,
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
      engine: await import("../dist/affected.js"),
      checkDirectory,
      readFile: readTextIfPresent,
      writeFile: async (file, text) => {
        await mkdir(path.dirname(file), { recursive: true })
        const { writeFileAtomically } = await import("../dist/helpers.js")
        await writeFileAtomically(file, text)
      },
    })
    return
  }

  if (command === "metrics") {
    const { runMetrics } = await import("./metrics-cli.mjs")
    process.exitCode = await runMetrics({
      argv: rest,
      cwd: process.cwd(),
      version: JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
        .version,
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
      engine: await import("../dist/metrics.js"),
      checkDirectory,
      readFile: readTextIfPresent,
      getNow: () => Date.now(),
    })
    return
  }

  if (command === "doctor") {
    const [{ runDoctor }, setup, { missingTierTools }] = await Promise.all([
      import("./doctor-cli.mjs"),
      import("./doctor-setup.mjs"),
      import("./preset-catalog.mjs"),
    ])
    const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
    process.exitCode = await runDoctor({
      argv: rest,
      cwd: process.cwd(),
      version: manifest.version,
      gatherSetup: async (dir) =>
        setup.gatherSetup({
          ...createSetupReaders(dir),
          nodeVersion: process.versions.node,
          minimumNode: manifest.engines.node.replace(/^>=\s*/, ""),
          // A broken build leaves the tier check out, not the whole diagnosis.
          getTierChecks: (await import("../dist/tiers.js")).getTierChecks,
          toolsOf: missingTierTools,
        }),
      diagnoseSetup: setup.diagnoseSetup,
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
      engine: await import("../dist/affected.js"),
      checkDirectory,
      createCapabilities: (dir) => ({
        ...createCapabilities(dir),
        writeFile: (file, text) => writeFile(path.join(dir, file), text, "utf8"),
      }),
    })
    return
  }

  if (command === "cache") {
    const { runCache } = await import("./cache-cli.mjs")
    const [engine, helpers] = await Promise.all([
      import("../dist/affected.js"),
      import("../dist/helpers.js"),
    ])
    process.exitCode = await runCache({
      argv: rest,
      cwd: process.cwd(),
      version: JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
        .version,
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
      engine,
      checkDirectory,
      createStore: helpers.createFileCacheStore,
      readFile: readTextIfPresent,
      getNow: () => Date.now(),
    })
    return
  }

  if (command === "explain") {
    const { runExplain } = await import("./explain-cli.mjs")
    process.exitCode = await runExplain({
      argv: rest,
      cwd: process.cwd(),
      version: JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
        .version,
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
      engine: await import("../dist/tiers.js"),
      createRequire,
    })
    return
  }

  if (command === "except") {
    const { runExcept } = await import("./except-cli.mjs")
    const [helpers, affected] = await Promise.all([
      import("../dist/helpers.js"),
      import("../dist/affected.js"),
    ])
    process.exitCode = await runExcept({
      argv: rest,
      cwd: process.cwd(),
      version: JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
        .version,
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
      helpers,
      affected,
      readFile: readTextIfPresent,
      mkdir: (dir) => mkdir(dir, { recursive: true }),
    })
    return
  }

  if (command === "exceptions") {
    const { runExceptions } = await import("./exceptions-cli.mjs")
    process.exitCode = await runExceptions({
      argv: rest,
      cwd: process.cwd(),
      version: JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
        .version,
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
      helpers: await import("../dist/helpers.js"),
      getNow: () => Date.now(),
    })
    return
  }

  if (command === "mutation") {
    const { runMutation, startStryker } = await import("./mutation-cli.mjs")
    const [affected, helpers] = await Promise.all([
      import("../dist/affected.js"),
      import("../dist/helpers.js"),
    ])
    process.exitCode = await runMutation({
      argv: rest,
      cwd: process.cwd(),
      version: JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
        .version,
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
      affected,
      helpers,
      // Stryker's own output goes to stderr, so stdout carries only the report. A re-run of one
      // timed-out mutant is quiet: its log would bury the full run's.
      env: process.env,
      stryker: (args, options) => startStryker(args, options, { spawn, env: process.env }),
      runGit: (args, dir) => createCapabilities(dir).runGit(args),
      getNow: () => Date.now(),
    })
    return
  }

  if (command === "mcp") {
    const { runMcp } = await import("./mcp-cli.mjs")
    const { createInterface } = await import("node:readline")
    const { rm } = await import("node:fs/promises")
    process.exitCode = await runMcp({
      argv: rest,
      cwd: process.cwd(),
      version: JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
        .version,
      // Opened only once the arguments ask for a server, so --help exits at once.
      openLines: () => createInterface({ input: process.stdin, crlfDelay: Infinity }),
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
      checkDirectory,
      tools: {
        exec: execBounded,
        readFile: readTextIfPresent,
        removeFile: (file) => rm(file, { force: true }),
        mkdir: (dir) => mkdir(dir, { recursive: true }).then(() => undefined),
        windows: IS_WINDOWS,
        self: { execPath: process.execPath, cli: fileURLToPath(import.meta.url) },
      },
    })
    return
  }

  if (command === "npm-script") {
    const { runNpmScript } = await import("./npm-script-cli.mjs")
    process.exitCode = await runNpmScript({
      argv: rest,
      cwd: process.cwd(),
      version: JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
        .version,
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
      exec: (program, args, options) =>
        execBounded(program, args, { ...options, shell: IS_WINDOWS }),
    })
    return
  }

  if (command === "run") {
    const { runRun } = await import("./run-cli.mjs")
    const { installCommand } = await import("./install-command.mjs")
    process.exitCode = await runRun({
      argv: rest,
      cwd: process.cwd(),
      version: JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
        .version,
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
      // Answers false only for ENOENT/ENOTDIR; a path it cannot inspect throws REPO_CONTRACT_FS_UNREADABLE.
      exists: getHasPath,
      checkDirectory,
      // The tier's checks run in the process's directory, as the runner's do.
      chdir: (dir) => process.chdir(dir),
      makeDirectory: (dir) => mkdirSync(dir, { recursive: true }),
      // The consumer's own spawn and environment, as the config init writes passes them.
      spawn,
      env: process.env,
      load: async () => {
        const [tiers, core] = await Promise.all([
          import("../dist/tiers.js"),
          import("../dist/index.js"),
        ])
        return { tiers, core }
      },
      // Without --tier the project's own `contract` script runs, its output shown as it runs.
      runScript: (manager, args) =>
        new Promise((resolve) => {
          const host = {
            platform: process.platform,
            execPath: process.execPath,
            managerScript: process.env.npm_execpath,
          }
          const resolved = installCommand(manager, args, host)
          const child = spawn(resolved.command, resolved.args, { stdio: "inherit", shell: false })
          child.on("error", () => resolve(1))
          child.on("close", (code) => resolve(code ?? 1))
        }),
      writeFile: (file, text) => writeFileSync(file, text),
      appendFile: (file, text) => appendFileSync(file, text),
    })
    return
  }

  if (command === "init") {
    const { runInit } = await import("./init-cli.mjs")
    const { installCommand } = await import("./install-command.mjs")
    process.exitCode = await runInit({
      argv: rest,
      cwd: process.cwd(),
      capabilityLines: GENERATED_CONFIG_LINES,
      version: JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
        .version,
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(text),
      loadTiers: () => import("../dist/tiers.js"),
      // Only `--install` calls this: the package manager installs the tier's tools, its output shown as it runs.
      run: (manager, args, cwd) =>
        new Promise((resolve) => {
          const host = {
            platform: process.platform,
            execPath: process.execPath,
            managerScript: process.env.npm_execpath,
          }
          const resolved = installCommand(manager, args, host)
          const child = spawn(resolved.command, resolved.args, {
            cwd,
            stdio: "inherit",
            shell: false,
          })
          child.on("error", () => resolve(1))
          child.on("close", (code) => resolve(code ?? 1))
        }),
    })
    return
  }

  usageError(`repo-contract: unknown command '${command}'`, "repo-contract --help")
}

await main()
