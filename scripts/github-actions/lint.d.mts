import type { GitHubActionsEvidence } from "./evidence-types.js"

/**
 * Runs actionlint over `root`'s `.github/workflows/` files and normalizes its output.
 * @param root - repository root containing `.github/workflows/`. Defaults to this repository's root.
 * @param env - the environment actionlint runs with; its PATH is where the runner looks for shellcheck. Defaults to
 * the process environment.
 */
export declare function checkWorkflows(
  root?: string,
  env?: Readonly<Record<string, string | undefined>>,
): GitHubActionsEvidence
