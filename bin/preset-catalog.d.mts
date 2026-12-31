export type PresetName =
  | "test"
  | "e2e"
  | "lint"
  | "format"
  | "typecheck"
  | "deadCode"
  | "duplication"
  | "stylelint"
  | "markdownlint"
  | "brokenLinks"
  | "distNoUrls"
  | "securityDeps"
  | "securitySecrets"
  | "license"
  | "commitlint"
  | "publint"
  | "arethetypeswrong"
  | "aiReview"
  | "bundledDependencies"
  | "quickStart"
  | "sbom"
  | "coverage"
  | "crap"
  | "mutation"
  | "npmScript"
  | "lockfile"
  | "engines"
  | "codeowners"
  | "changeset"
  | "command"
  | "editorconfig"
  | "cspell"
  | "githubActions"
  | "adrGovernance"
  | "securityNetwork"
  | "suppressionGovernance"
  | "openssfScorecard"
  | "size"

export declare const DIST_OUTPUT: "dist/"

export declare const AGENT_COMMAND: "agent command"

export declare const PUBLISHED_PACKAGE: "published package"

export declare const QUICK_START_BLOCK: "quick-start block"

export declare const NPM_LOCKFILE: "npm lockfile"

export declare const NPM_SCRIPT: "npm script"

export declare const OPT_IN: "opt-in"

/** A preset's npm package, or several when it needs them all, as `mutation` does. */
export declare const PRESET_DEPENDENCIES: Readonly<
  Record<PresetName, string | readonly string[] | null>
>

/** The factory `repo-contract/presets` exports for a preset id: `deadCode` -> `createDeadCodeCheck`. */
export declare function getPresetFactoryName(preset: string): string

/** The factory `repo-contract/tiers` exports for a tier: `strict` -> `createStrictTier`. */
export declare function getTierFactoryName(tier: string): string

export interface SkippedPreset {
  readonly preset: PresetName
  readonly dependency: string | readonly string[]
}

export interface DetectPresetsResult {
  readonly detected: readonly PresetName[]
  readonly skipped: readonly SkippedPreset[]
}

export declare function detectPresets(packageJson: {
  // A package.json usually has both fields, so this type accepts `dependencies` too. The
  // implementation reads only `devDependencies` (preset-catalog.mjs's doc comment says why).
  readonly dependencies?: Readonly<Record<string, string>>
  readonly devDependencies?: Readonly<Record<string, string>>
  // Read only to detect a published `dist/` (the `distNoUrls` preset).
  readonly main?: string
  readonly module?: string
  readonly types?: string
  readonly files?: readonly string[]
  readonly exports?: unknown
  // Read only to detect a published package (the `bundledDependencies` preset).
  readonly private?: unknown
}): DetectPresetsResult

export declare const TIER_ONLY_PRESETS: ReadonlySet<PresetName>

export type TierPresetName = "basic" | "app" | "library" | "strict"

export declare const TIER_PRESET_NAMES: readonly TierPresetName[]

export declare const TIER_CHECK_PRESETS: Readonly<Record<string, PresetName>>

export interface MissingTierTool {
  readonly check: string
  readonly preset: PresetName
  readonly dependency: string
}

export declare function missingTierTools(
  checkIds: readonly string[],
  packageJson: {
    readonly dependencies?: Readonly<Record<string, string>>
    readonly devDependencies?: Readonly<Record<string, string>>
  },
): readonly MissingTierTool[]

export type PackageManager = "npm" | "pnpm" | "yarn"

export declare const TESTED_RANGES: Readonly<Record<string, string>>

export declare const TOOL_CONFIG_PACKAGES: Readonly<Record<string, readonly string[]>>

export declare function installSpecs(names: readonly string[]): string[]

export declare function packageManagerFor(exists: (file: string) => boolean): PackageManager

/** The notice `init` prints when the only lockfile is one it does not support, or `undefined`. */
export declare function unsupportedLockfileNotice(
  exists: (file: string) => boolean,
): string | undefined

export declare function installCommand(
  manager: PackageManager,
  specs: readonly string[],
): { command: string; args: string[] }

export declare function runCommandFor(manager: PackageManager): string
