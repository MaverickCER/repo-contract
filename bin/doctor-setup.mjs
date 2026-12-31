// `repo-contract doctor --setup`: say why `init` would fail or leave the contract unable to run, and
// the command that fixes each cause. One finding per init failure, plus the gaps init leaves for
// you: a missing tool, script or runner. Pure: the caller supplies what is on disk.

import { createHash } from "node:crypto"
import { installCommand, installSpecs, packageManagerFor } from "./preset-catalog.mjs"
import { CONTRACT_RUNNER_TEMPLATE, spreadTierOf } from "./templates.mjs"

/** The paths init writes or refuses: files, then the directories that must hold them. */
export const SETUP_PATHS = {
  files: [
    "package.json",
    "repo-contract.config.mts",
    "scripts/contract.mjs",
    "AGENTS.md",
    ".github/workflows/contract.yml",
  ],
  directories: ["scripts", ".github", ".github/workflows"],
}

const SUPPORTED_LOCKFILES = {
  npm: ["package-lock.json", "npm-shrinkwrap.json"],
  pnpm: ["pnpm-lock.yaml"],
  yarn: ["yarn.lock"],
}
const UNSUPPORTED_LOCKFILES = ["bun.lock", "bun.lockb"]
const LOCKFILES = [...Object.values(SUPPORTED_LOCKFILES).flat(), ...UNSUPPORTED_LOCKFILES]
const CONFIG = "repo-contract.config.mts"
const RUNNER = "scripts/contract.mjs"
const CONTRACT_SCRIPT = "tsx scripts/contract.mjs"
const REFUSED_LINK = "and init does not read or write through links."

// The sha256 of each runner a released init wrote, LF line ends, and the versions that wrote it. Read from
// CONTRACT_RUNNER_TEMPLATE at each release tag; test/fixtures/runners holds each text. Add the runner a
// release ships when the next one changes it.
const RELEASED_RUNNERS = new Map([
  ["7d032c1857425f8fb2bdbe8e9872510a707d09fe97f95bfabcbc0f5405a4797b", "0.8.4 to 0.13.0"],
  ["1d737e01a847d42c898940cf0736b8251b573a7bf70ed7e1c05018775590fa44", "0.14.0 to 0.15.0"],
  ["6b5d504b2ad699ec630d19d830244b38f811ed04d875183934b88ab278f6b821", "0.16.0"],
])

/**
 * @param {string} runner - The project's runner text.
 * @returns {object[]} A finding when it is an older runner init wrote, or one init never wrote; none when current.
 */
function runnerFindings(runner) {
  const text = runner.replaceAll("\r\n", "\n")
  if (text === CONTRACT_RUNNER_TEMPLATE) return []
  const versions = RELEASED_RUNNERS.get(createHash("sha256").update(text).digest("hex"))
  if (versions !== undefined) {
    return [
      {
        id: "runner-outdated",
        severity: "warn",
        message: `${RUNNER} is the runner repo-contract ${versions} wrote, so it misses later fixes to it, such as naming a report it cannot write instead of stopping before any check prints.`,
        hint: `Run \`rm ${RUNNER} && npx repo-contract init\`: init writes only missing files, so this puts the current runner in its place.`,
      },
    ]
  }
  return [
    {
      id: "runner-edited",
      severity: "info",
      message: `${RUNNER} differs from every runner repo-contract has written, so doctor leaves it alone.`,
      hint: 'Compare it with the runner in the Guide\'s "The runner and CI integration" section and copy in the changes you want.',
    },
  ]
}

/**
 * @param {string} version - A Node.js version such as `22.12.0`, with an optional pre-release tag.
 * @returns {number[]} Its major, minor and patch numbers.
 */
function versionParts(version) {
  return version
    .split("-")[0]
    .split(".")
    .map((part) => Number.parseInt(part, 10) || 0)
}

/**
 * @param {string} version - The running version.
 * @param {string} minimum - The oldest supported version.
 * @returns {boolean} Whether `version` is older than `minimum`.
 */
function olderThan(version, minimum) {
  const have = versionParts(version)
  const need = versionParts(minimum)
  for (let index = 0; index < 3; index += 1) {
    const difference = (have[index] ?? 0) - (need[index] ?? 0)
    if (difference !== 0) return difference < 0
  }
  return false
}

/**
 * @param {{ command: string, args: readonly string[] }} command - A program and its arguments.
 * @returns {string} The command line, as a person types it. An argument holding anything but
 *   letters, digits and `@./_-` is double-quoted, since zsh with `extendedglob` reads `^` as a pattern.
 */
function commandLine({ command, args }) {
  return [command, ...args.map((arg) => (/^[\w@./-]+$/.test(arg) ? arg : `"${arg}"`))].join(" ")
}

/**
 * @param {Readonly<Record<string, string | undefined>>} kinds - The kind of each path.
 * @returns {object[]} A finding for each link, and for each file or directory of the wrong kind.
 */
