// Fixed, hand-maintained table from each published preset (src/presets/index.ts) to the npm
// dependency its underlying CLI needs. It is taken from GUIDE.md's preset table. It is not
// derived from metadata added to the preset modules themselves. That would change
// already-published preset modules for the sake of a scaffolding helper. See
// specs/surface.md#init.
//
// test/unit/bin/preset-catalog.test.ts proves these ids, through getPresetFactoryName, match
// src/presets/index.ts's exports. test/unit/docs/guide-presets.test.ts proves each mapping matches GUIDE.md's
// table. Neither proves a mapping names the package that ships the preset's CLI. That is
// the accepted limit of a hand-maintained table.
//
// `distNoUrls` maps to `DIST_OUTPUT`, a pseudo-dependency. It needs no CLI at all, only a package
// that publishes a built `dist/`. So `detectPresets` detects it from package.json's
// `main`/`module`/`types`/`files`/`exports` instead of from `devDependencies`.
//
// `securityDeps` maps to `null`, not an npm package name. It shells out to `npm` itself (see
// GUIDE.md's preset table). `npm` is always present, because this script already runs via
// `npx`/`npm exec`. It goes through the same detection loop as every other preset below, with an
// always-true answer, not a separate branch elsewhere.
//
// `aiReview` maps to `AGENT_COMMAND`, a pseudo-dependency that is never detected. The preset runs
// the agent a consumer names in its required `agent` option, so `init` has no command to write for
// it. It is listed under "Not detected" with a pointer to GUIDE.md instead.
//
// `bundledDependencies` maps to `PUBLISHED_PACKAGE`, a pseudo-dependency. It needs no CLI, and it
// guards what npm publishes, so `detectPresets` detects it for every package.json not marked
// `"private": true`, the same way publishing checks are on for every published package.
//
// `quickStart` maps to `QUICK_START_BLOCK`, a pseudo-dependency that is never detected. It runs
// the commands of a README block the consumer marks, so `init` cannot tell it is wanted.
//
// `sbom` maps to `NPM_LOCKFILE`, a pseudo-dependency that is never detected. It needs no CLI, only
// `package-lock.json`, but it fails until the consumer has written and committed the SBOM
// documents, so adding it to a fresh config would fail the first run.
/** The pseudo-dependency `distNoUrls` maps to: see the comment above. */
export const DIST_OUTPUT = "dist/"

/** The pseudo-dependency `aiReview` maps to: see the comment above. */
export const AGENT_COMMAND = "agent command"

/** The pseudo-dependency `bundledDependencies` maps to: see the comment above. */
export const PUBLISHED_PACKAGE = "published package"

/** The pseudo-dependency `quickStart` maps to: see the comment above. */
export const QUICK_START_BLOCK = "quick-start block"

/** The pseudo-dependency `sbom` maps to: see the comment above. */
export const NPM_LOCKFILE = "npm lockfile"

/** The pseudo-dependency `npmScript` maps to. It runs a script the consumer names, so `init` cannot tell which. */
export const NPM_SCRIPT = "npm script"

/**
 * The pseudo-dependency of presets that need no tool but would fail a repository without the file they check
 * (CODEOWNERS, `.changeset/`, an `.nvmrc`), or that need options (`command`).
 */
export const OPT_IN = "opt-in"

/** Pseudo-dependencies `init` never detects: the consumer opts in by writing the check. */
const NEVER_DETECTED = new Set([AGENT_COMMAND, QUICK_START_BLOCK, NPM_LOCKFILE, NPM_SCRIPT, OPT_IN])

// Flat `init` leaves these to tiers. Coverage reads the reports a test run writes only when Tests
// gets the coverage flags, Crap reads Coverage's, and Mutation must run alone. A tier wires all
// three; a flat config would need a second, hand-written copy of that wiring.
/** Presets flat `init` never adds: `init --preset app` adds coverage, `--preset strict` all three. */
export const TIER_ONLY_PRESETS = new Set(["coverage", "crap", "mutation"])

/** The tier names `init --preset` accepts, loosest first. A unit test pins them to repo-contract/tiers. */
export const TIER_PRESET_NAMES = ["basic", "app", "library", "strict"]

/** The preset behind each tier check id, so `init --preset` can name a tier's missing tools. */
export const TIER_CHECK_PRESETS = {
  Format: "format",
  Lint: "lint",
  Typecheck: "typecheck",
  Tests: "test",
  SecuritySecrets: "securitySecrets",
  SecurityDeps: "securityDeps",
  Build: "npmScript",
  DeadCode: "deadCode",
  Duplication: "duplication",
  Licenses: "license",
  DocsLinks: "brokenLinks",
  Coverage: "coverage",
  Packaging: "publint",
  TypeResolution: "arethetypeswrong",
  BundledDependencies: "bundledDependencies",
  QuickStart: "quickStart",
  Crap: "crap",
  DistNoUrls: "distNoUrls",
  DocsMarkdown: "markdownlint",
  Commits: "commitlint",
  Mutation: "mutation",
}

