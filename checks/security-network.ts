import { createSecurityNetworkCheck as securityNetworkPreset } from "../src/presets/security-network.js"
import { evaluateNetworkEvidence } from "../src/presets/rules/security-network-evidence.js"
import type { NetworkScanEvidence } from "../scripts/security-network/evidence-types.js"
import type { CheckDefinitionConfig, PolicyResult } from "../src/types.js"

// What ships: the library and the hand-written CLI beside it.
const SOURCES = ["src", "bin"]

/**
 * Judges the scan evidence against this repository's `src/` folder. The check below judges `src/`
 * and `bin/`; this form is the one the unit tests read.
 * @param input - Wraps the scan evidence.
 * @param input.evidence - The `NetworkScanEvidence` the scan emitted.
 * @returns the pass/fail outcome and its rationale.
 */
export function evaluateSecurityNetworkPolicy(input: {
  readonly evidence: NetworkScanEvidence
}): PolicyResult {
  return evaluateNetworkEvidence(input.evidence, ["src"])
}

// Second, independent layer of the "no network calls" invariant: see eslint.config.js's doc
// comment on the first (ESLint) layer, and specs/capabilities.md. This
// check's script (scripts/security-network/scan.ts) never invokes ESLint, so a silently
// weakened/removed ESLint rule or a suppressed violation still fails here. The preset supplies the
// policy. The script runs this repository's own source, so the check needs no built `dist/`.
export const SECURITY_NETWORK_CHECK: CheckDefinitionConfig = {
  ...securityNetworkPreset({ sources: SOURCES }),
  run: ["tsx", "scripts/security-network/scan.ts"],
}
