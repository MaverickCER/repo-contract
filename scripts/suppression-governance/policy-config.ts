// The suppression policy lives in src/presets/rules/suppression-governance-evidence.ts, beside the
// verdict that reads it. This module keeps the path this repository's checks and tests import it from.
export { suppressionPolicy } from "../../src/presets/rules/suppression-governance-evidence.js"
export type {
  SuppressionDomainPolicy,
  SuppressionPolicy,
  SuppressionPolicyConfig,
  SuppressionRequirement,
} from "../../src/presets/rules/suppression-governance-evidence.js"
