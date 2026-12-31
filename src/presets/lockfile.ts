import type { CheckDefinitionConfig } from "../types.js"
import { ownOptions, shownValue } from "./rules/option-checks.js"
import { scriptFindingsPolicy } from "./shared/script-findings.js"
import { READ_IF_PRESENT_SOURCE } from "./shared/unreadable-file.js"

/** Options accepted by {@link createLockfileCheck}. */
export interface LockfileOptions {
  /**
   * Host names a `resolved` URL may point at, for registry tarballs and `git+https` dependencies alike.
   * Anything else fails the check.
   * @defaultValue `["registry.npmjs.org"]`
   */
  readonly allowedHosts?: readonly string[]
  /**
   * Pass an installed package that has no `resolved` URL. npm then fetches it from whichever registry
   * its config names (as with `omit-lockfile-registry-resolved`), so its host cannot be checked. Set
   * this only when you control that config in every place `npm install` runs.
   * @defaultValue `false`
   */
  readonly allowUnresolved?: boolean
}

/**
 * Runs under `node -e` with the options as JSON in `argv[1]`. It needs no dependency. It prints
 * only the JSON report, never the lockfile, and strips credentials from every URL it names.
 */
const SCRIPT_SOURCE = String.raw`
${READ_IF_PRESENT_SOURCE}
const options = JSON.parse(process.argv[1])
const findings = []
function readJson(file) {
  const text = readIfPresent(file)
  if (text === undefined) return undefined
  try {
    const value = JSON.parse(text)
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value : undefined
  } catch {
    return undefined
  }
}
const pkg = readJson("package.json")
const lock = readJson("package-lock.json")
let checked = 0
let unresolved = 0
if (pkg === undefined) findings.push("package.json is missing or is not valid JSON.")
if (lock === undefined) {
  findings.push("package-lock.json is missing or is not valid JSON.")
} else if (lock.lockfileVersion !== 2 && lock.lockfileVersion !== 3) {
  findings.push("package-lock.json has lockfileVersion " + String(lock.lockfileVersion) + ". Only npm 7+ lockfiles (version 2 or 3) are read.")
} else if (typeof lock.packages !== "object" || lock.packages === null) {
  findings.push("package-lock.json has no packages map.")
} else {
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (key === "") continue
    checked += 1
    // A workspace link, a workspace folder (no node_modules/ in its key) and a bundled package are installed from
    // the project itself, not fetched.
    if (entry.link === true || !key.includes("node_modules/") || entry.inBundle === true) continue
    if (typeof entry.resolved !== "string") {
      unresolved += 1
      if (!options.allowUnresolved) findings.push(key + ": has no resolved URL, so npm fetches it from whichever registry its config names. Add the URL (npm install without omit-lockfile-registry-resolved), or set allowUnresolved.")
      continue
    }
    let url
    try {
      url = new URL(entry.resolved)
    } catch {
      findings.push(key + ": resolved " + JSON.stringify(entry.resolved) + " is not a valid URL.")
      continue
    }
    url.username = ""
    url.password = ""
    const shown = url.href
    if (url.protocol !== "https:" && url.protocol !== "git+https:") {
      findings.push(key + ": resolved " + shown + " is not https.")
    } else if (!options.allowedHosts.includes(url.hostname)) {
      const kind = url.protocol === "https:" ? "tarball" : "git"
      findings.push(key + ": resolved " + shown + " is a " + kind + " URL on " + url.hostname + ", which is not in allowedHosts.")
    }
  }
  const root = lock.packages[""] || {}
  const listed = new Set()
  for (const section of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    for (const name of Object.keys(root[section] || {})) listed.add(name)
  }
  for (const section of ["dependencies", "devDependencies", "optionalDependencies"]) {
    for (const name of Object.keys((pkg && pkg[section]) || {})) {
      if (!listed.has(name)) findings.push("package.json " + section + " lists " + JSON.stringify(name) + ", which the lockfile root entry does not.")
    }
  }
}
const summary = unresolved === 0
  ? "package-lock.json lists " + checked + " package(s), all from allowed https hosts, and covers every root dependency."
  : "package-lock.json lists " + checked + " package(s) and covers every root dependency. " + unresolved + " have no resolved URL and come from the registry npm's config names; the rest are from allowed https hosts."
process.stdout.write(JSON.stringify({ findings, summary }))
`

/**
 * Checks `package-lock.json` without the lockfile-lint dependency: every `resolved` URL is https
 * and on an allowed host (so no `git+ssh`, plain `http`, `file:` or foreign tarball), and every
 * dependency in `package.json` appears in the lockfile's root entry. An installed package with no `resolved` URL fails
 * too, unless `allowUnresolved` is set: npm would fetch it from whatever registry its config names. Reads npm 7+ lockfiles
 * (version 2 and 3). Lists up to 20 findings, then a count.
 * @param options - configuration for this check; see {@link LockfileOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when `allowedHosts` is not a non-empty list of non-empty strings, or `allowUnresolved` is
 * not a boolean.
 * @example
 * ```ts
 * import { createLockfileCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   lockfile: createLockfileCheck({ allowedHosts: ["registry.npmjs.org", "github.com"] }),
 * }
 * ```
 * @beta
 */
export function createLockfileCheck(options: LockfileOptions = {}): CheckDefinitionConfig {
  options = ownOptions("createLockfileCheck", options)
  const { allowedHosts = ["registry.npmjs.org"], allowUnresolved = false } = options
  const unresolved: unknown = allowUnresolved
  if (typeof unresolved !== "boolean") {
    throw new RangeError(
      `createLockfileCheck: allowUnresolved must be true or false, got ${shownValue(allowUnresolved)}.`,
    )
  }
  if (
    !Array.isArray(allowedHosts) ||
    allowedHosts.length === 0 ||
    allowedHosts.some((host) => typeof host !== "string" || host.trim() === "")
  ) {
    throw new RangeError(
      `createLockfileCheck: allowedHosts must be a non-empty list of host names, got ${shownValue(allowedHosts)}.`,
    )
  }

  return {
    run: ["node", "-e", SCRIPT_SOURCE, JSON.stringify({ allowedHosts, allowUnresolved })],
    output: { format: "json" },
    policy: scriptFindingsPolicy(
      "The lockfile check",
      (count) => `${String(count)} lockfile problem(s) in package-lock.json:`,
      { command: "npm install --package-lock-only" },
    ),
  }
}
