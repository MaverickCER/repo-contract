import { fileURLToPath } from "node:url"
import { createGithubActionsCheck as githubActionsPreset } from "../src/presets/github-actions.js"
import { evaluateWorkflowEvidence } from "../src/presets/rules/github-actions-evidence.js"
import type { GitHubActionsEvidence } from "../scripts/github-actions/evidence-types.js"
import type { CheckDefinitionConfig, PolicyResult } from "../src/types.js"

// This repository's own workflows, and the example workflows the docs tell a consumer to copy: an
// example that stops parsing would break every project that copied it.
const WORKFLOW_DIRECTORIES = [".github/workflows", "examples/ci"]

/**
 * Judges actionlint evidence against this repository's workflow folders.
 * @param root0 - the policy input.
 * @param root0.evidence - the evidence to evaluate.
 * @returns the pass/fail outcome and its rationale.
 */
export function evaluateGitHubActionsPolicy({
  evidence,
}: {
  readonly evidence: GitHubActionsEvidence
}): PolicyResult {
  return evaluateWorkflowEvidence(evidence, [], WORKFLOW_DIRECTORIES)
}

// actionlint runs through scripts/github-actions/actionlint.mjs: internal-package-contract's runner, which
// checks the official release binary against its checksums before every run and needs shellcheck on PATH
// to lint `run:` steps. The script is run with `node`, since it is not a binary on PATH.
const actionlintScript = fileURLToPath(
  new URL("../scripts/github-actions/actionlint.mjs", import.meta.url),
)

// The preset runs `repo-contract` from PATH, which here is the older copy internal-package-contract
// installs; this repository runs its own bin, as api-docs-report does.
const preset = githubActionsPreset({
  dirs: WORKFLOW_DIRECTORIES,
  actionlint: "require",
  actionlintCommand: ["node", actionlintScript],
  zizmor: "off",
})

export const GITHUB_ACTIONS_CHECK: CheckDefinitionConfig = {
  ...preset,
  run: ["node", "bin/repo-contract.mjs", ...(preset.run as readonly string[]).slice(1)],
}
