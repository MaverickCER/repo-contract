import { createSuppressionGovernanceCheck as suppressionGovernancePreset } from "../src/presets/suppression-governance.js"
import { evaluateSuppressionEvidence } from "../src/presets/rules/suppression-governance-evidence.js"
import type { SuppressionGovernanceEvidence } from "../scripts/suppression-governance/evidence-types.js"
import type { SuppressionPolicyConfig } from "../scripts/suppression-governance/policy-config.js"
import type { CheckDefinitionConfig, PolicyResult } from "../src/types.js"

interface EvaluateSuppressionGovernancePolicyInput {
  readonly evidence: SuppressionGovernanceEvidence
  readonly policyConfig?: SuppressionPolicyConfig
}

/**
 * Judges the check's emitted evidence against this repository's suppression policy.
 * @param input - The evidence to evaluate, and (for tests) the policy config to evaluate it against.
 * @returns The check's `PolicyResult`.
 */
export function evaluateSuppressionGovernancePolicy(
  input: EvaluateSuppressionGovernancePolicyInput,
): PolicyResult {
  return evaluateSuppressionEvidence(input.evidence, input.policyConfig)
}

// scripts/suppression-governance/check.ts runs the scan on this repository's own source and writes
// the registry (specs/exceptions.md says why). The preset supplies the
// policy, so this check needs no built `dist/`.
export const SUPPRESSION_GOVERNANCE_CHECK: CheckDefinitionConfig = {
  ...suppressionGovernancePreset(),
  run: ["tsx", "scripts/suppression-governance/check.ts"],
}
