// `repo-contract init`: scaffold repo-contract.config.mts and scripts/contract.mjs, and wire
// "scripts.contract" into package.json. It reads no environment and spawns nothing itself: it reads
// the local package.json and writes local files. With --install it asks an injected `run` to install
// the tools. argv, stdout, stderr, `run` and the tier catalog are injected, so unit tests call it
// in-process; bin/repo-contract.mjs wires the production ones.
// Exit status: 0 when it ran, 1 when it could not, 2 for a usage error.

import {
  closeSync,
  constants,
  fstatSync,
  ftruncateSync,
  lstatSync,
  openSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { getHasPath, statIfPresent } from "./fs-present.mjs"
import { createFileWithin } from "./no-follow.mjs"
import path from "node:path"
import {
  AGENT_COMMAND,
  DIST_OUTPUT,
  PUBLISHED_PACKAGE,
  NPM_LOCKFILE,
  QUICK_START_BLOCK,
  NPM_SCRIPT,
  TIER_ONLY_PRESETS,
  TIER_PRESET_NAMES,
  TIER_CHECK_PRESETS,
  TOOL_CONFIG_PACKAGES,
  detectPresets,
  getTierFactoryName,
  installCommand,
  installSpecs,
  missingTierTools,
  packageManagerFor,
  runCommandFor,
  unsupportedLockfileNotice,
} from "./preset-catalog.mjs"
import {
  TOOL_CONFIGS,
  buildAgentsFile,
  buildConfigTemplate,
  buildGithubWorkflow,
  buildTierConfigTemplate,
  CONTRACT_RUNNER_TEMPLATE,
  tierInitHeadline,
} from "./templates.mjs"
import { checkDirectory, commandDirectory } from "./cli-options.mjs"
import { patchContractScript } from "./package-json-patch.mjs"

export const INIT_USAGE = `Usage: repo-contract init [--preset <tier>] [--install] [--ci <provider>] [--agents] [--dry-run] [-C <dir>]

Scaffolds repo-contract.config.mts and scripts/contract.mjs, wires "scripts.contract" into
package.json, and writes a minimal config for each tool the config runs that has none
(.prettierrc.json and .prettierignore, tsconfig.json, eslint.config.mjs, vitest.config.ts,
knip.json, .secretlintrc.json). It never overwrites a file. init runs no check; run them
afterwards with \`npm run contract\`.

Without --preset, the config lists one preset per tool your package.json declares as a
devDependency. coverage, crap and mutation are left to the tiers, which order them.

Options:
  --preset <tier>  Spread one tier instead: basic, app, library or strict. The output names each
                   tool the tier runs that package.json does not declare.
  --install        Install the tools the tier needs that devDependencies lack, at the versions the
                   presets are tested with, with the package manager your lockfile names (npm when
                   there is none). Without --preset it uses the basic tier.
  --ci <provider>  Write a workflow that runs the contract: github (.github/workflows/contract.yml)
                   or none. Default: none. Any other CI can run the contract script and read its
                   SARIF or JUnit report.
  --agents         Write AGENTS.md: how a coding agent runs the contract and reads each failure.
  --dry-run        Print every file and package.json change, and the install command, and write
                   nothing.
  -C <dir>         Run as if started in <dir>
  -h, --help       Show this help
  -V, --version    Print the version`

/** Where GUIDE.md shows the AGENTS.md section, for a project that already has the file. */
export const AGENTS_GUIDE =
  "https://github.com/MaverickCER/repo-contract/blob/main/GUIDE.md#agentsmd-for-coding-agents"

/** Where GUIDE.md explains the tiers; the last line `init` prints. */
export const TIERS_GUIDE = "https://github.com/MaverickCER/repo-contract/blob/main/GUIDE.md#tiers"

const CONTRACT_SCRIPT_VALUE = "tsx scripts/contract.mjs"

/** The line after every init failure: doctor finds each other setup problem at once. */
const DOCTOR_SETUP_HINT =
  "Run `repo-contract doctor --setup` to list every setup problem and the command that fixes it."

// Windows has no O_NOFOLLOW; there refuseLink's lstat still runs first.
const NO_FOLLOW = constants.O_NOFOLLOW ?? 0

/**
 * Opens a file without following a link at its last component, so a link swapped in after
 * refuseLink still fails, and runs `use` on that handle.
 * @template T
 * @param {string} target - The file.
 * @param {number} flags - Open flags; no-follow is added.
 * @param {(fd: number) => T} use - Reads or writes through the handle.
 * @returns {T} What `use` returns.
 * @throws {Error} When the path is a link or not a regular file.
 */
function withRegularFile(target, flags, use) {
  let fd
  try {
    fd = openSync(target, flags | NO_FOLLOW)
  } catch (error) {
    if (error.code === "ELOOP") {
      throw new Error(`${target} is a link; init does not read or write through links.`)
    }
    throw error
  }
  try {
    if (!fstatSync(fd).isFile()) throw new Error(`${target} is not a regular file.`)
    return use(fd)
  } finally {
    closeSync(fd)
  }
}

/**
 * @param {string} target - A file to read.
 * @returns {string} Its UTF-8 text, read through a handle that did not follow a link.
 */
function readNoFollow(target) {
  return withRegularFile(target, constants.O_RDONLY, (fd) => readFileSync(fd, "utf8"))
}

/**
 * @param {string} target - An existing file to replace the content of.
 * @param {string} text - The new content.
 */
function overwriteNoFollow(target, text) {
  // Truncated through the handle: Windows refuses O_TRUNC without O_CREAT with EINVAL.
  withRegularFile(target, constants.O_WRONLY, (fd) => {
    ftruncateSync(fd, 0)
    writeFileSync(fd, text)
  })
}

/**
 * @param {string} target - A path `init` is about to read or write.
 * @throws {Error} When the path is a link: a cloned repository can point it anywhere.
 */
function refuseLink(target) {
  // A dangling link counts too; a path that is not there at all does not.
  if (lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Error(`${target} is a link; init does not read or write through links.`)
  }
}

/**
 * Reads and validates the consumer's package.json at `cwd`. It throws when the file is missing,
 * unparsable, or not an object, with a message meant for printing without a stack trace. Each
 * such failure is a preflight failure, so nothing is written.
 * @param {string} cwd - Directory `init` was invoked from.
 * @returns {{ packageJsonPath: string, text: string, parsed: Record<string, any> }} The parsed
 * package.json content and its raw source text.
 */
function readPackageJson(cwd) {
  const packageJsonPath = path.join(cwd, "package.json")
  if (!getHasPath(packageJsonPath)) {
    throw new Error(`no package.json found at ${packageJsonPath}. Run \`npm init\` first.`)
  }
  refuseLink(packageJsonPath)
  const text = readNoFollow(packageJsonPath)
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new Error(`package.json at ${packageJsonPath} is not valid JSON: ${error.message}`)
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`package.json at ${packageJsonPath} must contain a top-level object.`)
  }
  return { packageJsonPath, text, parsed }
}

