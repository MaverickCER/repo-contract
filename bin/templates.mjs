import { getPresetFactoryName, getTierFactoryName, TIER_PRESET_NAMES } from "./preset-catalog.mjs"

// A generated repo-contract.config.mts imports node's child-process module and reads the ambient
// environment. That file belongs to the CONSUMER, which is what
// specs/capabilities.md#consumer-supplied-capabilities expects. The two lines that do it are plain
// text in bin/repo-contract.mjs, the one file the AmbientCapabilities check exempts, which passes
// them to the config builders below as `lines`.

// The single source of truth for the generated `scripts/contract.mjs`. It does not depend on what
// is detected. test/unit/bin/templates.test.ts asserts that GUIDE.md's runner code block equals it
// byte for byte. Edit both in the same change. `--json` exists so an agent reads the run without a
// hand-written runner; test/integration/cli/contract-runner.test.ts runs it against the schemas.
export const CONTRACT_RUNNER_TEMPLATE = `// scripts/contract.mjs: the entry point, and the whole of it
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs"
import { renderReport, runRepoContract, serializeRun } from "repo-contract"
import config from "../repo-contract.config.mjs"

// Some tools write their report into reports/ but do not create the folder.
mkdirSync("reports", { recursive: true })
const run = await runRepoContract(config)
// --format=<name> writes one report: sarif, junit, ctrf, annotations, badge, markdown or json.
// --output=<path> sends it to that file, and the usual lines still print.
/** @param {string} name a flag name, such as "format" */
const option = (name) =>
  process.argv
    .find((arg) => arg.startsWith(\`--\${name}=\`))
    ?.slice(name.length + 3)
const format = option("format")
const output = option("output")
const location = "repo-contract.config.mts"
const root = process.cwd()
let failed = false
// A report that cannot be rendered is named and fails the run; everything else still prints.
/** @param {string} name a report format, such as "sarif" */
const render = (name) => {
  try {
    return renderReport(run, name, { location, root })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    console.error(\`Could not write the \${name} report: \${reason}\`)
    failed = true
    return undefined
  }
}
const report = format === undefined ? undefined : render(format)
if (report !== undefined && output !== undefined) writeFileSync(output, report)
// --summary=<path> also appends the markdown report to that file, such as $GITHUB_STEP_SUMMARY.
const summary = option("summary")
const summaryText = summary === undefined ? undefined : render("markdown")
if (summary !== undefined && summaryText !== undefined)
  appendFileSync(summary, summaryText)
if (report !== undefined && output === undefined) {
  process.stdout.write(report)
} else if (process.argv.includes("--json")) {
  // The evidence and verdict documents, each valid against its repo-contract/schema file.
  const { evidence, verdict } = serializeRun(run)
  console.log(
    \`{ "evidence": \${evidence.trim()}, "verdict": \${verdict.trim()} }\`,
  )
} else {
  // In GitHub Actions each check folds into a group titled with its outcome, so the log opens short.
  const grouped = config.env?.GITHUB_ACTIONS === "true"
  for (const [id, result] of Object.entries(run.verdict.checks)) {
    const label = result.skipped ? "SKIP" : result.outcome.toUpperCase()
    const line = \`[\${label}] \${id}\`
    console.log(grouped ? \`::group::\${line}\` : \`\${line}: \${result.rationale}\`)
    // A line of tool output that starts with :: would run as a workflow command, so it is defused.
    if (grouped) console.log(result.rationale.replace(/^(\\s*)::/gm, "$1: :"))
    // The next step a policy gave, printed last so it is the line to copy.
    const fix = result.outcome === "pass" ? undefined : result.fix
    if (fix?.command) console.log(\`  Fix: \${fix.command}\`)
    if (fix?.docs) console.log(\`  Docs: \${fix.docs}\`)
    if (grouped) console.log("::endgroup::")
  }
  // An interrupted run (Ctrl-C, a CI cancel) names the checks it stopped; the verdict has failed.
  const unfinished = run.verdict.unfinished ?? []
  if (unfinished.length > 0)
    console.log(\`[STOPPED] did not finish: \${unfinished.join(", ")}\`)
}
process.exitCode = run.verdict.passed && !failed ? 0 : 1
`

