# ADR 1: repo-contract turns the output of the tools a repository already runs into one explained verdict, and replaces none of them

## Status

Accepted

## Context

### 1. The market

A repository's rules live across CI files, `package.json` scripts, tool configuration and review habits. Several kinds
of tool already run those commands. The table says what each does well, in its own words, and where the gap is. Each
row links to a page that quotes the tool from its own repository, with the commit and the date it was read.

| Tool                                                             | In its own words (commit, read 2026-12-23)                                                                                                                                                                                  | The gap that repo-contract fills                                                                                                                                            |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [husky and lint-staged](../../docs/compare/husky-lint-staged.md) | husky: "Automatically **lint your commit messages**, **code**, and **run tests** upon committing or pushing." lint-staged: "Run tasks like formatters and linters against staged git files..." (3f0023dc10d7, ef74d6e77fb0) | Each command passes or fails by its exit code. A waiver is a skipped command.                                                                                               |
| [lefthook](../../docs/compare/lefthook.md)                       | "A Git hooks manager for Node.js, Ruby, Python and many other types of projects." (a45e9fa8e8e6)                                                                                                                            | It decides when commands run and judges each by its exit code.                                                                                                              |
| [pre-commit](../../docs/compare/pre-commit.md)                   | "It is a multi-language package manager for pre-commit hooks." (24ab96ad9938)                                                                                                                                               | It installs each hook's tool in any language. repo-contract installs no tools and adds policies, evidence with published schemas, and exceptions with expiry dates.         |
| [Trunk](../../docs/compare/trunk.md)                             | The trunk-io/plugins repository holds "Trunk's integrations for linters, formatters, security tools, githooks, and default configs". (f30666716325)                                                                         | It manages and runs many linters. repo-contract keeps a rule such as "warn until a date, then fail" in typed code next to the check.                                        |
| [MegaLinter](../../docs/compare/megalinter.md)                   | "MegaLinter is an **open-source** tool for **CI/CD workflows** that analyzes the **consistency of your code**, **IaC**, **configuration**, and **scripts** in your repository". (59e3ab393e7f)                              | It brings its own linters, by default in a Docker image. repo-contract adds policies with reasons, a check that reads another check's evidence, and exceptions that expire. |
| [Danger JS](../../docs/compare/danger.md)                        | "Danger runs after your CI, automating your team's conventions surrounding code review." (d68632c88246)                                                                                                                     | It judges the pull request itself, not what the tools found.                                                                                                                |