/**
 * Preflight-checks the two scaffold targets: neither may already exist as a directory, and
 * `scripts/`'s path must not be blocked by a non-directory file. A failure here means `init`
 * performs zero writes, rather than discovering a problem partway through.
 * @param {string} cwd - Directory `init` was invoked from.
 * @returns {{ configPath: string, scriptsDir: string, runnerPath: string }} The absolute paths of
 * the two scaffold targets.
 */
function preflight(cwd) {
  const configPath = path.join(cwd, "repo-contract.config.mts")
  const scriptsDir = path.join(cwd, "scripts")
  const runnerPath = path.join(scriptsDir, "contract.mjs")

  refuseLink(scriptsDir)

  if (statIfPresent(configPath)?.isDirectory() === true) {
    throw new Error(`${configPath} already exists and is a directory.`)
  }
  if (statIfPresent(scriptsDir)?.isDirectory() === false) {
    throw new Error(`${scriptsDir} already exists and is not a directory.`)
  }
  if (statIfPresent(runnerPath)?.isDirectory() === true) {
    throw new Error(`${runnerPath} already exists and is a directory.`)
  }

  return { configPath, scriptsDir, runnerPath }
}

const CI_PROVIDERS = ["github", "none"]

/**
 * Reads the value of `--name value` or `--name=value`.
 * @param {readonly string[]} argv - The arguments.
 * @param {number} index - Where the option is.
 * @param {string} name - The option, with its dashes.
 * @returns {{ value: string, next: number } | undefined} The value and the index after it, or
 * `undefined` when the option has none.
 */