/**
 * Builds `repo-contract.config.mts`'s content for the given set of detected preset names, in
 * `preset-catalog.mjs`'s declared order. Every generated file is valid, importable TypeScript:
 * `detectedPresets` always contains at least `securityDeps` (see preset-catalog.mjs), so there's
 * no empty-`checks`-object case to special-case here.
 *
 * `.mts`, not `.ts`: Node always treats an `.mts` file as ESM, whatever the consumer's
 * `package.json` says about `"type": "module"`. `npm init` does not set that field. A plain `.ts`
 * config would then compile to CommonJS, and the ESM `.mjs` runner would import it through Node's
 * CJS/ESM default-export interop. That interop binds the whole `module.exports`, not its
 * `.default`, so `config.checks` becomes `undefined` and `runRepoContract` rejects it. `.mts`
 * avoids that without touching the consumer's `package.json`.
 * @param detectedPresets - Preset names to import and wire into `checks`, in the order they
 * should appear.
 * @param lines - The generated file's `spawn` import and `env` entry, from bin/repo-contract.mjs.
 * @returns The full file content, ending with a trailing newline.
 */
export function buildConfigTemplate(detectedPresets, lines) {
  // Each preset id stays the check id; the import is its factory.
  const importList = detectedPresets.map(getPresetFactoryName).join(", ")
  const checkEntries = detectedPresets
    .map((name) => `    ${name}: ${getPresetFactoryName(name)}(),`)
    .join("\n")

  return `// repo-contract.config.mts, generated by \`repo-contract init\`. This file is yours: edit it freely.
//
// Each check below was detected from this repository's package.json. GUIDE.md's preset table
// (https://github.com/MaverickCER/repo-contract/blob/main/GUIDE.md#presets) says what each one wraps
// and which options it takes. A policy can also read another check's result to relate the two.
// GUIDE.md's cross-check example shows how
// (https://github.com/MaverickCER/repo-contract/blob/main/GUIDE.md#a-fuller-example-cross-check-policy).
// Nothing below adds one for you.
${lines.spawnImport}
import { defineRepoContract, withholdStepFiles } from "repo-contract"
import { ${importList} } from "repo-contract/presets"

export default defineRepoContract({
  spawn,
  ${lines.envEntry}
  checks: {
${checkEntries}
  },
})
`
}

/**
 * Builds `repo-contract.config.mts`'s content for `init --preset <tier>`: one spread of the tier,
 * with the same `spawn` and `env` the flat config supplies. `.mts` for the reason
 * {@link buildConfigTemplate} gives.
 * @param tier - `basic`, `app`, `library` or `strict`.
 * @param lines - The generated file's `spawn` import and `env` entry, from bin/repo-contract.mjs.
 * @returns The full file content, ending with a trailing newline.
 * @throws {RangeError} When `tier` is not a tier name.
 */
export function buildTierConfigTemplate(tier, lines) {
  if (!TIER_PRESET_NAMES.includes(tier)) {
    throw new RangeError(
      `"${String(tier)}" is not a tier. Choose one of ${TIER_PRESET_NAMES.join(", ")}.`,
    )
  }
  const factory = getTierFactoryName(tier)
  return `// repo-contract.config.mts, generated by \`repo-contract init --preset ${tier}\`. This file is yours: edit it freely.
//
// ${factory}() returns every check of the ${tier} tier with the tier's settings. Pass it one object,
// keyed by check id, to change a check's options or to turn it off: ${factory}({ Typecheck: false }).
// \`npx repo-contract explain\` lists what this config runs and every setting looser than the tier.
// GUIDE.md's tier table (https://github.com/MaverickCER/repo-contract/blob/main/GUIDE.md#tiers)
// says what each tier holds and why.
${lines.spawnImport}
import { defineRepoContract, withholdStepFiles } from "repo-contract"
import { ${factory} } from "repo-contract/tiers"

export default defineRepoContract({
  spawn,
  ${lines.envEntry}
  ...${factory}(),
})
`
}

/**
 * A spread of a call, as `init --preset` writes a tier: `...createStrictTier(`. The name is checked against the
 * tier factories after the match, so the pattern stays a literal the backtracking scan can read.
 */
const CALL_SPREAD = /\.\.\.\s*([\w$]+)\s*\(/g

/**
 * A string literal, or a comment. At each position a string is tried before a comment, so a `//`
 * inside a string, such as a URL, stays part of the string. An unclosed string or block comment
 * runs to the end, so every match that starts succeeds and the scan stays linear. Regular
 * expression literals are not recognized, so a quote inside one can hide a spread.
 */
const STRING_OR_COMMENT =
  /"(?:[^"\\]|\\[\s\S])*"?|'(?:[^'\\]|\\[\s\S])*'?|`(?:[^`\\]|\\[\s\S])*`?|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g