/** Dependencies that are not npm packages a consumer installs. */
const PSEUDO_DEPENDENCIES = new Set([
  DIST_OUTPUT,
  AGENT_COMMAND,
  PUBLISHED_PACKAGE,
  QUICK_START_BLOCK,
  NPM_LOCKFILE,
  NPM_SCRIPT,
])

/**
 * The tier checks whose tool is not a devDependency, so `init --preset` can say what to install.
 * @param checkIds - The tier's check ids, in run order.
 * @param packageJson - Parsed package.json content.
 * @returns One entry per check with a missing npm tool, in `checkIds` order.
 */
export function missingTierTools(checkIds, packageJson) {
  const declared = new Set(Object.keys(packageJson.devDependencies ?? {}))
  return checkIds.flatMap((check) => {
    const preset = Object.hasOwn(TIER_CHECK_PRESETS, check) ? TIER_CHECK_PRESETS[check] : undefined
    const dependency = preset === undefined ? null : PRESET_DEPENDENCIES[preset]
    if (dependency === null || PSEUDO_DEPENDENCIES.has(dependency)) return []
    return packagesOf(dependency)
      .filter((name) => !declared.has(name))
      .map((name) => ({ check, preset, dependency: name }))
  })
}

/**
 * @param dependency - One PRESET_DEPENDENCIES value that names npm packages.
 * @returns The packages, as a list even when there is one.
 */
function packagesOf(dependency) {
  return Array.isArray(dependency) ? dependency : [dependency]
}

export const PRESET_DEPENDENCIES = {
  test: "vitest",
  e2e: "@playwright/test",
  lint: "eslint",
  format: "prettier",
  typecheck: "typescript",
  deadCode: "knip",
  duplication: "jscpd",
  stylelint: "stylelint",
  markdownlint: "markdownlint-cli2",
  cspell: "cspell",
  brokenLinks: "linkinator",
  distNoUrls: DIST_OUTPUT,
  bundledDependencies: PUBLISHED_PACKAGE,
  securityDeps: null,
  securitySecrets: "secretlint",
  license: "licensee",
  commitlint: "@commitlint/cli",
  publint: "publint",
  arethetypeswrong: "@arethetypeswrong/cli",
  aiReview: AGENT_COMMAND,
  quickStart: QUICK_START_BLOCK,
  sbom: NPM_LOCKFILE,
  coverage: "@vitest/coverage-v8",
  crap: "@danibram/crap4ts",
  // createStrykerConfig() sets testRunner "vitest", which Stryker loads only from its runner plugin.
  mutation: ["@stryker-mutator/core", "@stryker-mutator/vitest-runner"],
  npmScript: NPM_SCRIPT,
  lockfile: OPT_IN,
  engines: OPT_IN,
  codeowners: OPT_IN,
  changeset: OPT_IN,
  command: OPT_IN,
  editorconfig: "editorconfig",
  githubActions: OPT_IN,
  adrGovernance: OPT_IN,
  securityNetwork: OPT_IN,
  suppressionGovernance: OPT_IN,
  openssfScorecard: OPT_IN,
  // It uploads the manifests to Socket, so `init` never adds it on its own.
  socket: OPT_IN,
  size: OPT_IN,
}

/**
 * The factory `repo-contract/presets` exports for a preset id: `deadCode` -> `createDeadCodeCheck`.
 * The id stays the generated config's check id; only the import is the factory.
 * @param {string} preset - A PRESET_DEPENDENCIES key.
 * @returns {string} The exported factory's name.
 */
export function getPresetFactoryName(preset) {
  return `create${preset.charAt(0).toUpperCase()}${preset.slice(1)}Check`
}

/**
 * The factory `repo-contract/tiers` exports for a tier: `strict` -> `createStrictTier`.
 * @param {string} tier - One of TIER_PRESET_NAMES.
 * @returns {string} The exported factory's name.
 */
export function getTierFactoryName(tier) {
  return `create${tier.charAt(0).toUpperCase()}${tier.slice(1)}Tier`
}

/**
 * Every value anywhere inside `value` that is not an object or array. An `exports` map nests
 * arbitrarily, and an array's values are its items.
 * @param value - Any parsed JSON value.
 * @returns the strings, numbers, booleans and nulls it contains.
 */
function leavesOf(value) {
  return value !== null && typeof value === "object"
    ? Object.values(value).flatMap(leavesOf)
    : [value]
}

/**
 * Whether package.json publishes a built `dist/` directory (its entry points or `files` allowlist
 * name it).
 * @param packageJson - Parsed package.json content.
 * @returns `true` when any entry point or `files` entry is `dist` or lives under it.
 */
function publishesDist(packageJson) {
  const references = leavesOf([
    packageJson.main,
    packageJson.module,
    packageJson.types,
    packageJson.files,
    packageJson.exports,
  ])
  // Only a string can read as dist: no number, boolean or null converts to one that does.
  return references.some((reference) => /^(\.\/)?dist(\/|$)/.test(String(reference)))
}