Two more groups appear in the [README's alternatives table](../../README.md#alternatives) without a comparison page.
Their own docs, read 2026-12-23: Nx says to "Run only the tasks a pull request affects with nx affected"; Turborepo
says to "Share a single Turborepo cache across your team and CI to avoid duplicated work"; Vitest's `--changed` will
"Run tests that are affected by the changed files"; Jest's `--findRelatedTests` will "Find and run the tests that cover
a space separated list of source files". Qlty is named there beside pre-commit, Trunk and MegaLinter, with no source
read yet.

What the tools above do well: they run commands at the right moment, install tools, cover many languages, and report
quickly. What they leave open is the same in each. The result of a check is an exit code. A pass carries no reason. One check cannot read another's result. Nothing records why a rule was waived.

Consume, Enhance, Replicate:

- **Consume (used as it is).** Every tool a check wraps: `tsc`, ESLint, Vitest, Stryker, knip, secretlint, `crap4ts`,
  `publint` and the rest. `cross-spawn` is the recommended Windows spawner. Standard Schema libraries (Zod, Valibot,
  ArkType) validate output. Changesets and a shared release workflow in internal-package-contract make releases. TypeDoc
  builds the API reference. CodeRabbit's GitHub App reviews pull requests.
- **Enhance (used and improved).** The output of those tools becomes typed evidence, and a policy turns it into
  `pass`, `warn` or `fail` with a reason. A policy can read another check's evidence. A waiver is a reviewable record
  that can expire. A run can be narrowed to the tests a change can reach, and mutation testing can be sharded.
- **Replicate (rebuilt, and why).**
  - A glob matcher for exception categories, because the dependency that did it carried a supply-chain alert.
  - Process-tree cleanup, because it is small, and its never-throw rule needs direct tests against a real process tree.
  - Symbol-level affected-test analysis, because a runner's own `--related` is file-level, tied to one runner and
    unavailable to Stryker or to a repository that does not use Vitest.
  - The `StandardSchemaV1` interface, as one type-only file, to keep the dependency count at zero.

### 2. Working with the others

repo-contract runs beside every tool in the table and does not ask a repository to give one up.

- **husky and lint-staged:** keep lint-staged in the pre-commit hook for fast fixes on staged files. Run
  `npm run contract` in the pre-push hook and in CI. Choose husky and lint-staged alone when all you need is a formatter
  and a linter on staged files, set up in a minute.
- **lefthook:** keep it as the hook runner, with a `pre-push` command that runs `npm run contract`. Choose lefthook alone
  when you want a fast, language-neutral hook runner and exit codes are judgment enough.
- **pre-commit:** add the contract as a local hook that runs `npm run contract` on `pre-push`. pre-commit keeps
  installing the other tools. Choose pre-commit when you want tools installed for you across languages, without a Node
  toolchain.
- **Trunk:** wrap `trunk check` as one check. Its exit code becomes evidence, and a policy can add to it. Choose Trunk
  when you want linters installed, versioned and run for you.
- **MegaLinter:** run it as one check and keep its reports. Both write SARIF for code scanning. Choose MegaLinter when
  you want one image that lints many languages with no per-tool setup.
- **Danger JS:** keep the Dangerfile for rules about the pull request. Have it post the contract's Markdown summary.
  Choose Danger when your rules are about the pull request, not about what the tools found.
- **Nx, Turborepo, `vitest --changed`, `jest --findRelatedTests`:** use them for remote caching, task graphs and
  runner-level change selection. `repo-contract affected` answers a different question: why each test was picked, and
  which mutation targets the same change reaches.
- **internal-package-contract (IPC):** the shared standard built on repo-contract. See [ADR 8](0008-tooling-self-hosting-and-the-release-flow.md).

Choose repo-contract when a check's verdict must come from what its tool reported, typed and kept as evidence, rather
than from its exit code alone. Each comparison page has the migration steps. The pages describe each tool from its own
README at the commit named, and a newer release may do more.

## Decision

### 3. Why it must exist, and what it must do

The package exists for these statements. If they stop being true, the package should not exist. Each names what holds
it.

1. **A check's verdict is a typed value with a reason.** Every policy returns `{ outcome, rationale }`, and an invalid
   or vague result is rejected. Held by `test/unit/policy/run-policies.test.ts` and the published schemas.
2. **A policy can read another check's evidence.** Every check has finished and its evidence is assembled before any
   policy runs. Held by `test/integration/run-repo-contract.test.ts` and `test/integration/policy-input.test.ts`.
3. **Evidence and verdict are separate, versioned documents.** A consumer can keep the raw evidence without any
   policy's reading of it. Held by the schema-conformance tests under `test/unit/schema/`.
4. **A waiver is a record that a reviewer can find.** Every deliberate loosening is one record in
   `.repo-contract/exceptions/`. Held by the `suppression-governance`, `security-network`, `preset-commands` and
   `dead-code` checks in this repository's own contract.
5. **The library holds no ambient capability.** It spawns no process, reads no environment and opens no socket. Held by
   the `AmbientCapabilities` and `security-network` checks.
6. **A smaller or faster run does not change what a green run means.** A full run is cold, a skip is evidence, and
   a narrowed result widens whenever it is unsure. Held by `test/unit/affected/` and the speed rules in
   [caching.md](../caching.md).
7. **The package validates itself with its own public API.** Held by `repo-contract.config.ts`.

### 7. The boundary

The core is the service that runs a repository's own commands, assembles evidence, and evaluates the repository's own
policies into a verdict. It is `defineRepoContract`, `runRepoContract`, the evidence and verdict types, the error
classes and `repo-contract/helpers`.

Outside the core, and offered as opt-in modules:

- presets, tiers and tool-config helpers, which wrap named tools;
- `affected`, `metrics` and the result cache, which make runs smaller and measure them;
- the command line, which scaffolds a config and reports. It does not run checks.

Outside the package:

- installing the tools a check runs;
- hosting results, a dashboard, and authorizing anything;
- deciding what good code is. A repository's own policies decide that;
- an organization's shared requirements. A consumer may keep them in its own package of contracts and compose them with
  repository contracts. repo-contract supplies the mechanism and does not say what belongs in it;
- a CI provider, a test runner and scanners;
- network access and process spawning. The consumer supplies both.

Helpers and default functions exist for prototyping and convenience. Read their code before you run them in
production, so you know what you are shipping. That covers presets, tiers, the file cache store and the log hooks.

**ADR 1 steers the work.** Before a feature is designed, say which numbered statement above it serves. A feature
inside the boundary belongs in the core or in an opt-in module. A feature outside it goes to a helper, to another
package, or to an integration with a tool from the table, and is not built into the core. When a real need falls
outside the boundary, change this ADR first, on purpose, so the package does not take on a responsibility by accident.

## Consequences

### 4. The long-term goal

Engineering quality becomes an accumulating property of a repository ecosystem.

- A repository's contract runs on a laptop and in CI with the same typed code and the same reasons.
- Independent review is a permanent input. A finding that exposes a repeatable error class becomes a stronger check:
  local first, then a mature external tool where one exists, then a shared contract that protects every related
  repository. A lesson learned in one system becomes a requirement for the systems that share its foundation, and a
  repository made from older boilerplate still receives it.
- An organization publishes its contract as an npm package, its standard. Each repository that extends it runs the same
  checks and policies, and adds its own.
- A run records its own maturity, and an evidence manifest lets anyone who holds it check that "this release passed
  the full contract".
- Automation reads the same verdicts as JSON, with the reason, so a bot or an agent knows what to fix.
- Run times fall without any change to what a pass means.

The rules for that loop are in [exceptions.md](../exceptions.md#review-driven-contract-growth).

### 5. Today's limits

- The package is before 1.0. A `0.x` minor may break the Stable tier. `presets`, `tiers`, `config`, `affected`, `metrics`
  and `init` are Experimental and may change shape in any release. [VERSIONING.md](../../VERSIONING.md) has the list.
- It is a layer you maintain: a config and a runner. Checks run as local processes, so every tool must be installed in
  every environment.
- It is not a replacement for a CI provider, a test runner or a scanner. It does not install tools, host results or
  authorize anything, and it is not a dashboard.
- A passing contract means the known, mechanical requirements hold. It does not show that no defect exists. A reason does
  not make a fix converge: the loop that retries, stops and checks a change belongs to the automation.
- A waiver record shows that a reason was written. Nothing checks that it is true.
- The affected-test analysis is blind to reflection, to a test that runs a built artifact and to a file a test reads
  that the repository has not declared as a `link`. A full release run covers those.
- Windows needs a spawner that the consumer supplies. Full process-tree cleanup there needs `killProcessTree`.
- The preset surface has no backward-compatibility gate of its own. The Experimental label stands in for one.
- Eight general checks are named in the tiers and not built yet. `getPlannedChecks` lists them.
- AI review depends on a model that can answer differently on every run. The tests pin the parser and the policy. They do
  not prove a model's judgment.
- A change to behaviour with an unchanged type signature is not caught by the API gate. Human review covers it.
- The security fix window after 1.0 is a forward commitment, not a record of past practice.

### 6. Risk

The package accepts no legal risk. It is a tool, provided and maintained as well as we can, and improved as real use
teaches us more. Before v1.0.0, nothing in it has been reviewed by a legal professional or used in a regulated setting.
The defaults are our best reading of the rules that [ADR 2](0002-constraints-and-the-defaults-that-follow.md) lists, not
a promise that they are met. Nearly every setting can be changed, so the developer controls the outcome. The developer
and the app that uses the package are responsible for what it is used for.

The licence's warranty and liability terms apply ([LICENSE](https://github.com/MaverickCER/repo-contract/blob/HEAD/LICENSE), MIT):

> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
> WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
> COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
> OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Alternatives considered

- **Not building it.** Use the tools in the table directly. husky and lint-staged, lefthook, pre-commit, Trunk and
  MegaLinter cover running commands at the right time with little setup. Choose them when exit codes are judgment
  enough, or when `npm test` plus a linter is the whole story. Their pages show how to keep them beside repo-contract
  later.
- **A hosted service.** A service that runs checks and keeps results would need credentials, a trust model and a
  server. It is outside the boundary. To keep results, write the evidence JSON to storage you control with the reporting
  hooks (`onEvidence`, `onVerdict`) or `serializeRun`. A CI provider's directory cache can hold the result cache.
- **A command-line tool that runs the checks.** The package ships a command line, and it runs no check. A binary that
  runs checks would need its own way to load a TypeScript config and to supply `spawn` and `env`. To run a contract,
  call `runRepoContract` from your own script, as `init` scaffolds in `scripts/contract.mjs`.
- **Put an organization's shared requirements inside repo-contract.** Different consumers need different requirements,
  and the owners of those requirements should hold them. To share requirements, publish your own package of contracts
  and spread them into each repository's config next to its local checks.
- **Reimplement mature analysis.** Specialised tools are broader and better maintained than a copy would be. To use one,
  wrap it as a check with `createCommandCheck(...)` or a preset, and write a policy for its output.