function readValue(argv, index, name) {
  const equals = argv[index].startsWith(`${name}=`)
  const value = equals ? argv[index].slice(name.length + 1) : argv[index + 1]
  if (value === undefined || value === "" || value.startsWith("-")) return undefined
  return { value, next: index + (equals ? 1 : 2) }
}

/**
 * Parses the arguments after `init`.
 * @param {readonly string[]} argv - The arguments.
 * @returns {{ kind: "help" } | { kind: "version" } | { kind: "error", message: string } | { kind: "run", tier?: import("./preset-catalog.mjs").TierPresetName, install: boolean, dryRun: boolean, agents: boolean, ci: string, cwd?: string }} What to do.
 */
export function parseInitArgs(argv) {
  if (argv.includes("--help") || argv.includes("-h")) return { kind: "help" }
  if (argv.includes("--version") || argv.includes("-V")) return { kind: "version" }
  let tier
  let ci
  let cwd
  let install = false
  let dryRun = false
  let agents = false
  // A `for...of` over the entries cannot loop forever, whatever the body does to its position.
  let next = 0
  for (const [index, arg] of argv.entries()) {
    if (index < next) continue
    if (arg === "--install" || arg === "--dry-run" || arg === "--agents") {
      if (arg === "--install") install = true
      else if (arg === "--agents") agents = true
      else dryRun = true
      continue
    }
    const name =
      arg === "--ci" || arg.startsWith("--ci=")
        ? "--ci"
        : arg === "-C" || arg.startsWith("-C=")
          ? "-C"
          : "--preset"
    if (arg !== name && !arg.startsWith(`${name}=`)) {
      return { kind: "error", message: `unknown option '${arg}'` }
    }
    const read = readValue(argv, index, name)
    if (read === undefined) return { kind: "error", message: `option '${name}' needs a value` }
    next = read.next
    if (name === "-C") {
      if (cwd !== undefined) return { kind: "error", message: "give -C only once" }
      cwd = read.value
    } else if (name === "--ci") {
      if (ci !== undefined) return { kind: "error", message: "give --ci only once" }
      if (!CI_PROVIDERS.includes(read.value)) {
        return {
          kind: "error",
          message: `'${read.value}' is not a CI provider: choose ${CI_PROVIDERS.join(", ")}`,
        }
      }
      ci = read.value
    } else {
      if (tier !== undefined) return { kind: "error", message: "give --preset only once" }
      // `find` returns the matching tier name, so `tier` holds one of the four names, not any string.
      const named = TIER_PRESET_NAMES.find((name) => name === read.value)
      if (named === undefined) {
        return {
          kind: "error",
          message: `'${read.value}' is not a tier: choose ${TIER_PRESET_NAMES.join(", ")}`,
        }
      }
      tier = named
    }
  }
  return {
    kind: "run",
    tier,
    install,
    dryRun,
    agents,
    ci: ci ?? "none",
    ...(cwd === undefined ? {} : { cwd }),
  }
}

/**
 * Why `init` left a preset out, as its "Not detected" line says it.
 * @param {string} preset - The preset left out.
 * @param {string | readonly string[]} dependency - The preset's PRESET_DEPENDENCIES value.
 * @returns {string} The reason.
 */
