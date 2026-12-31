// The registry schema lives in src/helpers/security-network-scan.ts, beside the scan that writes
// it. This module keeps the path this repository's checks and tests import it from.
export {
  NETWORK_EXCEPTION_SCHEMA,
  createNetworkStub,
  deriveNetworkExceptionId,
} from "../../src/helpers/security-network-scan.js"
