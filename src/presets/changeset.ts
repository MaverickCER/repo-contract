import type { CheckDefinitionConfig } from "../types.js"
import { ownOptions, shownValue } from "./rules/option-checks.js"
import { scriptFindingsPolicy } from "./shared/script-findings.js"

/** Options accepted by {@link createChangesetCheck}. */
export interface ChangesetOptions {
  /**
   * Paths (files or directories, relative to the repository root) whose change needs a changeset.
   * @defaultValue `["src/"]`
   */
  readonly paths?: readonly string[]
  /**
   * The ref to compare against, as `git diff <base>...HEAD`. Pull-request builds must have fetched it.
   * @defaultValue `"origin/main"`
   */
  readonly base?: string
  /**
   * Name of an environment variable `repo-contract changeset` reads; when it is `"1"` the check passes
   * without looking at the diff (a "no changeset needed" label mapped to an env var in CI).
   * @defaultValue `undefined` (no way to skip)
   */
  readonly skipEnv?: string
}

/**
 * Fails when files under `paths` changed against `base` and the change adds no `.changeset/*.md`.
 * It runs `repo-contract changeset`, which runs `git diff --name-only <base>...HEAD`. A repository can
 * skip the check, such as for a pull request labelled "no changeset", by mapping that label to an
 * environment variable in CI and naming it in `skipEnv`: the command reads it, the library never does.
 * @param options - configuration for this check; see {@link ChangesetOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when `paths`, `base` or `skipEnv` is malformed.
 * @example
 * ```ts
 * import { createChangesetCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   changeset: createChangesetCheck({ paths: ["src/"], skipEnv: "SKIP_CHANGESET" }),
 * }
 * ```
 * @beta
 */
export function createChangesetCheck(options: ChangesetOptions = {}): CheckDefinitionConfig {
  options = ownOptions("createChangesetCheck", options)
  const { paths = ["src/"], base = "origin/main", skipEnv } = options
  if (
    !Array.isArray(paths) ||
    paths.length === 0 ||
    paths.some((entry) => typeof entry !== "string" || entry.trim() === "")
  ) {
    throw new RangeError(
      `createChangesetCheck: paths must be a non-empty list of paths such as ["src/"], got ${shownValue(paths)}.`,
    )
  }
  if (typeof base !== "string" || base.trim() === "" || base.startsWith("-")) {
    throw new RangeError(
      `createChangesetCheck: base must be a git ref that does not start with "-", got ${shownValue(base)}.`,
    )
  }
  if (skipEnv !== undefined && (typeof skipEnv !== "string" || !/^[A-Za-z_]\w*$/.test(skipEnv))) {
    throw new RangeError(
      `createChangesetCheck: skipEnv must be an environment variable name such as SKIP_CHANGESET, got ${shownValue(skipEnv)}.`,
    )
  }

  return {
    run: ["repo-contract", "changeset", JSON.stringify({ paths, base, skipEnv })],
    output: { format: "json" },
    policy: scriptFindingsPolicy(
      "The changeset check",
      (count) => `${String(count)} changeset problem(s):`,
      { command: "npx changeset" },
    ),
  }
}