function skipReason(preset, dependency) {
  if (TIER_ONLY_PRESETS.has(preset)) {
    const tier = preset === "coverage" ? "app" : "strict"
    return `a tier orders it after the tests; use \`repo-contract init --preset ${tier}\``
  }
  if (dependency === DIST_OUTPUT) return "package.json names no dist/ build output"
  if (dependency === AGENT_COMMAND)
    return "runs the AI agent you name; see GUIDE.md#ai-review-checks"
  if (dependency === PUBLISHED_PACKAGE) return "package.json is private, so npm never publishes it"
  if (dependency === QUICK_START_BLOCK)
    return "runs the README block you mark; see GUIDE.md#presets"
  if (dependency === NPM_LOCKFILE)
    return "checks SBOM documents you write and commit first; see GUIDE.md#keep-an-sbom-current"
  if (dependency === NPM_SCRIPT) return "runs the npm script you name; see GUIDE.md#presets"
  return `${dependency} not installed`
}

/**
 * Renders what `init` did, as it prints it.
 * @param {object} outcome - What `init` did.
 * @param {boolean} outcome.configCreated - Whether the config was written.
 * @param {boolean} outcome.runnerCreated - Whether the runner was written.
 * @param {string} outcome.scriptStatus - `created`, `unchanged`, `conflict` or `tsx-missing`.
 * @param {readonly string[]} outcome.detected - The presets a flat config lists.
 * @param {readonly { preset: string, dependency: string | readonly string[] }[]} outcome.skipped -
 * The presets a flat config leaves out.
 * @param {boolean} outcome.flat - Whether `init` ran without `--preset`.
 * @param {readonly string[]} outcome.headline - The opening lines.
 * @param {{ name: string, checks: readonly string[], missing: readonly { check: string, dependency: string }[] } | undefined} outcome.tier -
 * The tier the config on disk spreads, its checks, and its tools package.json does not declare.
 * @param {string} outcome.rerun - The command line that runs `init` again.
 * @param {readonly { path: string, created: boolean }[]} outcome.extraFiles - The tool configs
 * and the workflow `init` wrote or kept.
 * @param {readonly string[]} outcome.installed - The `name@range` arguments it installed.
 * @param {string} outcome.manager - The package manager it used.
 * @param {string} outcome.runCommand - The command line that runs the contract.
 * @returns {string} The report, without a final newline.
 */
export function renderInitReport({
  configCreated,
  runnerCreated,
  scriptStatus,
  detected,
  skipped,
  flat,
  headline,
  tier,
  rerun,
  extraFiles,
  installed,
  manager,
  runCommand,
}) {
  const lines = [...headline, ""]

  if (installed.length > 0) {
    lines.push(`Installed with ${manager}:`)
    for (const spec of installed) lines.push(`  ✓ ${spec}`)
    lines.push("")
  }

  const createdFiles = []
  const skippedFiles = []
  if (configCreated) createdFiles.push("repo-contract.config.mts")
  else skippedFiles.push("repo-contract.config.mts (already exists)")
  if (runnerCreated) createdFiles.push("scripts/contract.mjs")
  else skippedFiles.push("scripts/contract.mjs (already exists)")
  for (const file of extraFiles) {
    if (file.created) createdFiles.push(file.path)
    else if (file.path === "AGENTS.md")
      skippedFiles.push(`AGENTS.md (already exists; add the section in ${AGENTS_GUIDE})`)
    else skippedFiles.push(`${file.path} (already exists)`)
  }

  if (createdFiles.length > 0) {
    lines.push("Created:")
    for (const file of createdFiles) lines.push(`  ✓ ${file}`)
    lines.push("")
  }
  if (skippedFiles.length > 0) {
    lines.push("Skipped:")
    for (const file of skippedFiles) lines.push(`  - ${file}`)
    lines.push("")
  }

  if (scriptStatus === "created") lines.push('Added "scripts.contract" to package.json.', "")
  else if (scriptStatus === "unchanged")
    lines.push('"scripts.contract" already set to this value.', "")
  else if (scriptStatus === "tsx-missing")
    lines.push(
      `Skipped "scripts.contract": install tsx as a devDependency, then run \`${rerun}\` again.`,
      "",
    )
  else
    lines.push(
      '"scripts.contract" already exists with a different value, so it was left untouched.',
      "",
    )

  if (flat) {
    lines.push("Detected:")
    for (const preset of detected) lines.push(`  ✓ ${preset}`)
    lines.push("")

    if (skipped.length > 0) {
      lines.push("Not detected (install the tool to add its check):")
      for (const { preset, dependency } of skipped)
        lines.push(`  - ${preset} (${skipReason(preset, dependency)})`)
      lines.push("")
    }
  } else if (tier !== undefined) {
    lines.push(
      `Tier ${tier.name} runs ${tier.checks.length} checks: ${tier.checks.join(", ")}.`,
      "",
    )
    if (tier.missing.length > 0) {
      lines.push(
        `Not installed (add each as a devDependency, or turn its check off with ${getTierFactoryName(tier.name)}({ <Check>: false })):`,
      )
      for (const { check, dependency } of tier.missing)
        lines.push(`  - ${check} needs ${dependency}`)
      lines.push("")
    }
  }

  lines.push("Next:")
  if (scriptStatus === "tsx-missing") {
    lines.push("  npm install --save-dev tsx", `  npx ${rerun}`)
  }
  lines.push(`  ${runCommand}`, "  npx repo-contract explain", `  ${TIERS_GUIDE}`)

  return lines.join("\n")
}

