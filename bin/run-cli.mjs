// `repo-contract run`: run a contract without a runner script. With `--tier` it runs that tier in
// the current directory, so a project can try one before `init` writes anything. Without it, a
// project that has a config runs its own `contract` script, the entry point it owns. All input and
// output is injected; bin/repo-contract.mjs wires the process, the file system and the library.
// Exit status: the verdict's (0 passed, 1 failed), 1 when the command could not run, 2 for a usage error.

import path from "node:path"
import { checkDirectory } from "./cli-options.mjs"
import { getTierFactoryName, packageManagerFor } from "./preset-catalog.mjs"

const TIERS = ["basic", "app", "library", "strict"]
const CONFIG = "repo-contract.config.mts"
/** The runner's report options, each with the placeholder its usage line shows. */
const REPORT_OPTIONS = { format: "name", output: "path", summary: "path" }

export const RUN_USAGE = `Usage: repo-contract run [--tier <name>] [options]

Run a contract. With --tier, run that tier here with no config file, to see what it finds before
\`repo-contract init --preset <name>\` writes one. Without --tier, run this project's own contract
script, which needs ${CONFIG}.

Options:
  --tier <name>       Run a tier: basic, app, library or strict
  --format=<name>     Write one report: sarif, junit, ctrf, annotations, badge, markdown or json
  --output=<path>     Send that report to a file; the usual lines still print
  --summary=<path>    Also append the markdown report to a file, such as $GITHUB_STEP_SUMMARY
  --json              Print the evidence and verdict documents
  -C <dir>            Run as if started in <dir>
  -h, --help          Show this help
  -V, --version       Print the version

Exit status: 0 when the verdict passes, 1 when it fails or the command could not run, 2 for a
usage error.`

/**
 * Parses the arguments after `run`.
 * @param {readonly string[]} argv - The arguments.
 * @returns {object} `help`, `version`, a usage `error`, or the options to run with: the tier, the
 *   directory, and the report options to hand on as the runner reads them.
 */
export function parseRunArgs(argv) {
  if (argv.some((arg) => arg === "--help" || arg === "-h")) return { kind: "help" }
  if (argv.some((arg) => arg === "--version" || arg === "-V")) return { kind: "version" }
  const options = { forward: [] }
  // A `for...of` over the entries cannot loop forever, whatever the body does to its position.
  let next = 0
  for (const [index, arg] of argv.entries()) {
    if (index < next) continue
    const equals = arg.startsWith("--") ? arg.indexOf("=") : -1
    const name = equals === -1 ? arg : arg.slice(0, equals)
    if (name === "--tier" || name === "-C") {
      const value = equals === -1 ? argv[index + 1] : arg.slice(equals + 1)
      if (value === undefined || value === "" || value.startsWith("-")) {
        return { kind: "error", message: `option '${name}' needs a value` }
      }
      if (name === "--tier" && !TIERS.includes(value)) {
        return {
          kind: "error",
          message: `'${value}' is not a tier; choose basic, app, library or strict`,
        }
      }
      options[name === "--tier" ? "tier" : "cwd"] = value
      next = index + (equals === -1 ? 2 : 1)
      continue
    }
    const placeholder = name.startsWith("--") ? REPORT_OPTIONS[name.slice(2)] : undefined
    if (Object.hasOwn(REPORT_OPTIONS, name.slice(2)) && placeholder !== undefined) {
      if (equals === -1 || arg.length === equals + 1) {
        return {
          kind: "error",
          message: `option '${name}' needs a value, as ${name}=<${placeholder}>`,
        }
      }
      options.forward.push(arg)
    } else if (name === "--json") {
      if (equals !== -1) return { kind: "error", message: "option '--json' does not take a value" }
      options.forward.push(arg)
    } else if (arg.startsWith("-")) {
      return { kind: "error", message: `unknown option '${arg}'` }
    } else {
      return { kind: "error", message: `unexpected argument '${arg}'` }
    }
  }
  return { kind: "run", options }
}

/**
 * Prints a finished run as the runner `init` writes does: the same options, lines and order. A test
 * runs both on one run and compares them, so the two stay the same.
 * @param {object} run - What runRepoContract resolved to.
 * @param {object} io - Where it goes.
 * @param {readonly string[]} io.argv - The report options, as `--name=value` and `--json`.
 * @param {Readonly<Record<string, string | undefined>>} io.env - The environment, for GITHUB_ACTIONS.
 * @param {string} io.root - The project directory, for report paths.
 * @param {string} [io.location] - The file a report's results point at.
 * @param {Function} io.renderReport - From repo-contract.
 * @param {Function} io.serializeRun - From repo-contract.
 * @param {(line: string) => void} io.log - Prints one line.
 * @param {(line: string) => void} io.warn - Prints one line to stderr.
 * @param {(text: string) => void} io.write - Writes text to stdout as it is.
 * @param {(file: string, text: string) => void} io.writeFile - Writes a file.
 * @param {(file: string, text: string) => void} io.appendFile - Appends to a file.
 * @returns {boolean} Whether a report could not be rendered. It is named through `warn`, nothing is written
 *   for it, and the rest still prints, so the run must fail.
 */
