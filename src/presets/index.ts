/**
 * Ready-made checks for common TypeScript and JavaScript tools. Spread a preset into your
 * `checks` record and override what you need, most often `policy`.
 *
 * A preset encodes how to run and read one tool, never what counts as good enough
 * (specs/surface.md). To change
 * what a factory preset runs, pass it options; overriding `run` directly is the escape hatch.
 *
 * Experimental, and published under its `./presets` subpath. It is never re-exported from the
 * package root, and it re-exports nothing from there.
 * @packageDocumentation
 */
export { createAiReviewCheck } from "./ai-review.js"
export type { AiReviewFinding, AiReviewOptions, AiReviewReply } from "./ai-review.js"
export { createAdrGovernanceCheck } from "./adr-governance.js"
export type { AdrGovernanceOptions } from "./adr-governance.js"
export { createArethetypeswrongCheck } from "./arethetypeswrong.js"
export type { ArethetypeswrongOptions, AttwResolutionKind } from "./arethetypeswrong.js"
export { createBrokenLinksCheck } from "./broken-links.js"
export type { BrokenLinksOptions, BrokenLinksStart } from "./broken-links.js"
export { createBundledDependenciesCheck } from "./bundled-dependencies.js"
export { createChangesetCheck } from "./changeset.js"
export type { ChangesetOptions } from "./changeset.js"
export { createCodeownersCheck } from "./codeowners.js"
export type { CodeownersOptions } from "./codeowners.js"
export { createCommandCheck } from "./command.js"
export type { CommandOptions, CommandPass } from "./command.js"
export { createCommitlintCheck } from "./commitlint.js"
export { createCoverageCheck } from "./coverage.js"
export type { CoverageOptions, CoverageThresholds } from "./coverage.js"
export { createCrapCheck } from "./crap.js"
export { createCspellCheck } from "./cspell.js"
export type { CspellOptions } from "./cspell.js"
export type { CrapOptions } from "./crap.js"
export { createDeadCodeCheck } from "./dead-code.js"
export { createDistNoUrlsCheck } from "./dist-no-urls.js"
export type { DistNoUrlsAllowEntry, DistNoUrlsOptions } from "./dist-no-urls.js"
export { createDuplicationCheck } from "./duplication.js"
export type { DuplicationOptions } from "./duplication.js"
export { createE2eCheck } from "./e2e.js"
export { createEditorconfigCheck } from "./editorconfig.js"
export type { EditorconfigOptions } from "./editorconfig.js"
export { createEnginesCheck } from "./engines.js"
export type { EnginesOptions } from "./engines.js"
export { createFormatCheck } from "./format.js"
export { createLicenseCheck } from "./license.js"
export { createGithubActionsCheck } from "./github-actions.js"
export type {
  GitHubActionsOptions,
  GitHubActionsToolMode,
  UnpinnedAllowEntry,
} from "./github-actions.js"
export { createSecurityNetworkCheck } from "./security-network.js"
export type { SecurityNetworkOptions } from "./security-network.js"
export { createSuppressionGovernanceCheck } from "./suppression-governance.js"
export type {
  SuppressionGovernanceOptions,
  SuppressionPolicy,
  SuppressionPolicyConfig,
  SuppressionRequirement,
} from "./suppression-governance.js"
export { createLintCheck } from "./lint.js"
export { createLockfileCheck } from "./lockfile.js"
export type { LockfileOptions } from "./lockfile.js"
export { createMarkdownlintCheck } from "./markdownlint.js"
export type { MarkdownlintOptions } from "./markdownlint.js"
export { createMutationCheck } from "./mutation.js"
export type { MutationOptions } from "./mutation.js"
export { createNpmScriptCheck } from "./npm-script.js"
export type { NpmScriptOptions } from "./npm-script.js"
export { createOpenssfScorecardCheck } from "./openssf-scorecard.js"
export { createSocketCheck } from "./socket.js"
export type { OpenssfScorecardOptions } from "./openssf-scorecard.js"
export { createPublintCheck } from "./publint.js"
export { createQuickStartCheck } from "./quick-start.js"
export type { QuickStartOptions } from "./quick-start.js"
export { createSbomCheck } from "./sbom.js"
export type { SbomOptions } from "./sbom.js"
export { createSecurityDepsCheck } from "./security-deps.js"
export type { SecurityDepsOptions } from "./security-deps.js"
export { createSecuritySecretsCheck } from "./security-secrets.js"
export { createSizeCheck } from "./size.js"
export type { SizeBudget, SizeOptions } from "./size.js"
export { createStylelintCheck } from "./stylelint.js"
export { createTestCheck } from "./test.js"
export { createTypecheckCheck } from "./typecheck.js"