/**
 * @param {string} target - A path whose parent directories are known to be directories: a file in the
 *   project directory, or the workflow once preflightParents has passed it.
 * @returns {boolean} Whether anything is there, a dangling link included.
 * @throws {Error} Any lstat error but a missing entry.
 */
function present(target) {
  return lstatSync(target, { throwIfNoEntry: false }) !== undefined
}

/**
 * The files `init` adds beyond the config and the runner: a minimal config for each tool the
 * config runs, then the CI workflow, then AGENTS.md.
 * @param {string} cwd - The project directory.
 * @param {readonly string[]} presetsRun - The presets the config runs.
 * @param {string} ci - `github` or `none`.
 * @param {import("./preset-catalog.mjs").PackageManager} manager - The package manager.
 * @param {boolean} agents - Whether to add AGENTS.md.
 * @returns {{ path: string, content: string, exists: boolean, packages: readonly string[] }[]}
 * One entry per file, `exists` when the project already has it (or an alternate name for it).
 */
function extraFilesPlan(cwd, presetsRun, ci, manager, agents) {
  const plan = TOOL_CONFIGS.filter(({ preset }) => presetsRun.includes(preset)).map((config) => {
    const found = [config.file, ...config.alternates].find((name) => present(path.join(cwd, name)))
    return {
      path: found ?? config.file,
      content: config.content,
      exists: found !== undefined,
      packages: TOOL_CONFIG_PACKAGES[config.preset],
    }
  })
  const runCommand = runCommandFor(manager)
  const workflow =
    ci === "github"
      ? {
          path: ".github/workflows/contract.yml",
          content: buildGithubWorkflow(manager, runCommand),
        }
      : undefined
  if (workflow !== undefined) {
    // Before the look at the workflow's path, so a file where a directory belongs is refused in words.
    preflightParents(cwd, [workflow])
    plan.push({ ...workflow, exists: present(path.join(cwd, workflow.path)), packages: [] })
  }
  if (agents) {
    const content = buildAgentsFile(runCommand)
    plan.push({
      path: "AGENTS.md",
      content,
      exists: present(path.join(cwd, "AGENTS.md")),
      packages: [],
    })
  }
  return plan
}

/**
 * Refuses a link or a file where a directory of the workflow's path must be.
 * @param {string} cwd - The project directory.
 * @param {readonly { path: string }[]} plan - The files to write.
 * @throws {Error} When a parent directory is a link or not a directory.
 */
