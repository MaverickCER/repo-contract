import { createArethetypeswrongCheck } from "../presets/arethetypeswrong.js"
import { createBrokenLinksCheck } from "../presets/broken-links.js"
import { createBundledDependenciesCheck } from "../presets/bundled-dependencies.js"
import { createCommitlintCheck } from "../presets/commitlint.js"
import { createCoverageCheck, COVERAGE_VITEST_ARGS } from "../presets/coverage.js"
import { createCrapCheck } from "../presets/crap.js"
import { createDeadCodeCheck } from "../presets/dead-code.js"
import { createDistNoUrlsCheck } from "../presets/dist-no-urls.js"
import { createDuplicationCheck } from "../presets/duplication.js"
import { createFormatCheck } from "../presets/format.js"
import { createLicenseCheck } from "../presets/license.js"
import { createLintCheck } from "../presets/lint.js"
import { createMarkdownlintCheck } from "../presets/markdownlint.js"
import { createMutationCheck } from "../presets/mutation.js"
import { createNpmScriptCheck } from "../presets/npm-script.js"
import type { NpmScriptOptions } from "../presets/npm-script.js"
import { createPublintCheck } from "../presets/publint.js"
import { createQuickStartCheck } from "../presets/quick-start.js"
import { createSecurityDepsCheck } from "../presets/security-deps.js"
import { createSecuritySecretsCheck } from "../presets/security-secrets.js"
import { checkTerminatedAbnormally } from "../presets/shared/terminal-status.js"
import { createTestCheck, VITEST_RUN_ARGS } from "../presets/test.js"
import { createTypecheckCheck } from "../presets/typecheck.js"
import type { CheckDefinitionConfig } from "../types.js"
import {
  LIBRARY_ONLY_CHECKS,
  getPlannedChecks,
  PRESET_SETTINGS,
  getTierChecks,
  getTierFactoryName,
  getTierSettings,
} from "./catalog.js"
import { passWhenPrivate } from "./not-applicable.js"
import type {
  AppCheckId,
  BasicCheckId,
  LibraryCheckId,
  StrictCheckId,
  TierCheckId,
  TierCheckOptions,
  TierChecks,
  TierConfig,
  TierName,
  TierOverrides,
  TierSettings,
} from "./types.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { getIsOneOf } from "../parsing/get-is-one-of.js"
import { ownEntry, ownFields } from "../parsing/own-fields.js"

/** The checks whose options type is `never`: the only override they accept is `false`. */
type FixedCheckId = {
  [K in TierCheckId]: [TierCheckOptions[K]] extends [never] ? K : never
}[TierCheckId]

/** The checks a tier builds from options. */
type ConfigurableCheckId = Exclude<TierCheckId, FixedCheckId>

/**
 * What each configurable check's preset is built from: its override's type, except Build, whose
 * `script` the tier always supplies.
 */
interface BuiltOptions extends Omit<Pick<TierCheckOptions, ConfigurableCheckId>, "Build"> {
  readonly Build: NpmScriptOptions
}

/** How a tier builds one check that takes options. */
interface Recipe<Id extends ConfigurableCheckId> {
  readonly build: (options: BuiltOptions[Id]) => CheckDefinitionConfig
  /** The options the tier passes when no override replaces them. */
  readonly defaults: (settings: TierSettings) => BuiltOptions[Id]
  /** Lays an override over the tier's options when one level is not enough; otherwise the merge is shallow. */
  readonly merge?: (settings: TierSettings, override: TierCheckOptions[Id]) => BuiltOptions[Id]
}

/** The options each built check received, keyed by id. */
type Received = { -readonly [Id in ConfigurableCheckId]?: BuiltOptions[Id] }