function pathFindings(kinds) {
  const findings = []
  for (const file of SETUP_PATHS.files) {
    if (kinds[file] === "link") {
      findings.push({
        id: "link",
        severity: "fail",
        message: `${file} is a link, ${REFUSED_LINK}`,
        hint: `Replace ${file} with a copy of the file it points to.`,
      })
    } else if (kinds[file] === "dir" || kinds[file] === "other") {
      findings.push({
        id: "not-a-file",
        severity: "fail",
        message: `${file} is ${kinds[file] === "dir" ? "a directory" : "not a regular file"}, where init writes a file.`,
        hint: `Rename or remove the directory ${file}.`,
      })
    }
  }
  for (const directory of SETUP_PATHS.directories) {
    if (kinds[directory] === "link") {
      findings.push({
        id: "link",
        severity: "fail",
        message: `${directory} is a link, ${REFUSED_LINK}`,
        hint: `Replace ${directory} with a real directory.`,
      })
    } else if (kinds[directory] === "file" || kinds[directory] === "other") {
      findings.push({
        id: "not-a-directory",
        severity: "fail",
        message: `${directory} is ${kinds[directory] === "file" ? "a file" : "not a directory"}, where init needs a directory.`,
        hint: `Rename or remove the file ${directory}.`,
      })
    }
  }
  return findings
}

/**
 * @param {string} text - package.json's content.
 * @returns {{ parsed: Record<string, any> } | { finding: object }} The manifest, or why it cannot be read.
 */
function readManifest(text) {
  const hint = "Fix package.json so it holds one JSON object, then run the command again."
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    return {
      finding: {
        id: "package-json-invalid",
        severity: "fail",
        message: `package.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
        hint,
      },
    }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      finding: {
        id: "package-json-invalid",
        severity: "fail",
        message: "package.json must hold one JSON object at the top.",
        hint,
      },
    }
  }
  return { parsed }
}

/**
 * @param {Readonly<Record<string, string | undefined>>} kinds - The kind of each path.
 * @param {Record<string, any>} manifest - The parsed package.json.
 * @param {string} manager - The manager init picks.
 * @returns {object[]} Findings about lockfiles and the `packageManager` field.
 */
function managerFindings(kinds, manager, manifest) {
  const found = LOCKFILES.filter((name) => kinds[name] === "file")
  const managers = Object.entries(SUPPORTED_LOCKFILES)
    .filter(([, names]) => names.some((name) => found.includes(name)))
    .map(([name]) => name)
  const findings = []
  const unsupported = found.find((name) => UNSUPPORTED_LOCKFILES.includes(name))
  if (managers.length === 0 && unsupported !== undefined) {
    findings.push({
      id: "lockfile-unsupported",
      severity: "warn",
      message: `The only lockfile is ${unsupported}, and Bun is not a supported package manager, so init uses npm.`,
      hint: "Run `npm install`, `pnpm install` or `yarn install` first, so the lockfile of a supported manager exists.",
    })
  }
  if (managers.length > 1) {
    const supported = found.filter((name) => !UNSUPPORTED_LOCKFILES.includes(name))
    findings.push({
      id: "lockfile-conflict",
      severity: "warn",
      message: `Lockfiles of two package managers are here (${supported.join(", ")}), and init uses ${manager}.`,
      hint: "Delete the lockfile of the package manager you do not use.",
    })
  }
  const pinned =
    typeof manifest.packageManager === "string" ? manifest.packageManager.split("@")[0] : undefined
  if (pinned !== undefined && Object.hasOwn(SUPPORTED_LOCKFILES, pinned) && pinned !== manager) {
    findings.push({
      id: "package-manager-mismatch",
      severity: "warn",
      message: `package.json sets "packageManager" to ${pinned}, but the lockfiles make init use ${manager}.`,
      hint: `Run \`${pinned} install\` so ${SUPPORTED_LOCKFILES[pinned][0]} exists, or remove the packageManager field.`,
    })
  }
  return findings
}

/**
 * @param {object} facts - From {@link gatherSetup}.
 * @param {Record<string, any>} manifest - The parsed package.json.
 * @param {import("./preset-catalog.mjs").PackageManager} manager - The manager init picks.
 * @returns {object[]} Findings about the config, the runner, the script and the tools.
 */