function preflightParents(cwd, plan) {
  for (const { path: file } of plan) {
    const parts = file.split("/").slice(0, -1)
    // A `for...of` cannot loop forever, whatever a change to its bound would do.
    for (const depth of parts.keys()) {
      const dir = path.join(cwd, ...parts.slice(0, depth + 1))
      refuseLink(dir)
      if (statIfPresent(dir)?.isDirectory() === false) {
        throw new Error(`${dir} already exists and is not a directory.`)
      }
    }
  }
}

/**
 * @param {{ name: "basic" | "app" | "library" | "strict", checksOf: (name: string) => readonly string[] } | undefined} tier - The tier.
 * @param {Record<string, any>} parsed - The parsed package.json.
 * @returns {string[]} The presets the config will run.
 */
function presetsOf(tier, parsed) {
  if (tier === undefined) return detectPresets(parsed).detected
  const checks = tier.checksOf(tier.name)
  // Only membership matters to the caller, so the presets come in the table's order.
  return Object.entries(TIER_CHECK_PRESETS)
    .filter(([check]) => checks.includes(check))
    .map(([, preset]) => preset)
}

/**
 * The packages `--install` adds: the tier's missing tools, what the generated configs import, tsx
 * for the contract script, and repo-contract for the runner.
 * @param {Record<string, any>} parsed - The parsed package.json.
 * @param {{ name: "basic" | "app" | "library" | "strict", checksOf: (name: string) => readonly string[] }} tier - The tier: the one asked for, else basic,
 * which runInit picks whenever `--install` is given.
 * @param {readonly { exists: boolean, packages: readonly string[] }[]} plan - The extra files.
 * @returns {string[]} Package names, each once, none already declared.
 */
function packagesToInstall(parsed, tier, plan) {
  const tierTools = missingTierTools(tier.checksOf(tier.name), parsed).map(
    ({ dependency }) => dependency,
  )
  const wanted = [
    ...tierTools,
    ...plan.filter(({ exists }) => !exists).flatMap(({ packages }) => packages),
    "tsx",
    "repo-contract",
  ]
  const declared = { ...parsed.dependencies, ...parsed.devDependencies }
  return [...new Set(wanted)].filter((name) => !Object.hasOwn(declared, name))
}

/**
 * Renders what `init --dry-run` would do.
 * @param {object} plan - What `init` would do.
 * @param {readonly { path: string, exists: boolean }[]} plan.files - Every file it would write.
 * @param {string} plan.scriptStatus - What it would do to "scripts.contract".
 * @param {{ command: string, args: readonly string[] } | undefined} plan.install - The install
 * command it would run.
 * @param {string} plan.manager - The package manager.
 * @returns {string} The report, without a final newline.
 */
export function renderDryRunReport({ files, scriptStatus, install, manager }) {
  const lines = ["repo-contract init --dry-run: nothing was written.", ""]
  const created = files.filter(({ exists }) => !exists)
  const kept = files.filter(({ exists }) => exists)
  if (created.length > 0) {
    lines.push("Would create:")
    for (const file of created) lines.push(`  + ${file.path}`)
    lines.push("")
  }
  if (kept.length > 0) {
    lines.push("Would skip (already exists):")
    for (const file of kept) lines.push(`  - ${file.path}`)
    lines.push("")
  }
  lines.push(
    scriptStatus === "created"
      ? `package.json: would add "scripts.contract": "${CONTRACT_SCRIPT_VALUE}"`
      : scriptStatus === "tsx-missing"
        ? "package.json: no change, tsx is not a devDependency; add --install or install tsx"
        : scriptStatus === "unchanged"
          ? 'package.json: no change, "scripts.contract" already has this value'
          : 'package.json: no change, "scripts.contract" already has a different value',
  )
  if (install !== undefined) {
    lines.push(
      "",
      `Would install with ${manager}:`,
      `  ${[install.command, ...install.args].join(" ")}`,
    )
  }
  return lines.join("\n")
}