/**
 * Reads which tier a config spreads, so `init` can describe a config it kept. Comments and
 * strings are skipped, so a commented-out spread, or one quoted in a string, does not count.
 * @param text - A config file's text.
 * @returns The first tier spread in it, or `undefined` when it spreads none.
 */
export function spreadTierOf(text) {
  // Neither a comment nor a string holds a spread. Each becomes a space, not nothing, so the
  // tokens on either side stay apart, as in JavaScript.
  const code = text.replace(STRING_OR_COMMENT, " ")
  for (const [, name] of code.matchAll(CALL_SPREAD)) {
    const tier = TIER_PRESET_NAMES.find((candidate) => getTierFactoryName(candidate) === name)
    if (tier !== undefined) return tier
  }
  return undefined
}

/**
 * The opening lines of `init --preset`. `init` never rewrites a config, so a kept one is
 * described as it is, not as the tier asked for.
 * @param requested - The tier given to `--preset`.
 * @param keptText - The text of the config `init` kept, or `undefined` when it wrote one.
 * @returns The lines, and the tier the config on disk spreads (`undefined` when it spreads none).
 */
export function tierInitHeadline(requested, keptText) {
  if (keptText === undefined) {
    return { lines: [`repo-contract initialized: tier ${requested}`], tier: requested }
  }
  const kept = spreadTierOf(keptText)
  const opening = "repo-contract init: kept the existing repo-contract.config.mts"
  const restart = "or delete the file and run init again."
  if (kept === requested) {
    return { lines: [`${opening}, which already spreads tier ${kept}.`], tier: kept }
  }
  if (kept === undefined) {
    return {
      lines: [
        `${opening}, which spreads no tier.`,
        `To use ${requested}, spread ${getTierFactoryName(requested)}() in it, ${restart}`,
      ],
      tier: undefined,
    }
  }
  return {
    lines: [
      `${opening}, which spreads tier ${kept}, not ${requested}.`,
      `To move to ${requested}, spread ${getTierFactoryName(requested)}() in place of ${getTierFactoryName(kept)}(), ${restart}`,
    ],
    tier: kept,
  }
}

const GENERATED = "Generated by repo-contract init. This file is yours: edit it freely."

/**
 * The minimal config for each tool a tier runs, keyed by preset. `file` is what init writes;
 * `alternates` are other names the tool reads, so a project with one of them keeps it.
 * Every file says it was generated, and init never overwrites one.
 */
export const TOOL_CONFIGS = [
  {
    preset: "format",
    file: ".prettierrc.json",
    alternates: [
      ".prettierrc",
      ".prettierrc.yaml",
      ".prettierrc.yml",
      ".prettierrc.json5",
      ".prettierrc.js",
      ".prettierrc.cjs",
      ".prettierrc.mjs",
      ".prettierrc.toml",
      "prettier.config.js",
      "prettier.config.cjs",
      "prettier.config.mjs",
      "prettier.config.ts",
    ],
    // Prettier reads this file as strict JSON, so it carries no note that init wrote it.
    content: `{\n  "semi": false\n}\n`,
  },
  {
    // Tools write their reports into reports/, and Prettier would otherwise judge them.
    preset: "format",
    file: ".prettierignore",
    alternates: [],
    content: `# ${GENERATED}\nreports/\n`,
  },
  {
    preset: "typecheck",
    file: "tsconfig.json",
    alternates: [],
    content: `// ${GENERATED}
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true
  },
  "include": ["**/*.ts", "**/*.mts"],
  "exclude": ["node_modules", "dist"]
}
`,
  },
  {
    preset: "lint",
    file: "eslint.config.mjs",
    alternates: [
      "eslint.config.js",
      "eslint.config.cjs",
      "eslint.config.ts",
      "eslint.config.mts",
      "eslint.config.cts",
    ],
    content: `// ${GENERATED}
import tseslint from "typescript-eslint"

export default tseslint.config(
  { ignores: ["dist", "node_modules", "reports", "coverage"] },
  tseslint.configs.recommended,
)
`,
  },
  {
    preset: "test",
    file: "vitest.config.ts",
    alternates: [
      "vitest.config.js",
      "vitest.config.mjs",
      "vitest.config.mts",
      "vitest.config.cjs",
      "vitest.config.cts",
      "vite.config.ts",
      "vite.config.js",
      "vite.config.mjs",
      "vite.config.mts",
    ],
    content: `// ${GENERATED}
import { defineConfig } from "vitest/config"

export default defineConfig({
  // A new project has no tests yet; the run passes until it has some.
  test: { passWithNoTests: true },
})
`,
  },
  {
    preset: "deadCode",
    file: "knip.json",
    alternates: [
      "knip.jsonc",
      ".knip.json",
      ".knip.jsonc",
      "knip.ts",
      "knip.js",
      "knip.config.ts",
      "knip.config.js",
    ],
    content: `// ${GENERATED}
{
  "$schema": "https://unpkg.com/knip@6/schema.json"
}
`,
  },
  {
    preset: "securitySecrets",
    file: ".secretlintrc.json",
    alternates: [
      ".secretlintrc",
      ".secretlintrc.js",
      ".secretlintrc.cjs",
      ".secretlintrc.mjs",
      ".secretlintrc.yaml",
      ".secretlintrc.yml",
    ],
    content: `{
  "rules": [{ "id": "@secretlint/secretlint-rule-preset-recommend" }]
}
`,
  },
]

