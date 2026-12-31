# Self-hosting, tooling, local gates and the ecosystem

How this repository checks itself, which tools it picked and why, how commits and releases flow, and how the four
repositories of the toolkit depend on each other. The reasons are in
[ADR 8](decisions/0008-tooling-self-hosting-and-the-release-flow.md). What each verification category establishes is in
[verification-taxonomy.md](verification-taxonomy.md).

- [Self-hosting](#self-hosting)
- [Test boundaries and coverage](#test-boundaries-and-coverage)
- [Tool choices](#tool-choices)
- [API reference and baselines](#api-reference-and-baselines)
- [Commits, versioning and local gates](#commits-versioning-and-local-gates)
- [Architectural-change traceability](#architectural-change-traceability)
- [The ecosystem](#the-ecosystem)

## Self-hosting

- `repo-contract.config.ts` is the repository's own contract. It has one check per verification category. Its `checks`
  record is the current list of check ids. Checks come from `checks/` (a `run` and a `policy`), from the published
  presets in `src/presets/`, and from internal-package-contract (IPC).
- A clean checkout must satisfy the whole suite through package installation alone, with no separately installed
  system binary. This bar decides several tool choices below.
- `precommit`, `prepush` and `contract` in `package.json` are the commit-time, push-time and full runs.
- A check that is faster as a published preset runs the preset. `createCrapCheck()` and `createCoverageCheck()` run the presets. `createCrapCheck()` uses the
  preset's defaults: threshold 30 and complexity ceiling 20. `createCoverageCheck()` uses the thresholds in
  `scripts/coverage-thresholds.mjs`, and its `run` merges the three categories first.

## Test boundaries and coverage

- Each verification category (unit, integration, property, end-to-end) owns a directory and its own test-runner config.
  Configs share only common settings (`vitest.base.config.ts`). A category can run alone
  (`scripts/run-test-category.mjs`).
- The boundary is checked statically and always (`scripts/check-test-boundaries.mjs`): every test file belongs to
  exactly one category's directory, and every category's config references only its own directory.
- A single shared multi-project runner config is not used. That would make each boundary implicit in one file. This
  repository prefers explicit per-file configuration to consolidated workspace tooling.
- Coverage is a union. A source location is covered in the aggregate if any contributing category's run executed it.
  Percentages are never summed or averaged: 80% and 60% do not make 140% or 70%. The aggregate comes from the per-location
  merge of the coverage maps, the standard library mechanism that coverage-merging tools use
  (`scripts/aggregate-coverage.mjs`).
- A category that runs the built, bundled output through a real process boundary (end-to-end) does not contribute to the
  measure. Bundled output is not mapped line for line back to source. The absence is deliberate and documented.
- Thresholds are enforced in one place, which reads the aggregate. No category config carries a threshold, since no one
  category was meant to meet the whole repository's bar.
- A consumer of the aggregate (the CRAP check) must read the identical canonical artifact that the coverage check
  evaluated a moment earlier, not one computed separately.
- Adding a coverage-producing category needs one addition to the aggregation script's source list.
- A glob include with no static or run-time guard is not a boundary. The check exists to replace filename convention
  and developer discipline.

## Tool choices

Each choice is independent and revisitable. A contributor who changes one re-verifies the property that motivated it.

- **Complexity and risk (CRAP).** `crap4ts`, a young single-maintainer tool, was chosen after a spike. The spike made
  real coverage from this repository's source, compared the output with hand-built fixtures with hand-counted
  complexity, and checked the reported values against the canonical formula on non-trivial cases. The tool's youth is an
  accepted risk, reduced by that verification. A fallback tool, and a specified-in-detail hand-written alternative, are
  documented as an escape hatch.
  - The policy gates on two numbers that the repository owns: the CRAP score (threshold 30) and a raw cyclomatic
    complexity ceiling (20, ESLint's default). CRAP is `complexity² · (1 - coverage)³ + complexity`, which falls to
    plain `complexity` as coverage nears 100%. At the coverage floor, the CRAP score alone stops limiting a
    well-tested, deeply branched function. One function stood at complexity 30, 100% covered and CRAP 30, and passed
    with no pressure to improve.
  - `crap4ts` has no raw-complexity fail flag. The policy reads the per-function `complexity` in the tool's JSON report
    and compares it itself. It uses its own numbers, never the tool's echoed `report.threshold`
    (`src/presets/rules/crap-report.ts`).
- **Secret scanning.** A pure-Node, npm-installable tool (secretlint), not a Go-binary tool. The reason is the
  installation bar above, not detection quality.
- **Published JSON Schema.** `scripts/schema-types.ts` is a dedicated non-generic source file that
  `ts-json-schema-generator` targets. That tool cannot resolve a generic interface as a root type, confirmed with an
  isolated reproduction. The file declares concrete instantiations as direct type aliases of the real interfaces, so the
  schema cannot drift from the types. It adds one layer of indirection to the generated output. That is cosmetic.
  `schemas/*.schema.json` are regenerated by the `schema` check.
- **Accessibility of the docs landing page.** `pa11y` drives a real headless Chromium accessibility tree through
  `puppeteer`. A run against `docs/index.html` found a WCAG2AA contrast failure: inline `<code>` text in dark mode at
  about 4.04:1 against the required 4.5:1. Contrast depends on computed rendered colour, so a static check of markup
  would miss it. A static-only tool is not used. `package.json`'s `overrides` alias `puppeteer` to `puppeteer-core`,
  which downloads no browser and has no install script, so the check uses the system Chrome or Chromium
  (`scripts/chrome-executable.mjs`). pa11y covers the landing page, the benchmarks page and the API landing page. An axe
  pass (`scripts/check-axe.mjs`) also runs every axe-core rule tagged for WCAG 2.0, 2.1 and 2.2 at A and AA over the
  pages this repository writes, because pa11y's own axe runner asks for no WCAG 2.2 tag and so never runs
  `target-size`.
- **Node floor.** See [execution.md](execution.md#runtimes).
- **Output capture** resolves on `"close"`. See [execution.md](execution.md#output-capture).
- **No YAML output format.** `OutputFormat` is `"json" | "text"`.

## API reference and baselines

- The API reference is TypeDoc. IPC owns the engine, so every repository in the toolkit shares one implementation.
  `typedoc.json` and `typedoc.markdown.json` extend IPC's bundled configs. `docs:api` builds HTML and `docs:api:report`
  builds Markdown with `typedoc-plugin-markdown`. The `api-docs-report` check runs this package's `createNpmScriptCheck()` preset
  through `node bin/repo-contract.mjs npm-script`, so changing how an npm script runs needs no IPC release.
- `docs/api-report/*.md` is committed and regenerated by the `api-docs-report` check, which fails on a diff.
  `typedoc-plugin-markdown`'s `outputFileStrategy: "modules"` names files by module.
- `docs/api/` is generated on every push to `main` as part of the GitHub Pages deploy (the artifact-based
  `actions/deploy-pages` flow through a shared reusable workflow in IPC). It is not committed (`/docs/api/` is in
  `.gitignore`).
- The `api-contract` check lives in IPC and uses API Extractor. It keeps one baseline per entry point under
  `.repo-contract/api-contract/<target>/baseline.*`. IPC's `scripts/api-contract/targets.ts` derives the targets from
  `typedoc.json`'s `entryPoints`. It reads `.changeset/*.md` directly and fails a PR whose declared bump is lower than the
  API change requires. It compares typed signatures with the compiler, not heuristics. A baseline changes only with
  `npm run contract:baseline` (`internal-package-contract update-baseline`). An unclassifiable delta warns, because a
  person must confirm the bump. It cannot see a behavioural break with an unchanged type signature. Human review
  covers that.
- Two engines answering "what is public" would be a duplicated source of truth. This is a cost every repository in the
  toolkit pays in the same way, in return for one maintained implementation.

## Commits, versioning and local gates

- Conventional Commits are the commit-message convention. `@commitlint/config-conventional` is set in
  `commitlint.config.mjs`. The `.githooks/commit-msg` hook rejects a message that does not conform. The `commitlint`
  check re-lints `origin/main..HEAD` in `npm run contract` and CI. The `pr-title` CI job lints the pull request title
  with `amannn/action-semantic-pull-request`. Squash, merge-commit and rebase merges all work
  ([RELEASING.md](../RELEASING.md)).
- Releases use [Changesets](https://github.com/changesets/changesets) (read 2026-12-23) through a shared workflow in
  IPC, which `.github/workflows/release.yml` calls with `uses:`. The workflow writes a changeset for each `feat`, `fix`,
  `perf` or `revert` commit that has none. A hand-written changeset wins. While the package is `0.x`, a breaking commit
  gives a minor and the rest a patch. A maintainer merges the release pull request. Publishing is over OIDC with
  provenance, in two jobs, and `build` has no publishing credentials. [RELEASING.md](../RELEASING.md) has the steps.
- The published `package.json` has no `prepare` or other install-lifecycle script. A consumer's `npm install` runs none
  of this repository's code, and supply-chain scanners have no install script to flag. The `publish` job builds
  `dist/` with an explicit `npm run build` step.
- Local gates are three POSIX `sh` git hooks in `.githooks/`. They need no new dependency.
  - `commit-msg` runs commitlint on the message being written.
  - `pre-commit` runs `npm run precommit` and blocks the commit if it fails. The authoritative check list is in
    `package.json`. It is a fast offline subset of the contract's static checks. It is a strict subset, never a
    reimplementation, so the smaller list can only fail sooner. It cannot be more permissive at the gate that
    matters. The test suites are left out: `test-unit` alone takes about 45 seconds with coverage instrumentation.
    After the run, fixes made to files that were already staged are re-staged. Unstaged files are left alone. With
    partial staging (`git add -p`), the hook re-stages the whole fixed file, including hunks that were unstaged.
  - `pre-push` runs the full `npm run contract` (the `prepush` script). That includes every command a required CI
    job runs, so a push that passes it cannot fail one of those jobs for a reason the gate could see
    (`test/unit/ci/ci-gate-parity.test.ts`). In GitHub Actions, the `contract` job leaves out the checks that a job of
    their own runs, and prints each one with its job (`scripts/ci-job-checks.mjs`).
- `npm run setup` builds `dist/` and runs `scripts/install-hooks.mjs`. That sets `core.hooksPath` to `.githooks` and
  `commit.template` to an absolute path to `.gitmessage`. Git resolves `commit.template` against the working directory
  of `git commit`, so the path is absolute. `install-hooks.mjs` does nothing when `CI` is set, outside a git checkout, or
  when a contributor has set `core.hooksPath`. `git config --unset commit.template` removes the template. It is the
  only optional part.
- The hooks are local and advisory. Git can skip them. CI is the authoritative gate. The PR template states that a
  passing `npm run contract` is necessary but not sufficient.
- The whole contract on every commit is too slow (about 5 to 6 minutes, mutation testing about 2.5 of them) and needs
  network for some checks (`security-deps` runs `npm audit`, `docs` crawls links). A gate that slow trains people to
  skip it. A full contract on push only would let a broken commit into branch history, where the fix is an interactive
  rebase.
- `husky` is not used. It would add a devDependency and a separate install step, against the installation bar.
  `core.hooksPath` is the mechanism `husky` uses.
- Required GitHub settings, which the repository cannot enforce from inside: branch protection requires the `contract`
  and `pr-title` checks.

## Architectural-change traceability

- The `adr-governance` check (`scripts/adr-governance/check.ts`, policy in `src/presets/rules/adr-governance-evidence.ts`)
  fails a branch that changes a governed path unless the branch also touches `specs/decisions/**` or cites an
  existing ADR (`ADR NNNN`) in a commit message. The governed paths are `src/execution/`, `src/policy/`,
  `src/affected/` and `src/metrics/`. A number that names no file never satisfies the check. A file moved out of a
  governed path counts as a change to it.
- ADR structure is a static section of the `architecture` check (`scripts/check-adr-structure.mjs`): the filename shape
  `NNNN-kebab-title.md`, no duplicate number, and the five required level-two headings in the order Status, Context,
  Decision, Consequences, Alternatives considered. It reads the current tree only. A gap in numbering is accepted.
  Prose staleness is a human review concern.
- Add an ADR for a change that does any of these:
  - adds a constraint a consumer can rely on;
  - rules out an alternative that a later contributor might bring back;
  - changes what the package is responsible for.
- A plain fix or refactor needs no ADR. `npm run adr:new` scaffolds one.

## The ecosystem

Four repositories make up one toolkit.

| Package                           | npm name                | Role                                                                                                      |
| --------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------- |
| `repo-contract`                   | `repo-contract`         | The mechanism: runs checks, assembles evidence, evaluates policy into a verdict.                          |
| `internal-package-contract` (IPC) | none (a git dependency) | The standard: what every publishable package must keep satisfying, expressed once, plus shared workflows. |
| `env-cap`                         | `@maverickcer/env-cap`  | A package governed by the standard: configuration treated as a capability with an owner.                  |
| `data-cap`                        | `data-cap`              | A package governed by the standard: data treated as a capability with an owner.                           |

- IPC depends on `repo-contract` (every check is a repo-contract check, and its exception system is built from
  `repo-contract/helpers`). repo-contract depends on IPC as a development dependency (its self-contract, its shared
  workflows, the API-contract engine and the benchmark kit). The cycle is deliberate and bounded by two rules:
  1. IPC resolves the published `repo-contract` through a tilde range (`~0.x.y`) while repo-contract is `0.x`. It takes
     patch releases on its own and each minor on purpose.
  2. repo-contract resolves IPC from a git release tag and runs its self-contract against its own freshly built
     `dist/`, not against a published copy of itself.
     Neither side needs the other's unreleased code, so the cycle cannot deadlock.
- The order for a breaking repo-contract change: publish repo-contract; bump IPC's range and release IPC (a new tag);
  re-pin repo-contract's IPC devDependency to that tag. `dependency-pin-sync` does the last step and moves any workflow
  pinned to an IPC commit SHA with it.
- A pin bump must not start another release:
  1. A pin bump changes no published runtime behaviour. It is a `chore` with no changeset and no release. A consumer
     releases only for its own feature or fix.
  2. IPC does not release because a consumer re-pinned. Its dependencies on repo-contract and on any consumer are ranges.
  3. Releases go in waves, one per package: repo-contract, then IPC, then env-cap and data-cap, then one re-pin pull
     request per consumer to the final IPC tag. IPC is not released again until those merge, unless a fix cannot wait.
  4. A person merges the release pull request. The pin-sync automation does not.
- The edges that make the loop are `IPC -> repo-contract` (a range) and `repo-contract -> IPC` (a pin, dev only).
  env-cap and data-cap only follow IPC, so a re-pin there ends the wave.
- IPC's tilde range makes a repo-contract minor an explicit step. A caret range could accept an Experimental surface
  that broke in a minor.
- The self-contract imports IPC's `api-contract`, `surface-contract` and other checks.
- Names stay as published: `@maverickcer/env-cap`, `data-cap` and `repo-contract`. A rename after adoption is a new
  package plus a deprecation of the old one. That costs every user something, and the inconsistency costs a sentence of
  documentation. A new package in the toolkit chooses a scope on its merits. Documentation says exactly what exists, and
  IPC is not published.
- [The glossary](glossary.md) fixes each shared word, and each repository links it from its architecture document.