const RECIPES: { readonly [Id in ConfigurableCheckId]: Recipe<Id> } = {
  Lint: { build: createLintCheck, defaults: () => ({}) },
  SecurityDeps: {
    build: createSecurityDepsCheck,
    defaults: () => ({ registry: ".repo-contract/exceptions/security-deps.json" }),
  },
  // Isolated: every later reader of `dist` needs this build finished, and none of them overlaps it.
  Build: {
    build: (options) => ({
      ...createNpmScriptCheck(options),
      isolated: true,
    }),
    defaults: () => ({ script: "build", whenMissing: "skip" }),
  },
  DeadCode: { build: createDeadCodeCheck, defaults: () => ({}) },
  Duplication: {
    build: createDuplicationCheck,
    defaults: (settings) => ({ maxPercentage: settings.Duplication.maxPercentage }),
  },
  DocsLinks: {
    build: createBrokenLinksCheck,
    defaults: (settings) => ({
      start: [
        { path: "README.md", mode: "markdown" },
        { path: "docs", mode: "html" },
      ],
      ...(settings.DocsLinks.maxRateLimited === undefined
        ? {}
        : { maxRateLimited: settings.DocsLinks.maxRateLimited }),
    }),
  },
  Coverage: {
    build: createCoverageCheck,
    defaults: (settings) => ({ thresholds: settings.Coverage }),
    // Per metric, so `{ thresholds: { branches: 70 } }` keeps the other three. A value that is not
    // an object reaches the preset unmerged, and the preset refuses it by name.
    merge: (settings, override) => {
      const given = override.thresholds
      if (given !== undefined && (!getIsObject(given) || Array.isArray(given))) return override
      return { ...override, thresholds: { ...settings.Coverage, ...given } }
    },
  },
  TypeResolution: { build: createArethetypeswrongCheck, defaults: () => ({}) },
  QuickStart: { build: createQuickStartCheck, defaults: () => ({}) },
  Crap: {
    build: createCrapCheck,
    defaults: (settings) => ({
      threshold: settings.Crap.threshold,
      maxComplexity: settings.Crap.maxComplexity,
    }),
  },
  DistNoUrls: { build: createDistNoUrlsCheck, defaults: () => ({}) },
  DocsMarkdown: {
    build: createMarkdownlintCheck,
    // Explicit globs keep markdownlint out of node_modules, where a `**` glob runs out of memory.
    defaults: () => ({ globs: ["*.md", "docs/**/*.md"], verdict: "exit-code" }),
  },
  Commits: { build: createCommitlintCheck, defaults: () => ({}) },
  // Isolated and last: Stryker's worker pool would contend with any check running beside it.
  Mutation: {
    build: (options) => ({ ...createMutationCheck(options), isolated: true }),
    defaults: (settings) => ({ minScore: settings.Mutation.minScore }),
  },
}

const DEPENDS_ON: Partial<Record<TierCheckId, readonly TierCheckId[]>> = {
  Coverage: ["Tests"],
  Crap: ["Coverage"],
}

// The format preset rewrites files; a gate must only report them.
const FORMAT_CHECK: CheckDefinitionConfig = {
  ...createFormatCheck(),
  run: ["prettier", "--check", "."],
}

const TESTS_WITH_COVERAGE: CheckDefinitionConfig = {
  ...createTestCheck(),
  run: ["vitest", ...VITEST_RUN_ARGS, ...COVERAGE_VITEST_ARGS],
}

const FIXED_CHECKS: Readonly<Record<FixedCheckId, CheckDefinitionConfig>> = {
  Format: FORMAT_CHECK,
  Typecheck: createTypecheckCheck(),
  Tests: createTestCheck(),
  SecuritySecrets: createSecuritySecretsCheck(),
  Licenses: createLicenseCheck(),
  Packaging: createPublintCheck(),
  BundledDependencies: createBundledDependenciesCheck(),
}

/**
 * @param id - a check id.
 * @returns whether the check takes no options.
 */
function getIsFixed(id: TierCheckId): id is FixedCheckId {
  return Object.hasOwn(FIXED_CHECKS, id)
}

/**
 * A check the overrides turned off. It stays in `checks`, so the run shows it and every
 * `dependsOn` naming it still resolves, and it runs a no-op process instead of its tool.
 * @param id - the check id.
 * @param name - the tier, for the rationale.
 * @returns the turned-off check.
 */
function turnedOff(id: TierCheckId, name: TierName): CheckDefinitionConfig {
  return {
    run: ["node", "-e", ""],
    policy: ({ result }) =>
      checkTerminatedAbnormally(result, "node") ?? {
        outcome: "pass",
        skipped: true,
        rationale: `${id} is off: the ${getTierFactoryName(name)}() overrides set ${id}: false, so its tool did not run.`,
      },
  }
}

/**
 * A plain JavaScript config can pass anything, so an override's type is checked again here.
 * @param value - one override value, not `undefined` and not `false`.
 * @param id - its check id, for the error.
 * @throws {TypeError} when the value is not an options object, or the check takes no options.
 */
function checkOverride(value: unknown, id: TierCheckId): void {
  if (!getIsObject(value) || Array.isArray(value)) {
    throw new TypeError(`The ${id} override must be an options object or false.`)
  }
  if (getIsFixed(id)) {
    throw new TypeError(`${id} takes no options. Pass ${id}: false to turn it off.`)
  }
}

/**
 * @param defaults - the tier's settings.
 * @param received - the options each built check received, keyed by id; `undefined` for a check
 * that takes none. A check the overrides left alone received options made from `defaults`.
 * @returns the settings in force. A check's setting comes from the options it received, or from
 * the preset's own default when an override sets it to `undefined`, as the preset reads it.
 */