/**
 * Writes the scaffold and works out what to report.
 * @param {object} input - What to scaffold.
 * @param {string} input.cwd - Directory `init` was invoked from.
 * @param {{ name: "basic" | "app" | "library" | "strict", checksOf: (name: string) => readonly string[] } | undefined} input.tier - The
 * tier to spread, and how to list a tier's check ids; `undefined` for the flat, detected config.
 * @param {readonly string[]} input.argv - The arguments after `init`, valid by now. The rerun hint
 * repeats them, so a missing tsx never costs the user their `--preset`.
 * @param {{ install: boolean, dryRun: boolean, ci: string, agents: boolean }} input.options - The flags.
 * @param {(command: string, args: readonly string[], cwd: string) => Promise<number>} input.run -
 * Runs a program with an argument array and no shell; resolves to its exit status.
 * @param {import("./templates.mjs").GeneratedConfigLines} input.lines - The generated config's `spawn`
 * import and `env` entry.
 * @returns {Promise<{ dryRun: Parameters<typeof renderDryRunReport>[0] } | { report: Parameters<typeof renderInitReport>[0] }>}
 * What `init` did, or would do.
 */
async function scaffold({ cwd, tier, argv, options, run, lines }) {
  const first = readPackageJson(cwd)
  const { configPath, runnerPath } = preflight(cwd)
  const manager = packageManagerFor((name) => present(path.join(cwd, name)))
  const extras = extraFilesPlan(
    cwd,
    presetsOf(tier, first.parsed),
    options.ci,
    manager,
    options.agents,
  )

  const names = options.install ? packagesToInstall(first.parsed, tier, extras) : []
  const specs = installSpecs(names)
  const command = specs.length > 0 ? installCommand(manager, specs) : undefined

  // An installed tsx counts: the install runs before the script is wired.
  const tsxAfterInstall =
    Object.hasOwn(first.parsed.devDependencies ?? {}, "tsx") || options.install
  // Always compute (and, for a malformed "scripts" field, validate) the package.json patch
  // before writing anything else. A failure here must mean zero writes, never a config/runner
  // file left behind with no matching package.json change. Computing it writes nothing.
  const firstPatch = patchContractScript(first.text, CONTRACT_SCRIPT_VALUE)

  if (options.dryRun) {
    return {
      dryRun: {
        files: [
          { path: "repo-contract.config.mts", exists: present(configPath) },
          { path: "scripts/contract.mjs", exists: present(runnerPath) },
          ...extras,
        ],
        scriptStatus:
          firstPatch.status === "created" && !tsxAfterInstall ? "tsx-missing" : firstPatch.status,
        install: command,
        manager,
      },
    }
  }

  let installed = []
  let current = first
  if (command !== undefined) {
    const status = await run(command.command, command.args, cwd)
    if (status !== 0) {
      throw new Error(
        `${manager} exited with status ${status}. Fix its error above, then run \`repo-contract init ${argv.join(" ")}\` again.`,
      )
    }
    installed = specs
    current = readPackageJson(cwd)
  }
  const { packageJsonPath, text, parsed } = current
  const { detected, skipped } = detectPresets(parsed)
  const tsxInstalled = Object.hasOwn(parsed.devDependencies ?? {}, "tsx")
  // Only writing a brand-new value is gated on tsx: a generated "scripts.contract" that shells
  // out to a missing tsx would fail on its first run.
  const patch = patchContractScript(text, CONTRACT_SCRIPT_VALUE)
  const writeNewScript = patch.status === "created" && tsxInstalled

  // Each file is created below cwd without following a link on the way, so a directory swapped for a link after
  // preflight fails the write instead of sending it outside the project.
  const configCreated = createFileWithin(
    cwd,
    path.relative(cwd, configPath),
    tier === undefined
      ? buildConfigTemplate(detected, lines)
      : buildTierConfigTemplate(tier.name, lines),
  )
  const runnerCreated = createFileWithin(
    cwd,
    path.relative(cwd, runnerPath),
    CONTRACT_RUNNER_TEMPLATE,
  )
  const extraFiles = extras.map(({ path: file, content }) => {
    return { path: file, created: createFileWithin(cwd, file, content) }
  })

  if (writeNewScript) {
    overwriteNoFollow(packageJsonPath, patch.text)
  }

  const scriptStatus = patch.status === "created" && !writeNewScript ? "tsx-missing" : patch.status
  // A kept config is described by the tier it spreads, which may not be the one asked for.
  const headline =
    tier === undefined
      ? { lines: ["repo-contract initialized"], tier: undefined }
      : tierInitHeadline(tier.name, configCreated ? undefined : readNoFollow(configPath))
  const keptChecks = headline.tier === undefined ? undefined : tier.checksOf(headline.tier)
  return {
    report: {
      configCreated,
      runnerCreated,
      scriptStatus,
      detected,
      skipped,
      flat: tier === undefined,
      headline: headline.lines,
      tier:
        keptChecks === undefined
          ? undefined
          : {
              name: headline.tier,
              checks: keptChecks,
              missing: missingTierTools(keptChecks, parsed),
            },
      rerun: ["repo-contract", "init", ...argv].join(" "),
      extraFiles,
      installed,
      manager,
      runCommand: runCommandFor(manager),
    },
  }
}

