// The environment every check of this repository's contract runs with. Checks spawn
// tools (npm scripts, tsc, eslint, git, gh, stryker). Those need PATH, HOME and the rest of the
// shell's furniture. Nothing they run needs the secrets or the clutter of the process that
// started them. Every check gets `inheritEnv: false` and this allowlist, picked from
// `process.env`. A variable not named here, and not under a prefix named here, is not visible to
// a check. SECURITY.md's "environment scoping" section is the promise; this file is the mechanism.

/** Exact names a check may see. */
const NAMES = new Set([
  // The shell
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "TERM",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TZ",
  "TMPDIR",
  "TEMP",
  "TMP",
  // Windows runners and developers
  "SystemRoot",
  "SYSTEMROOT",
  "windir",
  "APPDATA",
  "LOCALAPPDATA",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "ProgramFiles",
  "ProgramData",
  "PATHEXT",
  "COMSPEC",
  "ComSpec",
  // Node and its tooling
  "NODE_OPTIONS",
  "NODE_ENV",
  "NODE_EXTRA_CA_CERTS",
  "FORCE_COLOR",
  "NO_COLOR",
  // CI, and the two tokens checks are written to use
  "CI",
  "GH_TOKEN",
  "GITHUB_TOKEN",
  "SOCKET_SECURITY_API_KEY",
])

/** Prefixes a check may see (CI metadata, npm's settings, test-runner knobs). */
const PREFIXES = ["GITHUB_", "RUNNER_", "npm_", "NVM_", "VITEST_", "STRYKER_"]

/**
 * Names under an allowed prefix that a check still does not see: the files a GitHub Actions step
 * writes to change the workflow. GITHUB_ENV, GITHUB_PATH, GITHUB_OUTPUT and GITHUB_STATE set the
 * environment, PATH, outputs and saved state of later steps, so a check that could write one could
 * change what those steps run. No check here needs them. GITHUB_STEP_SUMMARY is the step's summary.
 * Vitest appends a report to it whenever GITHUB_ACTIONS is "true", so every test check would add
 * one, and GitHub refuses a step summary over 1,048,576 bytes and then shows none of it. The runner
 * (run-contract.mjs) writes one size-capped summary instead. GITHUB_ACTIONS itself stays: checks
 * read it to know they run in CI.
 */
const WITHHELD = new Set([
  "GITHUB_ENV",
  "GITHUB_OUTPUT",
  "GITHUB_PATH",
  "GITHUB_STATE",
  "GITHUB_STEP_SUMMARY",
])

/**
 * @param {NodeJS.ProcessEnv} env - normally `process.env`.
 * @returns {Record<string, string>} the subset a check receives.
 */
export function createScopedEnv(env) {
  const out = {}
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) continue
    if (WITHHELD.has(name)) continue
    if (NAMES.has(name) || PREFIXES.some((prefix) => name.startsWith(prefix))) out[name] = value
  }
  return out
}