function settingsInForce(defaults: TierSettings, received: Received): TierSettings {
  const {
    Coverage: coverageOptions,
    Duplication: duplicationOptions,
    Crap: crapOptions,
    Mutation: mutationOptions,
    DocsLinks: docsLinksOptions,
  } = received
  return {
    Coverage: { ...defaults.Coverage, ...coverageOptions?.thresholds },
    Duplication: duplicationOptions
      ? {
          maxPercentage:
            duplicationOptions.maxPercentage ?? PRESET_SETTINGS.Duplication.maxPercentage,
        }
      : defaults.Duplication,
    Crap: crapOptions
      ? {
          threshold: crapOptions.threshold ?? PRESET_SETTINGS.Crap.threshold,
          maxComplexity: crapOptions.maxComplexity ?? PRESET_SETTINGS.Crap.maxComplexity,
        }
      : defaults.Crap,
    Mutation: mutationOptions
      ? { minScore: mutationOptions.minScore ?? PRESET_SETTINGS.Mutation.minScore }
      : defaults.Mutation,
    DocsLinks: docsLinksOptions
      ? docsLinksOptions.maxRateLimited === undefined
        ? {}
        : { maxRateLimited: docsLinksOptions.maxRateLimited }
      : defaults.DocsLinks,
  }
}

/**
 * Builds one check that takes options and is not turned off, and records the options it received.
 * @param id - the check id.
 * @param override - the override's options, or `undefined` for the tier's own.
 * @param settings - the tier's settings.
 * @param received - where the options the check received are recorded.
 * @returns the check.
 */
function buildConfigurable<Id extends ConfigurableCheckId>(
  id: Id,
  override: TierCheckOptions[Id] | undefined,
  settings: TierSettings,
  received: Received,
): CheckDefinitionConfig {
  // `id` comes from `getTierChecks`, never from a caller, so it is always an own key here.
  const recipe: Recipe<Id> = RECIPES[id]
  const defaults = recipe.defaults(settings)
  const options =
    override === undefined
      ? defaults
      : (recipe.merge?.(settings, override) ?? { ...defaults, ...override })
  received[id] = options
  return recipe.build(options)
}

/**
 * Builds a tier: its checks in schedule order and the metadata `explain` reads back.
 * @param name - the tier.
 * @param overrides - options per check id, or `false` to turn a check off.
 * @returns the tier's config.
 * @throws {TypeError} on an unknown tier, overrides that are not an object, an override for a
 * check the tier lacks, or an override value that is neither `false` nor an options object the
 * check accepts.
 */
function buildTier<Id extends TierCheckId>(
  name: TierName,
  overrides: TierOverrides<Id>,
): TierConfig<Id> {
  const ids = getTierChecks(name)
  const defaults = getTierSettings(name)
  // A plain JavaScript config can pass anything. A string's indexes would read as unknown check ids.
  const shape: unknown = overrides
  if (!getIsObject(shape) || Array.isArray(shape)) {
    throw new TypeError(
      `${getTierFactoryName(name)}() takes an object of overrides keyed by check id.`,
    )
  }
  // Own fields only: an id another library put on Object.prototype (`Lint: false`) must not turn a check off.
  const given: TierOverrides = ownFields(overrides)
  const unknownId = Object.keys(given).find((key) => !getIsOneOf(ids, key))
  if (unknownId !== undefined) {
    throw new TypeError(
      `${getTierFactoryName(name)}() has no check "${unknownId}". Its checks are ${ids.join(", ")}.`,
    )
  }

  const hasCoverage = ids.includes("Coverage")
  const checks: Record<string, CheckDefinitionConfig> = {}
  const received: Received = {}
  const off: TierCheckId[] = []
  for (const id of ids) {
    const value = given[id]
    if (value === false) {
      off.push(id)
      checks[id] = turnedOff(id, name)
      continue
    }
    if (value !== undefined) checkOverride(value, id)
    // Coverage and Crap read the reports this test run writes.
    const built = getIsFixed(id)
      ? id === "Tests" && hasCoverage
        ? TESTS_WITH_COVERAGE
        : FIXED_CHECKS[id]
      : buildConfigurable(id, value, defaults, received)
    const dependsOn = ownEntry(DEPENDS_ON, id)
    const check = dependsOn === undefined ? built : { ...built, dependsOn }
    checks[id] = LIBRARY_ONLY_CHECKS.includes(id) ? passWhenPrivate(id, check) : check
  }

  return {
    checks: checks as TierChecks<Id>,
    tier: {
      name,
      overrides,
      checks: ids,
      off,
      settings: settingsInForce(defaults, received),
      planned: getPlannedChecks(name),
    },
  }
}

