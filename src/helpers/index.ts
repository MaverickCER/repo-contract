/**
 * Governed exceptions: let a check waive one finding when a named record justifies it, without
 * weakening the check. A record names its `{ group, category }`, and this barrel resolves that to
 * a policy (exact, then glob, then default) and checks the record's fields against it.
 *
 * The barrel also ships the v2 record every registry shares, its vocabulary of eight exception
 * types and three methods, and the read-reconcile-write sequence. The check stays in charge of
 * what a finding is, of each finding's identity and of which types it accepts. This is the
 * mechanism `scripts/suppression-governance/` built for `disable-comments.json` (specs/exceptions.md),
 * extracted for any check; specs/exceptions.md has the
 * boundary.
 *
 * Published **Stable** (see `VERSIONING.md` and
 * specs/surface.md). From `1.0` a new export is
 * a minor release and a changed signature or behavior is a major one. While the package is `0.x`,
 * the release tooling deflates a new export to a patch.
 *
 * Published under its `./helpers` subpath, independent of the root and `./presets` barrels.
 * @packageDocumentation
 */
export type {
  ExceptionCategoryGroup,
  ExceptionClassification,
  ExceptionDeterminant,
  ExceptionPolicy,
  ExceptionPolicyConfig,
  ExceptionRecordEvaluation,
  ExceptionVerdict,
} from "./exception-policy.js"
export type {
  ExceptionReconciliation,
  ExceptionRecordCore,
  ExceptionRegistryRecord,
} from "./reconcile-exceptions.js"
// Re-exported because `loadExceptionRegistry` below takes a `schema: StandardSchemaV1<...>`
// parameter. A consumer implementing one, or passing a Zod/Valibot/ArkType schema, needs this
// type in scope. With it, the consumer stays inside this independent `./helpers` barrel. A
// library schema's type already satisfies this hand-vendored interface structurally.
// `src/index.ts` re-exports the same vendored contract for the root barrel's `output.schema`
// option (specs/execution.md). Each barrel keeps its re-export by hand, since the two barrels are
// independent (see this file's module doc comment above).
export type { StandardSchemaV1 } from "../standard-schema/types.js"
export {
  evaluateExceptionRecord,
  evaluateExceptionRecords,
  hashRequirementFields,
  resolveExceptionPolicy,
  validateExceptionPolicyConfig,
} from "./exception-policy.js"

export type {
  RepoContractLogMode,
  RepoContractLogs,
  RepoContractLogsFileSystem,
  RepoContractLogsOptions,
} from "./contract-logs.js"
export {
  createEvidenceLogHandler,
  createVerdictLogHandler,
  REPO_CONTRACT_LOG_DIRECTORY,
  REPO_CONTRACT_LOG_EVIDENCE_MARKER,
  createRepoContractLogs,
} from "./contract-logs.js"

export type { FileCacheStore } from "./file-cache-store.js"
export { createFileCacheStore } from "./file-cache-store.js"
export { splitCachePath } from "./cache-path.js"
export { registerCacheStoreConformance } from "./cache-store-conformance.js"
export type { ConformanceExpect, ConformanceHarness } from "./cache-store-conformance.js"
export { createMemoryCacheStore } from "./memory-cache-store.js"
export { writeFileAtomically } from "./write-file-atomically.js"

export { loadExceptionRegistry } from "./load-exception-registry.js"

export { reconcileExceptions, serializeExceptionRegistry } from "./reconcile-exceptions.js"

export { writeExceptionRegistry } from "./write-exception-registry.js"

export {
  holdExceptionRegistry,
  REGISTRY_HOLD_WAIT_MS,
  type ExceptionRegistryHold,
} from "./hold-exception-registry.js"

export {
  updateExceptionRegistry,
  type ExceptionRegistryUpdate,
  type UpdateExceptionRegistryResult,
} from "./update-exception-registry.js"

export type {
  ExceptionMethod,
  ExceptionRegistrySchema,
  ExceptionType,
  ExceptionV2Fields,
  SecurityExceptionFields,
  VersionedExceptionRecord,
} from "./exception-record.js"
export {
  flattenExceptionRecords,
  createEmptyV2Fields,
  evaluateFindingVerdict,
  EXCEPTION_METHODS,
  EXCEPTION_TYPES,
  EXCEPTION_V2_FIELD_KEYS,
  createExceptionRegistryStandardSchema,
  getIsExpired,
  getIsLegacyRecord,
  getIsValidNonEmptyStringField,
  LEGACY_FIELD_VALUE,
  getRecordFieldValue,
  SECURITY_EXCEPTION_FIELD_KEYS,
  validateExceptionRegistry,
  validateSecurityExceptionFields,
} from "./exception-record.js"

export type {
  PersistedExceptionRegistry,
  PersistExceptionRegistryResult,
} from "./persist-exception-registry.js"
export {
  loadAndReconcileExceptionRegistry,
  reconcileAndPersistExceptionRegistry,
} from "./persist-exception-registry.js"

export type {
  ExceptionInventory,
  ExceptionRegistryContents,
  ExceptionRegistryError,
  ExceptionRegistrySummary,
} from "./exception-inventory.js"
export {
  EXCEPTION_REGISTRY_DIRECTORY,
  readExceptionRegistries,
  renderExceptionInventory,
  summarizeExceptionRegistries,
} from "./exception-inventory.js"
export { createFileExclusiveStore, createMemoryExclusiveStore } from "./exclusive-cache-store.js"
export type { ExclusiveCacheStore } from "./exclusive-cache-store.js"
export { claimLease } from "./lease.js"
export type { Lease, LeaseRequest } from "./lease.js"
export { createS3CacheStore } from "./s3-cache-store.js"
export type { S3CacheStoreOptions, S3ObjectClient } from "./s3-cache-store.js"

export type { ReadSourceDirectory, SourceDirectoryEntry } from "./source-files.js"
export { listSourceFiles } from "./source-files.js"
// Reads that tell "missing" from "unreadable": only ENOENT and ENOTDIR are missing; anything else throws.
export { getHasPath, readTextIfPresent } from "./read-if-present.js"
export { createReportFolderStep } from "./create-report-folder-step.js"

export type {
  ExceptionScanCapabilities,
  NetworkCapabilityFinding,
  NetworkCapabilityKind,
  NetworkExceptionRecord,
  NetworkScanEvidence,
  SecurityNetworkScanInput,
  TypeScriptApi,
} from "./security-network-scan.js"
export { scanNetworkSource, scanSecurityNetwork } from "./security-network-scan.js"

export type {
  DiscoveredSuppression,
  SuppressionExceptionRecord,
  SuppressionFinding,
  SuppressionGovernanceEvidence,
  SuppressionScanInput,
} from "./suppression-scan.js"
export { discoverSuppressionsInFile, scanSuppressions } from "./suppression-scan.js"
