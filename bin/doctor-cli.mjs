// `repo-contract doctor`: find settings that make the affected-scope feature slower or wrong,
// and repair the ones that are safe to repair. All input and output is injected: argv, stdout
// and stderr, git and file access, and the engine. Unit tests then need no process and no
// repository. bin/repo-contract.mjs wires the production ones. Data goes to stdout and
// diagnostics to stderr; with --json a failure is a JSON error on stdout. Exit status: 0 on
// success (findings are the answer, not a failure), 1 when the command could not run, 2 for a
// usage error. Without --fix nothing is written.

import path from "node:path"
import { checkDirectory } from "./cli-options.mjs"

export const DOCTOR_USAGE = `Usage: repo-contract doctor [options]

Look for settings that make affected-scope runs slower or wrong, and say how to fix each. Examples
are a cache directory that is not ignored, a shallow CI checkout, and a coverage config without the
json reporter. Nothing is changed unless you pass --fix, which applies only the safe, mechanical repairs
and shows each change first.

With --setup it looks instead for what stops \`repo-contract init\` or the contract it sets up: an
unsupported Node.js version, a missing or broken package.json, a link or a directory where init writes,
a lockfile mismatch, and a missing config, runner, script or tool. Each finding names the command that
fixes it, and nothing is changed.

Options:
  --setup        Check the project's setup instead of affected-scope settings
  --fix          Apply the safe repairs
  --json         Print a machine-readable report (schemaVersion 1)
  -C <dir>       Run as if started in <dir>
  -h, --help     Show this help
  -V, --version  Print the version

Exit status: 0 on success (even when there are findings), 1 if the command could not run,
2 for a usage error.`

const VITEST_CONFIG = /(^|\/)vitest[^/]*\.config\.[cm]?[jt]s$|(^|\/)vitest\.workspace\.[cm]?[jt]s$/
const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/
const SOURCE = /\.[cm]?tsx?$/
const NOT_SOURCE = /\.d\.[cm]?ts$|\.(test|spec)\.[cm]?tsx?$/
const STAR_EXPORT = /^\s*export\s+\*\s+(?:as\s+\w+\s+)?from\s/m

/**
 * Parses the arguments after `doctor`.
 * @param {readonly string[]} argv - The arguments.
 * @returns {object} `help`, `version`, a usage `error`, or the options to `run` with.
 */
export function parseDoctorArgs(argv) {
  const beforeTerminator = argv.slice(0, Math.max(0, argv.indexOf("--") + 1 || argv.length))
  if (beforeTerminator.some((arg) => arg === "--help" || arg === "-h")) {
    return { kind: "help" }
  }
  if (beforeTerminator.some((arg) => arg === "--version" || arg === "-V")) {
    return { kind: "version" }
  }
  const options = { fix: false, json: false }
  // A `for...of` over the entries cannot loop forever, whatever the body does to its position.
  let valueTaken = false
  for (const [index, arg] of argv.entries()) {
    if (valueTaken) {
      valueTaken = false
      continue
    }
    if (arg === "--") {
      // `--` ends the options: with nothing after it the command reads as if it were absent.
      if (argv[index + 1] === undefined) {
        break
      }
      return { kind: "error", message: `unexpected argument '${argv[index + 1]}'` }
    }
    const equals = arg.startsWith("--") ? arg.indexOf("=") : -1
    const name = equals === -1 ? arg : arg.slice(0, equals)
    if (name === "-C") {
      // `-C=<dir>` never reaches here: only `--` options split at `=`.
      const value = argv[index + 1]
      if (value === undefined || value === "" || value.startsWith("-")) {
        return { kind: "error", message: "option '-C' needs a value" }
      }
      options.cwd = value
      valueTaken = true
    } else if (name === "--fix" || name === "--json" || name === "--setup") {
      if (equals !== -1) {
        return { kind: "error", message: `option '${name}' does not take a value` }
      }
      options[name.slice(2)] = true
    } else if (arg.startsWith("-") && arg !== "-") {
      return { kind: "error", message: `unknown option '${arg}'` }
    } else {
      return { kind: "error", message: `unexpected argument '${arg}'` }
    }
  }
  if (options.setup && options.fix) {
    return { kind: "error", message: "option '--fix' does not apply with '--setup'" }
  }
  return { kind: "run", options }
}

/**
 * @param {unknown} error - Anything thrown.
 * @returns {string} A one-line message.
 */
function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * @param {{ runGit: Function, readFile: Function }} capabilities - Git and file access.
 * @returns {Promise<object>} The facts `diagnose` needs.
 */
async function gather(capabilities) {
  const listing = await capabilities.runGit(["ls-files", "-z"])
  // Outside a repository there is nothing to diagnose, and "Nothing to change." would mislead.
  if (listing === undefined) throw new Error("git cannot list the tracked files")
  const tracked = listing.split("\0")
  // A tracked file deleted from disk reads as undefined. It holds nothing to diagnose, so it is
  // left out, and every entry the rules see has text.
  const contents = async (paths) => {
    const read = await Promise.all(
      paths.map(async (file) => ({ path: file, text: await capabilities.readFile(file) })),
    )
    return read.filter(({ text }) => text !== undefined)
  }
  const sources = await contents(
    tracked.filter((file) => SOURCE.test(file) && !NOT_SOURCE.test(file)),
  )
  const hooksPath = ((await capabilities.runGit(["config", "core.hooksPath"])) ?? "").trim()
  return {
    gitignore: await capabilities.readFile(".gitignore"),
    vitestConfigs: await contents(tracked.filter((file) => VITEST_CONFIG.test(file))),
    workflows: await contents(tracked.filter((file) => WORKFLOW.test(file))),
    hooksInstalled:
      hooksPath !== "" || (await capabilities.readFile(".git/hooks/pre-commit")) !== undefined,
    starExportFiles: sources.filter(({ text }) => STAR_EXPORT.test(text)).map(({ path: p }) => p),
    manifest: parseManifest(await capabilities.readFile("package.json")),
  }
}

