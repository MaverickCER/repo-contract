// The network policy lives in src/presets/rules/security-network-evidence.ts, beside the verdict
// that reads it. This module keeps the path this repository's checks and tests import it from.
export {
  VALID_SECURITY_NETWORK_REQUIREMENTS,
  securityNetworkPolicy,
} from "../../src/presets/rules/security-network-evidence.js"
