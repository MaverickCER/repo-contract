/** Each contract check that CI runs in a job of its own, mapped to that ci.yml job (see ci-job-checks.mjs). */
export const CI_JOB_CHECKS: Readonly<Record<string, string>>

/** The checks a run leaves to their own CI job: all of them in GitHub Actions when no check ids were asked for. */
export function listChecksLeftToCiJobs(options: {
  readonly env: Readonly<Record<string, string | undefined>>
  readonly requested: readonly string[]
}): string[]
