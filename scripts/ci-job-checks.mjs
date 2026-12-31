// The contract checks that CI runs in a job or step of its own, and which job that is. The pre-push gate
// runs every check, so a pull request cannot pass locally and then fail one of these jobs. In GitHub
// Actions, `npm run contract` (scripts/run-contract.mjs) leaves these out of the `contract` job, because
// the named job already runs the same command on the same commit. test/unit/ci/ci-gate-parity.test.ts
// checks that each entry names a real check and a job in .github/workflows/ci.yml.

/**
 * Each check id, mapped to the ci.yml job that runs its command. A job of `contract` means a step of the
 * `contract` job before `npm run contract`.
 * @type {Readonly<Record<string, string>>}
 */
export const CI_JOB_CHECKS = Object.freeze({
  "docs-api": "contract",
  "benchmark-check": "contract",
  "package-managers": "package-managers",
  "smoke-consumer": "verify",
  "typescript-compat": "typescript-compat",
  "typescript-7": "typescript-7",
  examples: "examples",
})

/**
 * The checks a run leaves to their own CI job: all of {@link CI_JOB_CHECKS} in GitHub Actions when no
 * check ids were asked for, and none otherwise.
 * @param {{ readonly env: Readonly<Record<string, string | undefined>>, readonly requested: readonly string[] }} options -
 *   the environment, read once by the caller, and the check ids given on the command line.
 * @returns {string[]} the check ids to leave out.
 */
export function listChecksLeftToCiJobs({ env, requested }) {
  if (env.GITHUB_ACTIONS !== "true" || requested.length > 0) return []
  return Object.keys(CI_JOB_CHECKS)
}
