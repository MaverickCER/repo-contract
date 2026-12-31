// The shapes live in src/helpers/security-network-scan.ts, where the `createSecurityNetworkCheck()` preset and
// `repo-contract security-network` share them. This module keeps the path this repository's checks
// and tests import them from.
export type {
  NetworkCapabilityFinding,
  NetworkExceptionRecord,
  NetworkScanEvidence,
} from "../../src/helpers/security-network-scan.js"
