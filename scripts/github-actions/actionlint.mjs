// actionlint for this repository's `github-actions` check: internal-package-contract's verified runner.
//
// The runner fetches actionlint 1.7.12 from the official release, checks the archive against the release's
// checksums before unpacking it and the binary before every run, and passes its arguments to actionlint
// unchanged. It adds `-shellcheck=<path>` for the shellcheck it finds on PATH and stops with exit 3 and one
// line ("actionlint was not run (no-shellcheck): ...") when there is none, so shell steps are never skipped
// in silence. Any other exit code is actionlint's own.
//
// This script adds two things:
// - The cache sits in this repository's node_modules, whatever the working folder, so a run against a
//   scratch folder (the integration tests) reuses the verified copy instead of fetching another.
// - `ACTIONLINT_BIN` is removed from the environment it hands on. The runner would run that binary
//   unverified.

import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { getIsMain } from "../is-main.mjs"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

/** internal-package-contract's verified actionlint runner. */
export const IPC_ACTIONLINT_RUNNER = path.join(
  ROOT,
  "node_modules",
  "@maverickcer",
  "internal-package-contract",
  "scripts",
  "actionlint",
  "run.mjs",
)

/** Where the verified binary is cached, unless `IPC_ACTIONLINT_CACHE` names another folder. */
export const ACTIONLINT_CACHE = path.join(
  ROOT,
  "node_modules",
  ".cache",
  "internal-package-contract",
  "actionlint",
)

/**
 * @param {Record<string, string | undefined>} env - the environment this script was started with.
 * @returns {Record<string, string | undefined>} the environment for the runner: the same, with the cache
 *   folder set and no `ACTIONLINT_BIN`.
 */
export function createRunnerEnv(env) {
  const kept = Object.fromEntries(Object.entries(env).filter(([name]) => name !== "ACTIONLINT_BIN"))
  const cache = kept["IPC_ACTIONLINT_CACHE"]
  return {
    ...kept,
    IPC_ACTIONLINT_CACHE: cache === undefined || cache === "" ? ACTIONLINT_CACHE : cache,
  }
}

if (getIsMain(import.meta.url)) {
  const { runActionlint } = await import(pathToFileURL(IPC_ACTIONLINT_RUNNER).href)
  process.exitCode = await runActionlint(createRunnerEnv(process.env), process.argv.slice(2))
}
