// What `repo-contract security-network` and `repo-contract suppression-governance` share: the
// option grammar, loading the project's own TypeScript, and printing the scan's evidence as JSON.
// All input and output is injected, so a unit test needs no process, repository or compiler.
// The evidence goes to stdout and diagnostics to stderr. Exit status: 0 when the scan finished,
// 1 when it could not run or its registry could not be used, 2 for a usage error.

import path from "node:path"
import { checkDirectory, commandDirectory, messageOf, parseCommandOptions } from "./cli-options.mjs"

/**
 * @param {string} value - A path given on the command line.
 * @returns {boolean} Whether it names a place inside the repository: relative, with no `..` segment.
 */
function isInsideRepository(value) {
  const posix = value.replaceAll("\\", "/")
  return (
    !path.posix.isAbsolute(posix) && !/^[A-Za-z]:/.test(posix) && !posix.split("/").includes("..")
  )
}

/**
 * Parses the arguments after a scan command.
 * @param {readonly string[]} argv - The arguments.
 * @param {{ sources: readonly string[], registry: string }} defaults - What the options default to.
 * @returns {object} `help`, `version`, a usage `error`, or the options to run with.
 */
export function parseScanArgs(argv, defaults) {
  const parsed = parseCommandOptions(argv, {
    // -C matches every other repo-contract command. --json is accepted for the same reason: the
    // evidence is always JSON, so it changes nothing.
    values: { "--cwd": "cwd", "-C": "cwd", "--registry": "registry" },
    repeated: { "--source": "sources" },
    flags: { "--json": "json", "--dry-run": "dryRun" },
  })
  if (parsed.kind !== "run") return parsed
  const { cwd, registry = defaults.registry, sources, dryRun } = parsed.options
  for (const [option, value] of [
    ["--registry", registry],
    ...sources.map((source) => ["--source", source]),
  ]) {
    if (!isInsideRepository(value)) {
      return {
        kind: "error",
        message: `option '${option}' needs a path inside the repository, not '${value}'`,
      }
    }
  }
  return {
    kind: "run",
    options: {
      registry,
      sources: sources.length === 0 ? [...defaults.sources] : sources,
      ...(cwd === undefined ? {} : { cwd }),
      ...(dryRun === true ? { dryRun: true } : {}),
    },
  }
}

/**
 * The same capabilities, with a registry write that writes nothing and reports success, so a
 * `--dry-run` scan reports exactly what a real one would. It holds nothing either: a hold creates
 * the registry's folder and a lock file.
 * @param {object} capabilities - What `createCapabilities` built.
 * @returns {object} A copy whose `writeRegistry` does nothing and that has no `holdRegistry`.
 */
function withoutWrites(capabilities) {
  return {
    ...capabilities,
    writeRegistry: () => Promise.resolve({ ok: true }),
    holdRegistry: undefined,
  }
}

/**
 * Runs one scan command.
 * @param {object} input - Everything the command touches, injected.
 * @param {readonly string[]} input.argv - The arguments after the command name.
 * @param {string} input.cwd - The working directory.
 * @param {string} input.version - This package's version.
 * @param {(text: string) => void} input.stdout - Writes to standard output.
 * @param {(text: string) => void} input.stderr - Writes to standard error.
 * @param {(dir: string) => string | undefined | Promise<string | undefined>} [input.checkDirectory]
 *   - Checks the `--cwd` directory without throwing: `undefined`, or a message. Defaults to `checkDirectory`.
 * @param {(dir: string) => Promise<object>} input.loadTypeScript - Loads the project's TypeScript.
 * @param {(dir: string) => object} input.createCapabilities - Builds the file and registry access for a directory.
 * @param {object} spec - What distinguishes the command.
 * @param {string} spec.name - The command's name.
 * @param {string} spec.usage - Its `--help` text.
 * @param {{ sources: readonly string[], registry: string }} spec.defaults - Its option defaults.
 * @param {(options: object) => object} spec.scan - Runs the engine: takes `{ ts, sources, registryPath, capabilities }`.
 * @param {(evidence: object) => boolean} spec.failed - Whether the evidence says the scan could not finish.
 * @param {(evidence: object) => string | undefined} spec.notice - A note for stderr, or `undefined`.
 * @returns {Promise<number>} The exit status.
 */
export async function runScanCommand(input, spec) {
  const { name } = spec
  const parsed = parseScanArgs(input.argv, spec.defaults)
  if (parsed.kind === "help") {
    input.stdout(`${spec.usage}\n`)
    return 0
  }
  if (parsed.kind === "version") {
    input.stdout(`${input.version}\n`)
    return 0
  }
  if (parsed.kind === "error") {
    input.stderr(
      `repo-contract ${name}: ${parsed.message}\nTry 'repo-contract ${name} --help' for more information.\n`,
    )
    return 2
  }

  const { options } = parsed
  const dir = commandDirectory(input.cwd, options.cwd)
  let directoryProblem
  try {
    directoryProblem = await (input.checkDirectory ?? checkDirectory)(dir)
  } catch (error) {
    input.stderr(`repo-contract ${name}: failed: ${messageOf(error)}\n`)
    return 1
  }
  if (directoryProblem !== undefined) {
    input.stderr(`repo-contract ${name}: ${directoryProblem}\n`)
    return 1
  }
  let ts
  try {
    ts = await input.loadTypeScript(dir)
  } catch (error) {
    input.stderr(
      `repo-contract ${name}: could not load TypeScript from ${dir}: ${messageOf(error)}\nInstall it with: npm install --save-dev typescript\n`,
    )
    return 1
  }
  if (typeof ts?.createSourceFile !== "function") {
    input.stderr(
      `repo-contract ${name}: the installed TypeScript has no compiler API (TypeScript 7 does not); install typescript@6 or earlier\n`,
    )
    return 1
  }

  let evidence
  try {
    evidence = await spec.scan({
      ts,
      sources: options.sources,
      registryPath: options.registry,
      capabilities: options.dryRun
        ? withoutWrites(input.createCapabilities(dir))
        : input.createCapabilities(dir),
    })
  } catch (error) {
    input.stderr(`repo-contract ${name}: failed: ${messageOf(error)}\n`)
    return 1
  }
  const notice = spec.notice(evidence)
  if (options.dryRun) {
    const would = notice === undefined ? "" : ` Without --dry-run: ${notice}`
    input.stderr(`repo-contract ${name}: --dry-run: the registry was not written.${would}\n`)
  } else if (notice !== undefined) input.stderr(`${notice}\n`)
  input.stdout(`${JSON.stringify(evidence)}\n`)
  return spec.failed(evidence) ? 1 : 0
}