/**
 * Runs `repo-contract init`.
 * @param {object} input - Everything the command takes, injected.
 * @param {readonly string[]} input.argv - The arguments after `init`.
 * @param {string} input.cwd - The directory `init` was started in; `-C` is resolved against it.
 * @param {string} [input.version] - The package version, printed for `-V`.
 * @param {{ spawnImport: string, envEntry: string }} input.capabilityLines - The generated config's
 * `spawn` import and `env` entry, as bin/repo-contract.mjs holds them.
 * @param {(text: string) => void} input.stdout - Writes to standard output.
 * @param {(text: string) => void} input.stderr - Writes to standard error.
 * @param {() => Promise<{ getTierChecks: (name: string) => readonly string[] }>} input.loadTiers -
 * Loads repo-contract/tiers; called only with `--preset` or `--install`.
 * @param {(command: string, args: readonly string[], cwd: string) => Promise<number>} input.run -
 * Runs a program with an argument array and no shell, and resolves to its exit status. Called
 * only with `--install`.
 * @returns {Promise<number>} The exit status.
 */
export async function runInit(input) {
  const parsed = parseInitArgs(input.argv)
  if (parsed.kind === "help") {
    input.stdout(`${INIT_USAGE}\n`)
    return 0
  }
  if (parsed.kind === "version") {
    input.stdout(`${input.version ?? "unknown"}\n`)
    return 0
  }
  if (parsed.kind === "error") {
    input.stderr(
      `repo-contract init: ${parsed.message}\nTry 'repo-contract init --help' for more information.\n`,
    )
    return 2
  }

  const dir = commandDirectory(input.cwd, parsed.cwd)
  const directoryProblem = checkDirectory(dir)
  if (directoryProblem !== undefined) {
    input.stderr(`repo-contract init: ${directoryProblem}\n`)
    return 1
  }

  const notice = unsupportedLockfileNotice((name) => present(path.join(dir, name)))
  if (notice !== undefined) input.stderr(`${notice}\n`)

  try {
    // --install needs a tier to know which tools to install; basic is the loosest.
    const tierName = parsed.tier ?? (parsed.install ? "basic" : undefined)
    let tier
    if (tierName !== undefined) {
      const { getTierChecks } = await input.loadTiers()
      tier = { name: tierName, checksOf: getTierChecks }
    }
    const result = await scaffold({
      cwd: dir,
      tier,
      argv: input.argv,
      options: parsed,
      run: input.run,
      lines: input.capabilityLines,
    })
    input.stdout(
      `${"dryRun" in result ? renderDryRunReport(result.dryRun) : renderInitReport(result.report)}\n`,
    )
    return 0
  } catch (error) {
    input.stderr(`repo-contract init failed: ${error.message}\n${DOCTOR_SETUP_HINT}\n`)
    return 1
  }
}
