# Public surface, stability, the command line, presets and tiers

What the package publishes and what each surface promises. The reasons are in
[ADR 7](decisions/0007-the-public-surface-is-narrow-and-tiered-by-stability.md). The barrels and the module layout are
in [architecture.md](architecture.md#module-layout). [VERSIONING.md](../VERSIONING.md) is the authoritative list of what
each stability tier covers.

- [Stability tiers](#stability-tiers)
- [Presets](#presets)
- [The `createAiReviewCheck()` preset](#the-createaireviewcheck-preset)
- [Tiers](#tiers)
- [The command line](#the-command-line)
- [Command-line conventions](#command-line-conventions)
- [`init`](#init)
- [Support window for security fixes](#support-window-for-security-fixes)

## Stability tiers

- **Stable:** the root entry point (`defineRepoContract`, `runRepoContract`, the evidence and verdict types, the error
  classes, the tokenization contract) and `repo-contract/helpers`. From 1.0, a breaking change to a Stable surface
  is a major release.
- **Experimental:** `repo-contract/presets`, `repo-contract/tiers`, `repo-contract/config` and
  `repo-contract/config/*`, `repo-contract/affected`, `repo-contract/metrics`, and `init`'s detection table and generated
  output. They may change shape, breaking changes included, in a minor or patch release.
- **Private:** never covered by semver.
  - Everything under `src/execution/`, `src/parsing/`, `src/policy/` and the lower-level pieces of `src/config/`:
    `tokenizeRunString`, `validateRepoContractConfig`, `spawnCheck`, `killTree`, `composeSignals`,
    `runWithConcurrency`, `runWithConcurrencyGraph`, `buildEvidence` and `runPolicies`.
  - The exact process-tree cleanup technique. The behaviour (a check's whole process tree is ended on a timeout,
    abort or signal) is Stable.
  - The tool selection and thresholds in this repository's own `repo-contract.config.ts`.
  - Any behaviour that no README, TSDoc comment or ADR documents.
- A preset's execution semantics and policy interpretation are part of its public contract even when its TypeScript
  signature is unchanged.
- `repo-contract/helpers` is Stable because it had a real feedback cycle. The exceptions system grew v2 records,
  environment-degradation records and a legacy-tolerant reader on top of it with additive changes only.
  internal-package-contract builds its whole exceptions system on it.
- `repo-contract/presets` stays Experimental because default paths, severities and policy interpretation are
  being tuned by the packages that use it. After 1.0, a caret range accepts any 1.x, including a patch that breaks an
  Experimental surface. A consumer that cannot accept a changed preset pins a tilde range. internal-package-contract
  depends on `repo-contract` through a tilde range for that reason.
- The `api-contract` check leaves `@beta` exports out of the bump it requires. Presets, the tier functions and the
  `config/*` helpers are `@beta`.
- The preset surface has no backward-compatibility gate of its own. The Experimental label is the mitigation, not a
  permanent answer. The compatibility gate covers the root entry point.
- A hook name on `RunRepoContractOptions` (`onEvidence`, `onVerdict`) is public surface, and Experimental until 1.0
  like the rest of the options.
- `package.json` `exports` lists the barrels: `.`, `./presets`, `./helpers`, `./affected`, `./metrics`, `./tiers`,
  `./config`, `./config/{tsup,typedoc,knip,vitest,stryker}`, `./schema` and the error catalogue. A symbol is public only
  if a barrel exports it.

## Presets

- A preset is a ready-made check definition for a common tool, published in `src/presets/**` under the `./presets`
  subpath. It is not in the root export and not in a separate scoped package. The root barrel and the presets barrel
  never re-export from each other.
- A preset encodes how to run and interpret a tool. It does not encode a repository's definition of quality.
- Every field of a preset stays spreadable and overridable.
- Any option that changes execution must appear in the actual command line. Evidence must describe what a run did, not
  only what configured it. The one exception is a credential in `createAiReviewCheck()`, below.
- There is one purpose-built module per preset. A single generic `run` and `policy` factory parameterised by tool name
  is not used. Every tool's output contract and failure modes differ enough that such a factory would be too weak or
  would collect special cases.
- A preset is published only when it works in a consumer's repository. A check that runs this repository's own internal
  wrapper scripts, or that carries repository-specific assumptions, is generalised first.
- This repository's own self-hosting config uses the published presets wherever one covers all of what an internal
  check did. That tests the abstraction.
- Every preset's spawned command (the first `run` token) is held to a reviewed record
  ([exceptions.md](exceptions.md#preset-command-review)).
- `src/presets/ai-review.ts` is mutation-tested, unlike the rest of `src/presets/**`, because its parser and policy are
  logic rather than a command and a shared helper.

## The `createAiReviewCheck()` preset

- `createAiReviewCheck(options)` ships in `repo-contract/presets`. `agent` is required: the consumer names the command, and the
  prompt goes at `{prompt}` or last.
- The reply shape is fixed, and the default prompt states it with an example:
  `{ findings: [{ rule, file, line, severity, score, reason }], summary: { score } }`.
- Parsing has three steps: the whole output as JSON, then the text from its first `{` to its last `}`, then the
  `fallback` review. JSON of another shape goes to the fallback too, with the problems in the reason.
- The default fallback is one `warn` finding, "the reviewer's output could not be parsed". A developer can replace it,
  for example with an `error` finding to block on an unreadable reply.
- The policy fails on an `error` finding at or above `errorThreshold`. It warns on any other `warn` or `error` finding.
  It passes on `info` only.
- Credentials travel in the check's `env`, never in `run`. Every reason redacts their values. The evidence records the
  full prompt in `args` and the agent's own stdout and stderr, so a credential the agent prints reaches the evidence.
  The redaction covers reasons only.
- A model's judgment is not proved by the unit tests. They pin every parse branch, every threshold boundary and the
  redaction. The GUIDE says so.
- To remove the preset: delete it, its `consumer-supplied/ai-review` record and the spread rule in
  `scripts/preset-commands/scan.ts`.

## Tiers

`repo-contract/tiers` exports four tiers. Each holds every check of the tier before it. The catalogue is
`src/tiers/catalog.ts`.

- **basic:** every codebase that has source code. Format, Lint, Typecheck, Tests, SecuritySecrets, SecurityDeps.
- **app:** basic plus what built, shipped and maintained code needs. Build, DeadCode, Duplication (2%), Licenses,
  DocsLinks, Coverage (80 on lines and statements).
- **library:** app plus what keeps a package working for the people who install it, and nothing else. Packaging,
  TypeResolution, BundledDependencies, QuickStart.
- **strict:** library plus general rigour that costs time. Crap (threshold 30, complexity 20), DistNoUrls, DocsMarkdown,
  Commits, Mutation (score 80). Coverage rises to 80 on all four metrics and Duplication falls to 0.75%.
- A tier holds rules that apply to every codebase of its kind. A rule only one owner wants belongs in that owner's own
  standard, which can harden a tier. There is no `fleet` tier. internal-package-contract builds on `createStrictTier()` and
  hardens it with Mutation `minScore: 100` (or a recorded exception) and its own checks.
- `strict` asks for a mutation score of 80 with no Timeout left after re-runs. 80 matches its coverage floor. A
  Timeout fails at any score, because it may hide an infinite loop.
- On a `private: true` package, the four library-only checks pass as not applicable. Their tools run. Only the
  verdict changes, and the rationale says why. The rule reads `package.json` in the working directory. A check given its
  own `cwd` in a workspace is judged by the root manifest.
- One overrides object, keyed by check id, changes a tier. An options object merges over the tier's options for that
  check. Coverage thresholds merge per metric. `false` keeps the check in the run as a pass that names the override.
  The skip stays visible, and a `dependsOn` that names the check resolves.
- A tier carries its name, overrides and settings as metadata. `explainTier` reads them back and lists every setting
  looser than the tier. Higher is stricter for coverage and the mutation score. Lower is stricter for the duplication
  budget, the CRAP score and complexity. `explainTier` reads settings from metadata only. A check the user replaced by
  hand keeps the metadata's settings. A config without metadata gets its checks compared but not its settings.
- Eight general checks keep a tier on paper: DocsFragments, GithubActions and GitHygiene at `app`; PackedConsumer and
  EngineMatrix at `library`; Suppressions, SecurityDevDeps and CleanCheckout at `strict`. `getPlannedChecks` lists them, so
  no tier looks more complete than it is. A planned check joining a tier fails some repositories that passed before. It
  can land in a minor while the package is `0.x`, and its changeset must say so.
- Placement rules, with the moves they explain: Coverage is in `app` because it is not a compatibility rule. Commits
  and DocsMarkdown are in `strict`, and DistNoUrls too, because a convention, a style and a shipped URL each break no
  consumer.
- `test/unit/tiers/preset-settings.test.ts` pins `PRESET_SETTINGS` to the presets' real defaults.
- To move a check between tiers, change `src/tiers/catalog.ts` and ADR 7 together.

## The command line

- `bin/repo-contract.mjs` is the one executable. It runs no check and evaluates no policy. Checks run through
  `npm run contract`. Any command not listed prints the usage and exits non-zero.
- A hand-written contract and an `init`-generated one are equally first-class. `init` must not become a prerequisite
  for running a contract.
- The commands (`repo-contract --help` lists them):
  - `init`: scaffold a config and a runner (below).
  - `affected`: report which tests and mutation targets the changes can affect. Read-only.
  - `merge-mutation`: combine the mutation reports of a sharded run.
  - `metrics`: summarise `.repo-contract/metrics/runs.jsonl`. Read-only.
  - `doctor [--fix]`: find settings that make affected runs slower or wrong.
  - `cache stats|clear|prune|why`: look at and tidy `.repo-contract/cache`.
  - `quick-start`: pack the package, install the tarball into an empty project and run each command of the README
    block between `<!-- quick-start:begin -->` and `<!-- quick-start:end -->`.
  - `explain`: load the config through the project's tsx and print `explainTier` and `renderExplain`. It starts no check.
  - `except <id>` and `exceptions`: fill one exception record, and print the inventory.
  - `mutation plan|run`: plan shards, and run Stryker for the `createMutationCheck()` preset.
  - `npm-script <script>`: run one npm script for the `createNpmScriptCheck()` preset.
  - `security-network` and `suppression-governance`: report network capability and list suppression comments for the
    matching checks.
  - `createChangesetCheck()`, `createCodeownersCheck()`, `createEditorconfigCheck()`, `adr-governance` and `github-actions`: the scans their presets run,
    each taking the options the preset passes. They live in `bin/scans/`, and `bin/repo-contract.mjs` hands them
    `execFileSync`, `spawnSync` and the environment, so the library bundles hold no code that reaches either.
- Each command's parsing and output live in `bin/<command>-cli.mjs` (the preset scans in `bin/scans/<name>.mjs`). Its
  capabilities are injected, so the unit tests start no process.
- `explain` runs the config's top-level code, as the generated runner does.
- `mutation run` deletes Stryker's incremental file, the previous report and the temp directory, and writes the report.
  With `--cache read-write` it writes `.repo-contract/cache`. Unless `--no-patch-vitest-runner` is passed, it patches
  `@stryker-mutator/vitest-runner` in `node_modules` for Vitest 5.
- A command that restates what a check covers is not added. Every check returns an actionable `rationale`, and GUIDE.md's
  preset table and each preset's doc comments say what a check covers. A parallel command would be a second source of
  truth. `doctor` covers affected-scope settings and `explain` covers tier settings, which no rationale reports.
- These are not part of the surface:
  - a composite CI-provider action;
  - a separate published package for scaffolding, or a `repo-contract-init` binary;
  - stack or monorepo detection beyond devDependency presence;
  - SARIF or other output adapters;
  - a table derived from new metadata on every preset module.

## Command-line conventions

When this package's habits and command-line convention differ, the convention wins.

- Data goes to stdout and diagnostics to stderr. A script can pipe `--tests`, `--sources` or `--mutate` (one path per
  line) or parse `--json` (versioned with `schemaVersion`).
- Exit `0` on success. An answer of "run everything" is a success reported on stderr. Exit `1` when the command could
  not run (git missing, no TypeScript). Exit `2` on a usage error. This holds for `init` and for an unknown command.
- `--help`/`-h` and `--version`/`-V` work at the top level and on every command, write to stdout and exit `0`.
- Options accept `--name value` and `--name=value`. `-C <dir>` runs as if started there. An unknown option or a stray
  argument is a usage error that names it and points to `--help`.
- No prompts, no colour and no network. The behaviour is the same in a terminal, a hook and CI.
- Departures from "exit 1 only when it could not run":
  - `except` exits `1` while its record is incomplete, so a script can tell a filled record from a stub.
  - `npm-script` exits `1` when the script fails or changes a watched path.
  - `mutation run` exits with Stryker's own code.
  - `quick-start` exits `1` when a command fails, because a failed quick start is the answer a script acts on.
- Files are written only by `init`, `doctor --fix`, `except`, `mutation run`, `cache` housekeeping and `merge-mutation`.
  `affected` writes none.

## `init`

- `init` writes `repo-contract.config.mts`, `scripts/contract.mjs` and a `scripts.contract` entry in `package.json`.
  Its options include `--preset <tier>`, `--install`, `--ci <provider>`, `--agents` and `--dry-run`.
- The config is `.mts`, not `.ts`. `.mts` is always ESM to Node whatever `"type"` the consumer's `package.json` has, and
  `npm init` does not set it. A `.ts` config under a `package.json` with no `"type"` compiles to CommonJS, while the
  generated `.mjs` runner imports it with a native ESM `import`. Node's interop then binds the whole `module.exports`,
  so `config.checks` is `undefined` and `runRepoContract` rejects the config before anything spawns. `init` does not
  edit `package.json`'s project-wide `"type"`, because that could affect unrelated `.js` files.
- The preset-to-devDependency table is fixed and hand-maintained. `init` checks `devDependencies` only, the same place
  each preset's documentation names. It does nothing fuzzier than "is this devDependency present".
- `init --preset <tier>` writes a config that spreads `basic`, `app`, `library` or `strict`, plus the runner and
  `scripts.contract`. It names each tool the tier runs that `package.json` does not declare.
- `init` writes no CI workflow. Pinned action SHAs go stale without a sync tool, and repo-contract has none.
- Without `--preset`, `init` leaves `createCoverageCheck()`, `createCrapCheck()` and `createMutationCheck()` to the tiers. Coverage reads reports only when
  Tests runs with coverage flags, and Crap reads Coverage's. A flat config would need a second hand-written copy of
  the tiers' wiring.
- `init` does not add a demonstration of one check informing another's verdict. An example relationship that is not
  grounded in the consumer's detected state would be `init` inventing a standard. The generated config carries a short
  comment that points at GUIDE.md's real example.

## Support window for security fixes

- Before 1.0, security fixes target the latest published `0.x` release.
- From the first 1.0 release, security fixes are backported to the latest minor of the previous major version for at
  least six months after a new major ships. The window may be extended. Once a minimum end date is stated for a major
  version, it is not shortened. The release notes of a new major must state the end date.
- The commitment is forward-looking. It is not a track record. `@maverickcer/env-cap` (its [ADR 0015](https://github.com/MaverickCER/env-cap/blob/main/specs/decisions/0015-security-backport-window.md)) and `data-cap` (its ADR 0061) state the same window. [SECURITY.md](../SECURITY.md#supported-versions) holds the text.