/**
 * Detects which presets' underlying CLIs are already declared in a consumer's package.json.
 * Checks `devDependencies` only. GUIDE.md's presets table says each preset's CLI "is already a
 * devDependency of your repository". A production `dependencies` entry is not the documented
 * place to declare one.
 * @param packageJson - Parsed package.json content.
 * @returns detected preset names (in PRESET_DEPENDENCIES's declared order) and, for each skipped
 * preset, the dependency name that was missing.
 */
export function detectPresets(packageJson) {
  const declared = new Set(Object.keys(packageJson.devDependencies ?? {}))

  const detected = []
  const skipped = []

  for (const [preset, dependency] of Object.entries(PRESET_DEPENDENCIES)) {
    const present =
      dependency === null ||
      (dependency === DIST_OUTPUT
        ? publishesDist(packageJson)
        : dependency === PUBLISHED_PACKAGE
          ? packageJson.private !== true
          : !NEVER_DETECTED.has(dependency) &&
            !TIER_ONLY_PRESETS.has(preset) &&
            // Each preset flat init adds needs one package; Mutation's two are a tier's to name.
            declared.has(dependency))
    if (present) {
      detected.push(preset)
    } else {
      skipped.push({ preset, dependency })
    }
  }

  return { detected, skipped }
}

/**
 * The version range each installable tool is tested with. `init --install` installs
 * `name@range`, so a new project gets the versions the presets are verified against. A unit test
 * compares every range to this package's own devDependencies, so the table cannot drift.
 */
export const TESTED_RANGES = {
  "@arethetypeswrong/cli": "^0.18.5",
  "@commitlint/cli": "^21.2.2",
  "@danibram/crap4ts": "^0.6.0",
  "@secretlint/secretlint-rule-preset-recommend": "^13.0.5",
  "@stryker-mutator/core": "^10.2.0",
  "@stryker-mutator/vitest-runner": "^10.2.0",
  "@types/node": "^26.6.5",
  "@vitest/coverage-v8": "^5.0.5",
  eslint: "^10.13.0",
  jscpd: "^5.0.16",
  knip: "^6.32.3",
  licensee: "^12.0.2",
  linkinator: "^8.0.4",
  "markdownlint-cli2": "^0.24.0",
  prettier: "3.9.10",
  publint: "^0.3.24",
  secretlint: "^13.0.5",
  tsx: "^4.23.12",
  typescript: "^6.0.3",
  "typescript-eslint": "^8.65.0",
  vitest: "^5.0.5",
}

/** Packages a generated tool config imports, by the preset whose config needs them. */
export const TOOL_CONFIG_PACKAGES = {
  format: [],
  typecheck: ["@types/node"],
  lint: ["typescript-eslint"],
  test: [],
  deadCode: [],
  securitySecrets: ["@secretlint/secretlint-rule-preset-recommend"],
}

/**
 * @param names - Package names.
 * @returns `name@range` for each name with a tested range, and the bare name for any other.
 */
export function installSpecs(names) {
  return names.map((name) =>
    Object.hasOwn(TESTED_RANGES, name) ? `${name}@${TESTED_RANGES[name]}` : name,
  )
}

/**
 * Picks the package manager from the lockfile in the project.
 * @param exists - Whether a file exists in the project directory.
 * @returns `pnpm`, `yarn` or `npm`; `npm` when neither lockfile is there.
 */
export function packageManagerFor(exists) {
  if (exists("pnpm-lock.yaml")) return "pnpm"
  if (exists("yarn.lock")) return "yarn"
  return "npm"
}

/** Lockfiles of package managers `init` does not support. Each one alone makes it fall back to npm. */
const UNSUPPORTED_LOCKFILES = ["bun.lock", "bun.lockb"]

/**
 * Says why `init` uses npm when the only lockfile is one it does not support, so the fallback is never silent.
 * @param exists - Whether a file exists in the project directory.
 * @returns The one-line notice, or `undefined` when a supported lockfile decides or none is there.
 */
export function unsupportedLockfileNotice(exists) {
  const supported = ["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock"]
  if (supported.some((name) => exists(name))) return undefined
  const found = UNSUPPORTED_LOCKFILES.find((name) => exists(name))
  if (found === undefined) return undefined
  return (
    `repo-contract init: found ${found}, but Bun is not a supported package manager, so init uses npm. ` +
    "To use pnpm or Yarn instead, run `pnpm install` or `yarn install` first so its lockfile exists, then run init again."
  )
}

/**
 * @param manager - A package manager from {@link packageManagerFor}.
 * @param specs - The `name@range` arguments to install as devDependencies.
 * @returns The program and its argument array. No shell reads it.
 */
export function installCommand(manager, specs) {
  return manager === "npm"
    ? { command: "npm", args: ["i", "-D", ...specs] }
    : { command: manager, args: ["add", "-D", ...specs] }
}

/**
 * @param manager - A package manager from {@link packageManagerFor}.
 * @returns The command line that runs the `contract` script.
 */
export function runCommandFor(manager) {
  return `${manager} run contract`
}