/** The action pins of examples/ci/contract.yml; a unit test keeps them equal. */
const CHECKOUT = "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1"
const SETUP_NODE = "actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0"
const UPLOAD_SARIF =
  "github/codeql-action/upload-sarif@33d7b85da1a04171e211befe2c739303b9a4c066 # v4.39.3"

/** How each package manager installs from its lockfile in CI. */
const CI_INSTALL = {
  npm: ["npm ci"],
  pnpm: ["corepack enable", "pnpm install --frozen-lockfile"],
  yarn: ["corepack enable", "yarn install --immutable"],
}

/**
 * Builds .github/workflows/contract.yml: one job that runs the contract, writes its markdown report to
 * the step summary and uploads its SARIF to code scanning. It keeps the pins of examples/ci/contract.yml
 * and of this repository's own upload-sarif step, without the mutation shards.
 * @param manager - `npm`, `pnpm` or `yarn`.
 * @param runCommand - The command line that runs the contract.
 * @returns The file content.
 */
export function buildGithubWorkflow(manager, runCommand) {
  const install = CI_INSTALL[manager].map((line) => `      - run: ${line}`).join("\n")
  const cache = manager === "npm" ? "\n          cache: npm" : ""
  return `# ${GENERATED}
# Created by \`repo-contract init --ci github\`. The actions are pinned by commit SHA.
name: Contract

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  contract:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      # Uploads the verdict to code scanning.
      security-events: write
    steps:
      - uses: ${CHECKOUT}
        with:
          # Commits needs the history to lint every commit on the branch.
          fetch-depth: 0
      - uses: ${SETUP_NODE}
        with:
          node-version: 24.x${cache}
${install}
      - run: ${runCommand} -- --format=sarif --output=contract.sarif --summary="$GITHUB_STEP_SUMMARY"
      # A pull request from a fork gets no write token, so only this repository's own runs upload.
      - if: always() && (github.event_name == 'push' || github.event.pull_request.head.repo.full_name == github.repository)
        uses: ${UPLOAD_SARIF}
        with:
          sarif_file: contract.sarif
          category: repo-contract
`
}

/** Where `init --agents` points agents for the run: a local report file, not committed. */
export const AGENTS_REPORT = "contract-run.json"

/**
 * Builds AGENTS.md (the agents.md convention): how an agent runs the contract and reads its verdict. The run
 * writes the JSON to a file, so a package manager's own output lines cannot break parsing.
 * @param runCommand - The command line that runs the contract.
 * @returns The file content.
 */
export function buildAgentsFile(runCommand) {
  return `<!-- ${GENERATED} -->

# Agent instructions

## Repository contract

Before you say a change is done, run the contract and read its verdict:

\`\`\`sh
${runCommand} -- --format=json --output=${AGENTS_REPORT}
\`\`\`

It exits 0 when the verdict passes. \`${AGENTS_REPORT}\` holds \`{ "evidence", "verdict" }\`. For each entry in
\`verdict.checks\` whose \`outcome\` is \`fail\` or \`warn\`, read its \`rationale\`, then run its \`fix.command\` or
read its \`fix.docs\` when it names one. Fix the cause and run the contract again; do not weaken a check or its
config to make it pass. \`${AGENTS_REPORT}\` is a local report: do not commit it.

The checks are in \`repo-contract.config.mts\`. The skill for writing checks and policies ships with the package,
in \`node_modules/repo-contract/skills/repo-contract/SKILL.md\`.
`
}
