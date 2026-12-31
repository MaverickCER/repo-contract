import { createAdrGovernanceCheck as adrGovernancePreset } from "../src/presets/adr-governance.js"
import { evaluateAdrReport } from "../src/presets/rules/adr-governance-evidence.js"
import type { AdrGovernanceEvidence } from "../scripts/adr-governance/evidence-types.js"
import type { CheckDefinitionConfig, PolicyResult } from "../src/types.js"

const GOVERNED = ["src/execution/", "src/policy/", "src/affected/", "src/metrics/"]
const ADR_DIR = "specs/decisions"

/**
 * Judges the adr-governance evidence against this repository's governed paths and ADR folder.
 * @param root0 - the policy input.
 * @param root0.evidence - the evidence to evaluate.
 * @returns the pass/fail outcome and its rationale.
 */
export function evaluateAdrGovernancePolicy({
  evidence,
}: {
  readonly evidence: AdrGovernanceEvidence
}): PolicyResult {
  return evaluateAdrReport(evidence, GOVERNED, ADR_DIR)
}

// Architectural-change traceability. A PR touching the execution or policy engine must change
// the ADR set or cite an existing ADR in one of its commit messages. A
// typo'd or nonexistent ADR number never satisfies this. See
// specs/tooling.md#architectural-change-traceability.
// The preset runs `repo-contract` from PATH, which here is the older copy internal-package-contract
// installs; this repository runs its own bin, as api-docs-report does.
const preset = adrGovernancePreset({ governed: GOVERNED, adrDir: ADR_DIR, base: "origin/main" })

export const ADR_GOVERNANCE_CHECK: CheckDefinitionConfig = {
  ...preset,
  run: ["node", "bin/repo-contract.mjs", ...(preset.run as readonly string[]).slice(1)],
}