function contractFindings(facts, manifest, manager) {
  const { kinds } = facts
  if (kinds[CONFIG] === undefined) {
    return [
      {
        id: "config-missing",
        severity: "info",
        message: `There is no ${CONFIG}, so no contract runs yet.`,
        hint: "Run `npx repo-contract init --preset basic`.",
      },
    ]
  }
  const findings = []
  if (kinds[RUNNER] === undefined) {
    findings.push({
      id: "runner-missing",
      severity: "warn",
      message: `There is no ${RUNNER}, the runner the contract script starts.`,
      hint: "Run `npx repo-contract init`; it adds only the files that are missing.",
    })
  } else if (facts.runner !== undefined) {
    findings.push(...runnerFindings(facts.runner))
  }
  if (typeof manifest.scripts?.contract !== "string") {
    findings.push({
      id: "script-missing",
      severity: "warn",
      message: 'package.json has no "contract" script, so `npm run contract` does not run.',
      hint: `Run \`npm pkg set scripts.contract="${CONTRACT_SCRIPT}"\`.`,
    })
  }
  if (!Object.hasOwn(manifest.devDependencies ?? {}, "tsx")) {
    findings.push({
      id: "tsx-missing",
      severity: "warn",
      message: "tsx is not a devDependency, and the contract script runs through it.",
      hint: `Run \`${commandLine(installCommand(manager, ["tsx"]))}\`.`,
    })
  }
  const tier = facts.config === undefined ? undefined : spreadTierOf(facts.config)
  const checks = tier === undefined ? undefined : facts.getTierChecks?.(tier)
  const missing = checks === undefined ? [] : facts.toolsOf(checks, manifest)
  if (missing.length > 0) {
    const names = [...new Set(missing.map(({ dependency }) => dependency))]
    findings.push({
      id: "tools-missing",
      severity: "warn",
      message: `Tier ${tier} runs tools that are not devDependencies: ${missing.map(({ check, dependency }) => `${dependency} (check ${check})`).join(", ")}.`,
      hint: `Run \`${commandLine(installCommand(manager, installSpecs(names)))}\`.`,
    })
  }
  return findings
}

/**
 * Finds what stops `init` or the contract it sets up, each with the command that fixes it.
 * @param {object} facts - From {@link gatherSetup}.
 * @param {string} facts.nodeVersion - The running Node.js version.
 * @param {string} facts.minimumNode - The oldest supported version, from `engines.node`.
 * @param {Readonly<Record<string, "file" | "dir" | "link" | "other" | undefined>>} facts.kinds - Each path's kind.
 * @param {string | undefined} facts.packageJson - package.json's text, when it is a regular file.
 * @param {string | undefined} facts.config - The config's text, when it is a regular file.
 * @param {string | undefined} [facts.runner] - The runner's text, when it is a regular file.
 * @param {((tier: string) => readonly string[]) | undefined} facts.getTierChecks - A tier's check ids.
 * @param {(checks: readonly string[], manifest: object) => readonly object[]} facts.toolsOf - The
 *   checks' npm tools that the manifest does not declare.
 * @returns {object[]} The findings: `fail` stops init, `warn` stops the contract, `info` is a next step.
 */
export function diagnoseSetup(facts) {
  const findings = []
  if (olderThan(facts.nodeVersion, facts.minimumNode)) {
    const major = versionParts(facts.minimumNode)[0]
    findings.push({
      id: "node-version",
      severity: "fail",
      message: `Node.js ${facts.nodeVersion} is older than ${facts.minimumNode}, the oldest version repo-contract supports.`,
      hint: `Install Node.js ${String(major)} or later, for example with \`nvm install ${String(major)}\`, then run the command again.`,
    })
  }
  findings.push(...pathFindings(facts.kinds))
  if (facts.kinds["package.json"] === undefined) {
    findings.push({
      id: "package-json-missing",
      severity: "fail",
      message: "There is no package.json here, and init adds the contract to one.",
      hint: "Run `npm init -y`, then `npx repo-contract init --preset basic`.",
    })
    return findings
  }
  if (facts.packageJson === undefined) return findings
  const manifest = readManifest(facts.packageJson)
  if ("finding" in manifest) return [...findings, manifest.finding]
  const manager = packageManagerFor((name) => facts.kinds[name] === "file")
  findings.push(...managerFindings(facts.kinds, manager, manifest.parsed))
  findings.push(...contractFindings(facts, manifest.parsed, manager))
  return findings
}

/**
 * Reads what {@link diagnoseSetup} needs. Only regular files are read: a link is reported, not followed.
 * @param {object} input - The capabilities and settings.
 * @param {(file: string) => Promise<"file" | "dir" | "link" | "other" | undefined>} input.kindOf - A path's
 *   kind without following a link, or `undefined` when nothing is there.
 * @param {(file: string) => Promise<string | undefined>} input.readFile - A file's text.
 * @param {string} input.nodeVersion - The running Node.js version.
 * @param {string} input.minimumNode - The oldest supported version.
 * @param {((tier: string) => readonly string[]) | undefined} input.getTierChecks - A tier's check ids.
 * @param {(checks: readonly string[], manifest: object) => readonly object[]} input.toolsOf - Missing tools.
 * @returns {Promise<object>} The facts.
 */
export async function gatherSetup(input) {
  const names = [...SETUP_PATHS.files, ...SETUP_PATHS.directories, ...LOCKFILES]
  const kinds = {}
  for (const name of names) {
    const kind = await input.kindOf(name)
    if (kind !== undefined) kinds[name] = kind
  }
  const read = async (file) => (kinds[file] === "file" ? input.readFile(file) : undefined)
  return {
    nodeVersion: input.nodeVersion,
    minimumNode: input.minimumNode,
    kinds,
    packageJson: await read("package.json"),
    config: await read(CONFIG),
    runner: await read(RUNNER),
    getTierChecks: input.getTierChecks,
    toolsOf: input.toolsOf,
  }
}