/**
 * Format, Lint, Typecheck, Tests, SecuritySecrets and SecurityDeps: what every codebase with
 * source code needs.
 * @param overrides - options per check id, or `false` to turn a check off.
 * @returns the checks and the tier's metadata, to spread into `defineRepoContract`.
 * @throws {TypeError} on overrides that are not an object, an override for a check the tier
 * lacks, or one that is neither `false` nor an options object the check accepts.
 * @example
 * ```ts
 * import { spawn } from "node:child_process"
 * import { defineRepoContract } from "repo-contract"
 * import { createBasicTier } from "repo-contract/tiers"
 *
 * export default defineRepoContract({
 *   spawn,
 *   env: process.env,
 *   ...createBasicTier({ Lint: false }),
 * })
 * ```
 * @beta
 */
export function createBasicTier(
  overrides: TierOverrides<BasicCheckId> = {},
): TierConfig<BasicCheckId> {
  return buildTier("basic", overrides)
}

/**
 * `basic` plus Build, DeadCode, Duplication (2%), Licenses, DocsLinks and Coverage (80% of lines
 * and statements): what built, shipped and maintained code needs. Tests also writes the coverage
 * reports Coverage reads.
 * @param overrides - options per check id, or `false` to turn a check off.
 * @returns the checks and the tier's metadata, to spread into `defineRepoContract`.
 * @throws {TypeError} on overrides that are not an object, an override for a check the tier
 * lacks, or one that is neither `false` nor an options object the check accepts.
 * @example
 * ```ts
 * import { spawn } from "node:child_process"
 * import { defineRepoContract } from "repo-contract"
 * import { createAppTier } from "repo-contract/tiers"
 *
 * export default defineRepoContract({
 *   spawn,
 *   env: process.env,
 *   ...createAppTier({ Coverage: { thresholds: { branches: 70 } } }),
 * })
 * ```
 * @beta
 */
export function createAppTier(overrides: TierOverrides<AppCheckId> = {}): TierConfig<AppCheckId> {
  return buildTier("app", overrides)
}

/**
 * `app` plus Packaging, TypeResolution, BundledDependencies and QuickStart: what keeps a package
 * working for the people who install it. On a `private: true` package these four pass as not
 * applicable.
 * @param overrides - options per check id, or `false` to turn a check off.
 * @returns the checks and the tier's metadata, to spread into `defineRepoContract`.
 * @throws {TypeError} on overrides that are not an object, an override for a check the tier
 * lacks, or one that is neither `false` nor an options object the check accepts.
 * @example
 * ```ts
 * import { spawn } from "node:child_process"
 * import { defineRepoContract } from "repo-contract"
 * import { createLibraryTier } from "repo-contract/tiers"
 *
 * export default defineRepoContract({
 *   spawn,
 *   env: process.env,
 *   ...createLibraryTier({ Duplication: { path: "src" } }),
 * })
 * ```
 * @beta
 */
export function createLibraryTier(
  overrides: TierOverrides<LibraryCheckId> = {},
): TierConfig<LibraryCheckId> {
  return buildTier("library", overrides)
}

/**
 * `library` plus Crap (30, complexity 20), DistNoUrls, DocsMarkdown, Commits and Mutation (score
 * 80, no unconfirmed Timeout). Coverage rises to 80% on all four metrics and Duplication falls to
 * 0.75%. DocsLinks fails on any link left rate-limited (`maxRateLimited: 0`), after linkinator's
 * retries.
 * @param overrides - options per check id, or `false` to turn a check off.
 * @returns the checks and the tier's metadata, to spread into `defineRepoContract`.
 * @throws {TypeError} on overrides that are not an object, or an override that is neither
 * `false` nor an options object the check accepts.
 * @example
 * ```ts
 * import { spawn } from "node:child_process"
 * import { defineRepoContract } from "repo-contract"
 * import { createStrictTier } from "repo-contract/tiers"
 *
 * export default defineRepoContract({
 *   spawn,
 *   env: process.env,
 *   ...createStrictTier({ Mutation: { minScore: 90 } }),
 * })
 * ```
 * @beta
 */
export function createStrictTier(overrides: TierOverrides = {}): TierConfig<StrictCheckId> {
  return buildTier("strict", overrides)
}

/**
 * Builds a tier chosen at run time, as `init --preset <tier>` and `explain` do.
 * @param name - the tier.
 * @param overrides - options per check id, or `false` to turn a check off.
 * @returns the checks and the tier's metadata.
 * @throws {TypeError} on an unknown tier, overrides that are not an object, an override for a
 * check the tier lacks, or one that is neither `false` nor an options object the check accepts.
 * @example
 * ```ts
 * import { createTier } from "repo-contract/tiers"
 *
 * const name = process.env.CONTRACT_TIER === "strict" ? "strict" : "library"
 * export const contract = createTier(name, { Commits: false })
 * ```
 * @beta
 */
export function createTier(name: TierName, overrides: TierOverrides = {}): TierConfig<TierCheckId> {
  return buildTier(name, overrides)
}