export function printRun(run, io) {
  const option = (name) =>
    io.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3)
  const format = option("format")
  const output = option("output")
  const where = { location: io.location ?? CONFIG, root: io.root }
  let failed = false
  const render = (name) => {
    try {
      return io.renderReport(run, name, where)
    } catch (error) {
      io.warn(
        `Could not write the ${name} report: ${error instanceof Error ? error.message : String(error)}`,
      )
      failed = true
      return undefined
    }
  }
  const report = format === undefined ? undefined : render(format)
  if (report !== undefined && output !== undefined) io.writeFile(output, report)
  const summary = option("summary")
  const summaryText = summary === undefined ? undefined : render("markdown")
  if (summary !== undefined && summaryText !== undefined) io.appendFile(summary, summaryText)
  if (report !== undefined && output === undefined) {
    io.write(report)
    return failed
  }
  if (io.argv.includes("--json")) {
    const { evidence, verdict } = io.serializeRun(run)
    io.log(`{ "evidence": ${evidence.trim()}, "verdict": ${verdict.trim()} }`)
    return failed
  }
  const grouped = io.env.GITHUB_ACTIONS === "true"
  for (const [id, result] of Object.entries(run.verdict.checks)) {
    const label = result.skipped === true ? "SKIP" : result.outcome.toUpperCase()
    const line = `[${label}] ${id}`
    io.log(grouped ? `::group::${line}` : `${line}: ${result.rationale}`)
    if (grouped) io.log(result.rationale.replace(/^(\s*)::/gm, "$1: :"))
    const fix = result.outcome === "pass" ? undefined : result.fix
    if (fix?.command) io.log(`  Fix: ${fix.command}`)
    if (fix?.docs) io.log(`  Docs: ${fix.docs}`)
    if (grouped) io.log("::endgroup::")
  }
  const unfinished = run.verdict.unfinished ?? []
  if (unfinished.length > 0) io.log(`[STOPPED] did not finish: ${unfinished.join(", ")}`)
  return failed
}

/**
 * Runs `repo-contract run`.
 * @param {object} input - Everything the command touches, injected.
 * @param {readonly string[]} input.argv - The arguments after `run`.
 * @param {string} input.cwd - The working directory; `-C` resolves against it.
 * @param {string} input.version - This package's version.
 * @param {(text: string) => void} input.stdout - Writes to standard output.
 * @param {(text: string) => void} input.stderr - Writes to standard error.
 * @param {(file: string) => boolean} input.exists - Whether a path exists.
 * @param {(dir: string) => string | undefined | Promise<string | undefined>} [input.checkDirectory] -
 *   A message when `dir` is unusable. Defaults to `checkDirectory`.
 * @param {(dir: string) => void} input.chdir - Moves the process into the project, where checks run.
 * @param {(dir: string) => void} input.makeDirectory - Creates a folder and any missing parents.
 * @param {Function} input.spawn - The consumer's spawn, which the contract's checks use.
 * @param {Readonly<Record<string, string | undefined>>} input.env - The consumer's environment.
 * @param {() => Promise<{ tiers: object, core: object }>} input.load - Loads repo-contract's library.
 * @param {(manager: string, args: readonly string[]) => Promise<number>} input.runScript - Runs the
 *   package manager with inherited output and resolves to its status.
 * @param {(file: string, text: string) => void} input.writeFile - Writes a report file.
 * @param {(file: string, text: string) => void} input.appendFile - Appends to a summary file.
 * @returns {Promise<number>} The exit status.
 */
export async function runRun(input) {
  const parsed = parseRunArgs(input.argv)
  if (parsed.kind === "help") {
    input.stdout(`${RUN_USAGE}\n`)
    return 0
  }
  if (parsed.kind === "version") {
    input.stdout(`${input.version}\n`)
    return 0
  }
  if (parsed.kind === "error") {
    input.stderr(
      `repo-contract run: ${parsed.message}\nTry 'repo-contract run --help' for more information.\n`,
    )
    return 2
  }
  const { options } = parsed
  try {
    const dir = path.resolve(input.cwd, options.cwd ?? "")
    const directoryProblem = await (input.checkDirectory ?? checkDirectory)(dir)
    if (directoryProblem !== undefined) {
      input.stderr(`repo-contract run: ${directoryProblem}\n`)
      return 1
    }
    const exists = (name) => input.exists(path.join(dir, name))
    const hasConfig = exists(CONFIG)
    if (options.tier === undefined) {
      if (!hasConfig) {
        input.stderr(
          `repo-contract run: there is no ${CONFIG} here. Try a tier with \`npx repo-contract run --tier basic\`, or write a config with \`npx repo-contract init --preset basic\`.\n`,
        )
        return 2
      }
      input.chdir(dir)
      // Awaited, so a failure to start reaches the catch below.
      return await input.runScript(packageManagerFor(exists), [
        "run",
        "contract",
        "--",
        ...options.forward,
      ])
    }
    const { tiers, core } = await input.load()
    input.chdir(dir)
    // As the runner init writes does: some tools write into reports/ without creating it.
    input.makeDirectory(path.join(dir, "reports"))
    const config = core.defineRepoContract({
      spawn: input.spawn,
      env: input.env,
      ...tiers[getTierFactoryName(options.tier)](),
    })
    const run = await core.runRepoContract(config)
    const lines = []
    const reportFailed = printRun(run, {
      argv: options.forward,
      env: input.env,
      root: dir,
      location: "package.json",
      renderReport: core.renderReport,
      serializeRun: core.serializeRun,
      log: (line) => lines.push(`${line}\n`),
      warn: (line) => input.stderr(`repo-contract run: ${line}\n`),
      write: (text) => lines.push(text),
      writeFile: input.writeFile,
      appendFile: input.appendFile,
    })
    input.stdout(lines.join(""))
    input.stderr(
      hasConfig
        ? `This ran tier ${options.tier}, not ${CONFIG}. To keep it, spread ${getTierFactoryName(options.tier)}() from repo-contract/tiers in that file.\n`
        : `To keep this contract, run \`npx repo-contract init --preset ${options.tier}\`. It writes the config, the runner and the contract script.\n`,
    )
    return run.verdict.passed && !reportFailed ? 0 : 1
  } catch (error) {
    input.stderr(
      `repo-contract run: failed: ${error instanceof Error ? error.message : String(error)}\n`,
    )
    return 1
  }
}