/**
 * @param {string | undefined} text - The root package.json's content, if any.
 * @returns {unknown} The parsed manifest; `undefined` when it is missing or not valid JSON, since
 *   `affected` reports a broken package.json and doctor only looks for the legacy key.
 */
function parseManifest(text) {
  try {
    return JSON.parse(text)
  } catch {
    // JSON.parse(undefined) throws too, so a missing file lands here.
  }
  return undefined
}

/**
 * @param {{ file: string, before: string | undefined, after: string }} change - A planned change.
 * @returns {string} The lines it adds, in unified-diff style.
 */
function renderChange({ file, before, after }) {
  const added = after.slice(before === undefined ? 0 : before.length)
  return [
    `--- ${file}`,
    `+++ ${file}`,
    ...added
      .split("\n")
      .filter(Boolean)
      .map((line) => `+${line}`),
  ].join("\n")
}

/**
 * @param {readonly object[]} findings - The findings.
 * @returns {string} One block per finding.
 */
function renderFindings(findings) {
  return findings
    .map(
      (finding) =>
        `${finding.severity.padEnd(4)}  ${finding.id}\n      ${finding.message}\n      ${finding.hint}`,
    )
    .join("\n")
}

/**
 * Runs `repo-contract doctor`.
 * @param {object} input - Everything the command touches, injected.
 * @param {readonly string[]} input.argv - The arguments after `doctor`.
 * @param {string} input.cwd - The working directory.
 * @param {string} input.version - This package's version.
 * @param {(text: string) => void} input.stdout - Writes to standard output.
 * @param {(text: string) => void} input.stderr - Writes to standard error.
 * @param {object} input.engine - `diagnose` and `planFixes`.
 * @param {(dir: string) => string | undefined | Promise<string | undefined>} [input.checkDirectory]
 *   - Checks the `-C` directory without throwing: `undefined`, or a message. Defaults to
 *   `checkDirectory`.
 * @param {(dir: string) => object} input.createCapabilities - Builds git, read and write access.
 * @param {(dir: string) => Promise<object>} input.gatherSetup - Reads the facts `--setup`
 *   diagnoses in `dir`; see bin/doctor-setup.mjs.
 * @param {(facts: object) => readonly object[]} input.diagnoseSetup - Diagnoses them.
 * @returns {Promise<number>} The exit status.
 */
export async function runDoctor(input) {
  const parsed = parseDoctorArgs(input.argv)
  if (parsed.kind === "help") {
    input.stdout(`${DOCTOR_USAGE}\n`)
    return 0
  }
  if (parsed.kind === "version") {
    input.stdout(`${input.version}\n`)
    return 0
  }
  if (parsed.kind === "error") {
    input.stderr(
      `repo-contract doctor: ${parsed.message}\nTry 'repo-contract doctor --help' for more information.\n`,
    )
    return 2
  }

  const { options } = parsed
  const dir = path.resolve(input.cwd, options.cwd ?? "")
  try {
    // git started in a missing directory fails as "spawn git ENOENT", which blames git.
    const directoryProblem = await (input.checkDirectory ?? checkDirectory)(dir)
    if (directoryProblem !== undefined) throw new Error(directoryProblem)
    if (options.setup) {
      const findings = input.diagnoseSetup(await input.gatherSetup(dir))
      input.stdout(
        options.json
          ? `${JSON.stringify({ schemaVersion: 1, mode: "setup", clean: findings.length === 0, findings }, null, 2)}\n`
          : `${findings.length === 0 ? "Setup is complete." : renderFindings(findings)}\n`,
      )
      return 0
    }
    const capabilities = input.createCapabilities(dir)
    const report = input.engine.diagnose(await gather(capabilities))
    const files = {}
    for (const finding of report.findings) {
      if (finding.fix !== undefined) {
        files[finding.fix.file] = await capabilities.readFile(finding.fix.file)
      }
    }
    const changes = input.engine.planFixes(report.findings, files)
    if (options.fix) {
      for (const change of changes) {
        await capabilities.writeFile(change.file, change.after)
      }
    }
    if (options.json) {
      input.stdout(
        `${JSON.stringify({ schemaVersion: 1, clean: report.clean, findings: report.findings, changes, applied: options.fix && changes.length > 0 }, null, 2)}\n`,
      )
      return 0
    }
    const lines = []
    if (report.findings.length === 0) {
      lines.push("Nothing to change.")
    } else {
      lines.push(renderFindings(report.findings))
      if (options.fix) {
        if (changes.length > 0) {
          lines.push("", ...changes.map(renderChange), "")
          lines.push(`Applied ${String(changes.length)} change${changes.length === 1 ? "" : "s"}.`)
        }
      } else if (changes.length > 0) {
        lines.push(
          "",
          `Run with --fix to apply ${String(changes.length)} safe change${changes.length === 1 ? "" : "s"}.`,
        )
      }
    }
    input.stdout(`${lines.join("\n")}\n`)
    return 0
  } catch (error) {
    // An agent that asked for JSON gets JSON on failure too, as `mutation run --json` does.
    if (options.json) {
      input.stdout(`${JSON.stringify({ schemaVersion: 1, error: messageOf(error) }, null, 2)}\n`)
    } else {
      input.stderr(`repo-contract doctor: failed: ${messageOf(error)}\n`)
    }
    return 1
  }
}
