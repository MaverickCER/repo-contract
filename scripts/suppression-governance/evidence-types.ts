// The shapes, the registry schema and the id rules live in src/helpers/suppression-scan.ts, where
// the `createSuppressionGovernanceCheck()` preset and `repo-contract suppression-governance` share them. This
// module keeps the path this repository's checks and tests import them from.
export {
  SUPPRESSION_EXCEPTION_SCHEMA,
  createSuppressionStub,
  deriveSuppressionId,
} from "../../src/helpers/suppression-scan.js"
export type {
  SuppressionExceptionRecord,
  SuppressionFinding,
  SuppressionGovernanceEvidence,
} from "../../src/helpers/suppression-scan.js"
export {
  flattenExceptionRecords as asFlatRecords,
  validateExceptionRegistry,
} from "../../src/helpers/exception-record.js"
