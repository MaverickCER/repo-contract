/**
 * repo-contract's core: write a repository's quality rules as one typed contract, run it, and read
 * the result. `defineRepoContract` types the config, `runRepoContract` runs every check and its
 * policy, and `serializeRun` and `renderMarkdownSummary` turn the result into JSON or Markdown.
 * The `Evidence`, `Verdict` and `Policy` types and the error classes complete the surface.
 *
 * Execution, parsing and policy internals (src/execution/, src/parsing/, src/policy/) stay
 * unexported, so they can change without a breaking release.
 * @packageDocumentation
 */

export { defineRepoContract } from "./config/define-repo-contract.js"
export { getIsSecretEnvName, getIsUsernameEnvName } from "./execution/redact.js"
export { STEP_FILE_NAMES, withholdStepFiles } from "./execution/withhold-step-files.js"
export { runRepoContract } from "./run-repo-contract.js"
export {
  DEFAULT_SUMMARY_MAX_BYTES,
  renderMarkdownSummary,
  serializeRun,
} from "./report/render-summary.js"
export type { RenderMarkdownSummaryOptions } from "./report/render-summary.js"
export type { StepFileName, WithholdStepFilesOptions } from "./execution/withhold-step-files.js"
export { renderSarif } from "./report/render-sarif.js"
export { groupSarifRuns, SARIF_RESULTS_PER_RUN } from "./report/render-sarif.js"
export type {
  RenderSarifOptions,
  SarifRunGroup,
  SarifWaivedFinding,
} from "./report/render-sarif.js"
export { getPlacesIn } from "./report/read-places.js"
export type { GetPlacesInOptions, SarifPlace } from "./report/read-places.js"
export { REPORT_FORMATS, renderReport } from "./report/render-report.js"
export { renderOpenVex } from "./report/render-openvex.js"
export { renderTestResultAttestation } from "./report/render-attestation.js"
export { recordRunTrace } from "./report/trace-run.js"
export {
  DEFAULT_CHECK_MEMORY_BYTES,
  getDefaultConcurrency,
} from "./execution/default-concurrency.js"
export type { ConcurrencyResources } from "./execution/default-concurrency.js"
export type { RunVerdict } from "./run-repo-contract.js"
export type { TraceRunOptions, TraceSpan, TraceTracer } from "./report/trace-run.js"
export type {
  AttestationResource,
  RenderTestResultAttestationOptions,
} from "./report/render-attestation.js"
export type { OpenVexWaiver, RenderOpenVexOptions } from "./report/render-openvex.js"
export type { RenderReportOptions, ReportFormat } from "./report/render-report.js"
export { renderJunit } from "./report/render-junit.js"
export type { RenderJunitOptions } from "./report/render-junit.js"
export { renderCtrf } from "./report/render-ctrf.js"
export type { RenderCtrfOptions } from "./report/render-ctrf.js"
export { renderAnnotations } from "./report/render-annotations.js"
export type { RenderAnnotationsOptions } from "./report/render-annotations.js"
export { renderBadge } from "./report/render-badge.js"

export {
  DependencyDeclaredLaterError,
  FileUnreadableError,
  InvalidCheckConfigError,
  InvalidRepoContractConfigError,
  PolicyReadFailedParseValueError,
  PolicyReadUnrequestedOutputError,
  PolicyThrewError,
  RepoContractError,
  StandardSchemaValidateThrewError,
  UnknownCheckIdError,
} from "./errors.js"

export type { StandardSchemaV1 } from "./standard-schema/types.js"

export type {
  CheckDefinition,
  CheckDefinitionConfig,
  CheckEvidence,
  CheckSchema,
  CheckStatus,
  Evidence,
  OutputFormat,
  ParsedOutput,
  ParsedOutputFailure,
  ParsedOutputSuccess,
  Policy,
  PolicyContext,
  PolicyFix,
  PolicyOutcome,
  PolicyResult,
  RedactSettings,
  RepoContractConfig,
  RunRepoContractOptions,
  Spawner,
  SyncSpawner,
  ValidatedCheckSchema,
  Verdict,
} from "./types.js"
