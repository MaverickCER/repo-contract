# Exceptions and suppression governance

What the code must do for every deliberate loosening of a rule. The reasons are in
[ADR 5](decisions/0005-exceptions-are-reviewable-records-not-silent-skips.md).

- [The registry is the review surface](#the-registry-is-the-review-surface)
- [Reconciliation](#reconciliation)
- [The policy primitive](#the-policy-primitive)
- [The record and its vocabulary](#the-record-and-its-vocabulary)
- [Registries in this repository](#registries-in-this-repository)
- [Suppression governance](#suppression-governance)
- [Preset-command review](#preset-command-review)
- [Dead-code detection](#dead-code-detection)
- [Reviewing with CodeRabbit](#reviewing-with-coderabbit)
- [Review-driven contract growth](#review-driven-contract-growth)

## The registry is the review surface

- Every guardrail-loosening mechanism in this repository keeps its records in `.repo-contract/exceptions/*.json`. A
  reviewer looks in that folder to see what a pull request weakened.
- A check emits all of its findings and knows nothing about exceptions. An exception may change the verdict. It must
  not change the evidence. A check that filters its own output against an allowlist breaks this rule.
- The policy is a pure function of evidence. It does no I/O and does not read a registry.
- The mechanism gives discoverability and completeness. It does not prove that a filled-in record is true. A blank
  `justification` fails the build. Nothing checks that a written one is accurate. The folder is the complete
  approval surface only if the finding-producing code (`deriveId`, the scanners) is itself reviewed.
- No attestation gate exists. The recommended repository setting, which repo-contract does not enforce, is a second
  approving review on any pull request that touches a registry file. That gives a record a reviewer who is not its
  author.
- No generated JSON Schema backs a registry. The run-time validator, `validateExceptionRegistry`, is authoritative.
  Editor schema support for an internal registry is not part of the contract.

## Reconciliation

`reconcileExceptions` (`repo-contract/helpers`) compares a run's findings with the loaded registry.

- A record that matches a finding is kept as written.
- A finding with no record gets a new blank stub, written to disk. A person fills in the prose.
- A record whose id matches no finding is reported as stale and fails the policy. It is not removed. Retiring a
  record is a deliberate edit that a reviewer sees.
- `deriveId` must be injective over a run's findings. A collision is an integrity failure that the check reports. It
  is not merged. The id is semantic: it names what is excepted.
- Ids in this repository:

| Registry           | Id                                                           |
| ------------------ | ------------------------------------------------------------ |
| `security-network` | `security-network:<capability>:<file>:<line>:<column>`       |
| `preset-commands`  | `preset-command:<command>`                                   |
| `dead-code`        | `dead-code:<kind>:<name>`                                    |
| `disable-comments` | `suppression:<domain>:<rule>:<file>:<line>`                  |
| `coderabbit`       | `coderabbit:<file>:<severity>:<hash of the finding summary>` |

- `serializeExceptionRegistry` gives the file one canonical form: records sorted by `id`, a fixed key order, `\n`
  line ends and a trailing newline. `writeExceptionRegistry` writes through a temporary file and a rename, and only
  when the bytes change. A governed tree stays clean across runs. A run that scaffolds a stub leaves the tree dirty,
  and CI fails on a dirty tree.
- `loadAndReconcileExceptionRegistry` is the read, reconcile and write sequence, run under `holdExceptionRegistry`'s
  hold (a `<path>.lock` file created exclusively, holding the process id), so two writers never drop each other's
  change. `updateExceptionRegistry` is the same hold around a caller's own change. `readExceptionRegistries` and
  `summarizeExceptionRegistries` are the read-only inventory behind `repo-contract exceptions`.

## The policy primitive

`repo-contract/helpers` publishes a generic exception-policy primitive. It decides nothing and matches nothing.

- A classification is `{ group, category }`. A consumer maps its own vocabulary onto it at the call site.
- The core does not match a finding to a record. It does not derive a record's identity. It publishes no
  matched or unmatched batch result type. Teaching the core what a finding is would turn a small primitive into an
  identity framework that every consumer must adopt. Matching, identity and a closed `exceptionType` vocabulary stay
  in the check.
- `resolveExceptionPolicy` resolves a classification by exact match, then glob (`globMatch`, see
  [capabilities.md](capabilities.md#the-glob-matcher)), then a group default, then a global default supplied by the
  caller. The strictest of several matching rules wins. A record is judged field by field, never by a count.
- A `category` of the literal `"*"` resolves to the strictest policy across the whole group. `"*"` as a key of `rules`
  is rejected by `validateExceptionPolicyConfig`, because it would act as an ordinary glob that matches only the
  one-character target `"*"`, which defeats the intent.
- `evaluateExceptionRecord` takes `classifications` as a non-empty tuple. Zero classifications is a caller bug, since
  no policy could be chosen.
- A policy resolves to one of three modes: `forbidden`, `allowed` or `exception`. `exception` is satisfied only when
  every field the policy names holds non-empty prose.
- `hashRequirementFields` is a deterministic `node:crypto` digest of the named fields' current values. It makes a
  later content-bound sign-off possible.
- `loadExceptionRegistry` validates only the file's envelope, `{ "$schema"?: string, "exceptions": unknown }`. A
  missing file is an empty registry. Every other failure (unreadable, malformed JSON, no `"exceptions"` field, a
  schema failure) is returned as `{ ok: false, errors }` and is not thrown. A caller-supplied
  `StandardSchemaV1<unknown, readonly T[]>` validates the records inside.
- Every function is synchronous and pure except `loadExceptionRegistry` and `writeExceptionRegistry`, whose I/O goes
  through `node:fs/promises` capabilities that a caller can replace, and `holdExceptionRegistry` and
  `updateExceptionRegistry`, which create and remove the `<path>.lock` file through `node:fs/promises`. `src/helpers/**` imports no `node:child_process`
  and reads no `process.env` (`AmbientCapabilities` checks the tarball).
- `readFile` is not a required parameter. `loadExceptionRegistry`'s `path` is a trusted value that a check supplies, not
  tainted input. `eslint.config.js` carries one narrow carve-out that says so.
- The published list is `ExceptionPolicy`, `ExceptionCategoryGroup`, `ExceptionPolicyConfig`,
  `ExceptionClassification`, `ExceptionRecordEvaluation`, `ExceptionVerdict`, `ExceptionDeterminant`,
  `resolveExceptionPolicy`, `evaluateExceptionRecord`, `evaluateExceptionRecords`, `validateExceptionPolicyConfig`,
  `hashRequirementFields`, `loadExceptionRegistry`, `reconcileExceptions`, `serializeExceptionRegistry`,
  `writeExceptionRegistry`, `holdExceptionRegistry`, `updateExceptionRegistry`, `ExceptionRecordCore`, `ExceptionReconciliation` and the vendored `StandardSchemaV1` type.
- `repo-contract/helpers` is Stable. A changed signature or behaviour is a major release from 1.0. The vocabulary can
  gain members in a minor release. Removing a member is a major release.

## The record and its vocabulary

- `src/helpers/exception-record.ts` holds the shared record layer. The minimal record is `id`, `version` and
  `justification`. A `version: 2` record adds six text fields (`ruleBroken`, `attempted`, `constraint`,
  `whyPreferable`, `residualRisk`, `revisitWhen`) and `expires` (`YYYY-MM-DD`, or `""` for none).
- `validateExceptionRegistry` owns the core fields, the id namespace, rejection of unknown fields and id uniqueness.
  A per-registry `ExceptionRegistrySchema` handles the registry's own fields.
- The vocabulary is eight `EXCEPTION_TYPES` (`validated-false-positive`, `accepted-risk`, `compensating-control`,
  `tooling-limitation`, `scheduled-remediation`, `platform-or-vendor-constraint`, `required-for-package-to-exist`,
  `dev-only-not-shipped`) and three `EXCEPTION_METHODS` (`mechanical-reverification`, `independent-human-review`,
  `policy-rule`). The superset that internal-package-contract uses is the one published, because consumer registries
  already use `required-for-package-to-exist`.
- A security-family record carries `justification`, `alternatives`, `remediation`, a closed `method` and a closed
  `exceptionType`. A `validated-false-positive` claim must use `method: "mechanical-reverification"`: a narrow re-run
  of the scanner, never opinion alone.
- A check owns its findings' identity and the types it accepts. Socket's four types, CodeScanning's one type and the
  Socket severities that can never be waived stay in internal-package-contract.
- The `createSecurityDepsCheck()` preset has a `registry` option built on this layer. A critical advisory is never waivable. A
  lower one needs a complete record. A stale record fails. This repository's own `security-deps` check uses it.
- `test/unit/helpers/registry-compatibility.test.ts` loads this repository's registries, and env-cap's and data-cap's
  when their checkouts are present, under the published validator.
- `repo-contract except <id>` fills one record, validates it with the shared v2 rules and writes only the registry
  that holds it. For a `mutation:` id with no record it builds one from the Stryker report, because the Mutation check
  writes no stubs. It exits `1` while the record is incomplete. A registry's own rules, such as which exception types it
  accepts, apply when its check next runs.
- `repo-contract exceptions` prints the inventory and judges nothing.

## Registries in this repository

`.repo-contract/exceptions/` holds `code-scanning.json`, `coderabbit.json`, `dead-code.json`,
`disable-comments.json`, `docs-links.json`, `preset-commands.json`, `security-deps.json`,
`security-network.json` and `socket.json`.

- `security-network`: a waiver is bound to one exact finding. A record that waives a capability kind everywhere cannot
  be written (`scripts/security-network/registry.ts`). It needs every `SecurityExceptionFields` root field, a closed
  `method` and a closed `exceptionType`. The scan script reconciles the registry: an unmatched finding scaffolds a
  blank stub, and a stale record fails.
- An `eslint-disable` in `src/**` for the network rules produces its own `disable-comments.json` entry as well. The
  scanner reads no `eslint-disable` comment. A real waiver therefore satisfies both layers.

## Suppression governance

- Every suppression comment in governed source is tracked in `.repo-contract/exceptions/disable-comments.json`.
  Discovery uses the language's compiler scanner (`scripts/suppression-governance/discover-suppressions.ts`), not the
  linter. The system must audit a suppression that caused the linter to be bypassed, so it cannot depend on the linter
  running.
- A policy resolves each suppression to `forbidden`, `allowed` or `exception` (see above). The policy lives in
  `src/presets/rules/suppression-governance-evidence.ts`, and `scripts/suppression-governance/policy-config.ts`
  re-exports it.
- Named prose fields are required, not a numeric count. A count is met by enough generic entries without the work the
  count stands for. Named fields can be reviewed against one question each. No static check proves the prose is true.
- The classification fields (the kind of suppression, and how the claim was substantiated, `verificationMethod`) are
  closed enumerations that a person writes. They are never inferred from the comment text, because a field a tool
  derives from prose is as open to gaming as the prose. `verificationMethod` takes `mutation-run`,
  `existing-test-suite`, `differential-testing`, `static-reasoning` or `untestable`.
- A record's identity does not depend on its prose or classification fields, so reclassifying a suppression cannot
  look like a different suppression and drop its justification.
- The id includes the line: `suppression:<domain>:<rule>:<file>:<line>`. `<domain, rule, file>` alone collides
  whenever one file holds two directives for the same rule, such as two `Stryker disable` comments for one mutator, and
  a colliding id is an integrity failure. Moving a suppressed directive to a new line makes its old record stale and
  scaffolds a blank stub. Both fail the build until a person carries the justification across.
- No move detection exists. An ambiguous move (more than one candidate on either side) never resolves by proximity or
  another heuristic. A registry that moved justification between two suppressions would be a bypass.
- `content` and `reason` are not stored on a record, because both are derived from source on every run. `reason` stays
  a requirement of the `stryker` domain, checked against the live finding.
- The mutation check treats the registry as one gate. Stryker's report gives no reliable way to attribute one ignored
  mutant to one disable comment. So, whenever at least one mutant is trusted on a comment's strength alone, the whole
  relevant slice of the registry must be adequately justified.
- The suppression check is a writer. It reconciles the registry and writes it back on a change. `test-integration` and
  `mutation` therefore declare `dependsOn: ["suppression-governance"]`
  ([execution.md](execution.md#orchestration-races)).
- The cost of a suppression is the prose that must hold up in review, not the comment. When new code triggers a
  security-rule finding, rewrite the code to avoid the pattern before adding a suppression.
- A suppression of `no-restricted-imports` or `no-restricted-globals` follows the default `exception` policy (see
  [capabilities.md](capabilities.md#no-network-surface)).

## Preset-command review

- The `preset-commands` check (`scripts/preset-commands/scan.ts`) emits a finding for every external command that a
  published preset (`src/presets/*.ts`) starts as the first token of its `run:`. It then reconciles
  `.repo-contract/exceptions/preset-commands.json` against that set.
- A new command scaffolds a blank record. A record whose command name has gone is stale and fails until deleted. A
  `run:` first token that cannot be resolved to a string literal fails the check.
- A record has one required field, `justification`. It says what network or code-execution capability the command has
  under the exact flags the preset passes, and why starting it for a consumer is acceptable. The id is keyed by the
  command name alone, so one review covers a command however many presets start it, and editing a preset does not
  change the registry.
- `scripts/preset-commands/review-guidance.ts` holds a docs link and a `reviewFor` question for each command. They are
  printed when a stub is scaffolded. They never gate anything and are never copied into `justification`.
- A `run:` array that begins with a spread is recorded as the consumer-supplied command of its file,
  `consumer-supplied/<file>`, and needs a reviewed record like any other command. Every other non-literal `run:` stays
  a hard failure, so a hidden command cannot pass review by obfuscation. `consumer-supplied/ai-review` covers
  whatever `src/presets/ai-review.ts` starts. A change there that adds its own command stays covered until a reviewer
  notices. The unit tests pin the exact argv, which narrows that gap.
- The check is a visibility gate for this repository's contribution process, like a new dependency being a visible
  `package.json` change. It does not claim that a named tool is safe. A colluding contributor with commit access could
  add a record in the same pull request as a malicious preset. The diff needs human review too. See
  [verification-taxonomy.md](verification-taxonomy.md).
- The check does not decide whether a binary touches the network. `linkinator` makes HTTP requests and has a record.

## Dead-code detection

- This repository self-hosts `scripts/dead-code/check.ts` and `checks/dead-code.ts` and does not run the published
  `createDeadCodeCheck()` preset. The preset keeps its config-time `exemptUnusedDevDependencies` list, which consumers need.
- The reason is a structural boot-time loop. A reconciled registry is built from findings that ran unsuppressed. A
  config-time exempt list needs its answer before the tool runs.
- The check runs `knip --reporter json` with no exempt list. It flattens every category into one `DeadCodeFinding[]`. The id is `dead-code:<kind>:<name>`. The subject is the package or export name, with no file or line, so a rename does not stale a record. It then reconciles the findings with `.repo-contract/exceptions/dead-code.json`. A justified record permits a
  finding. An unbacked or under-justified finding fails and names the package or export and its kind. A stale record
  fails until deleted.
- `@arethetypeswrong/cli`, `@commitlint/cli`, `licensee`, `linkinator`, `oxlint`, `publint` and `@socketsecurity/cli`
  are started by command name (a `run: [...]` array or `cross-spawn`), never imported, so knip cannot see their use.
  They need a record. `pa11y` (an `import` in `scripts/check-accessibility.mjs`) is a static reference that knip
  resolves, so it needs none.

## Reviewing with CodeRabbit

`coderabbitai` is an always-declared check (`checks/coderabbitai.ts`, `scripts/coderabbitai/`). Its evidence is a closed
state machine (`scripts/coderabbitai/evidence-types.ts`):

- `"reviewed"`: the CLI ran on a real branch outside CI. The scope is `coderabbit review --agent --uncommitted`, which
  is this repository's uncommitted tracked edits. A run with nothing in scope ends with the CLI's own
  `"review_skipped"` status, which the wrapper reads as zero findings.
- `"not-applicable"` with `reason: "ci"`: the review in CI is CodeRabbit's GitHub App. The evidence carries
  `expectedProvider: "coderabbit-github-app"`, so a reader does not mistake "ran in CI" for "skipped".
- `"unavailable"`, with `"cli-not-installed"` or `"git-context-unavailable"` (a detached `HEAD`).
- `"error"`: the CLI ran and produced a malformed or unrecognised event stream, or reported a failure. It fails
  closed, as `checks/mutation.ts` does for a malformed Stryker report.

Policy:

- `"not-applicable"` and `"unavailable"` map to `warn`. Not a silent pass, not a fail. Every environment that gives no
  real review shows the same warning, CI included, so a local skip cannot pass for "nothing to warn about". CodeRabbit
  access is not available everywhere this contract runs, so the check cannot hard-require a paid credential.
- Findings are advisory. A finding with no complete record, a record with no finding and a review that cannot be read
  are a `warn` that lists every suggestion. A malformed or unreconcilable registry fails, because that is a defect in
  this repository's own files. CodeRabbit words its findings differently on each review of the same diff, so a record
  keyed on the wording could not be relied on to match the next review.
- The CLI's `--agent` stream gives no per-finding id and no structured line. The id is
  `coderabbit:<file>:<severity>:<hash of the finding summary>` (`scripts/coderabbitai/registry.ts`). A re-review with
  changed wording derives a new id, and the old record goes stale. That is a known, documented limit. It is not a
  precise-looking key that stops matching.
- There is no tool to re-run against an AI-generated finding. The registry therefore excludes `validated-false-positive`
  from the allowed `exceptionType` set and forbids `method: "mechanical-reverification"`. `independent-human-review` is
  the only substantiation it accepts.
- The check does not call an LLM and adds no network surface. It starts the locally installed `coderabbit` binary.
- `.githooks/pre-push` has no separate CodeRabbit step. `npm run contract` runs the check.
- On a pull request, CodeRabbit's GitHub App review and the rule that review threads be resolved before a merge apply.

## Review-driven contract growth

Independent review finds failure classes that the contract does not yet test. The rules for turning a finding into a
control:

- A finding is evidence that something happened. A contract is a repeatable property that the system chooses to
  enforce. A finding becomes a contract only when it exposes a repeatable error class that materially affects the
  system and can be prevented or detected mechanically.
- For each meaningful finding, decide:
  - what class of error it is;
  - whether the class is already covered;
  - whether the existing contract is too weak;
  - whether the class is objectively and repeatedly detectable;
  - whether detection belongs in tests, static analysis, a contract or an existing external tool;
  - whether the requirement is local or common.
- A finding that is a false positive or a subjective view stays in review. A finding that is already enforced may need
  stronger evidence or tests. A gap in an existing contract strengthens that contract. A new local requirement becomes
  a local check. A mature external capability is integrated as a tool. A requirement common to several repositories
  is promoted to a shared contract.
- Build a contract around a failure class, not one finding. Several instances of one weakness get one coherent contract.
  If several components assume an external structured output has a certain shape, add an output-validation boundary
  (see [execution.md](execution.md#output-validation-with-standard-schema)). If several consumers read process output
  before the process ended normally, strengthen the shared process-result contract.
- Use an existing capability when it already gives reliable detection. The external tool does the analysis, and the
  contract captures its evidence and decides how that evidence takes part in the verdict. Tool choice can change
  without changing the requirement.
- A repository keeps requirements that depend on its own architecture, public API, domain behaviour, structure,
  deployment, release model, governance, contributor workflow or security needs.
- A consumer with several related repositories may keep a shared package of contracts, such as `internal-system-contracts`.
  repo-contract does not supply it and does not say what belongs in it. The consumer owns and versions it.
  - It states requirements, not implementations, so an analyser can change without changing the requirement.
  - It composes with the repository's own contracts and does not replace them: shared contracts plus repository
    contracts form the gate. A repository may be stricter than the shared floor.
  - A requirement starts local. It is promoted after it is understood and shown to apply elsewhere. It may be promoted
    at once when the reach is clear or the severity makes waiting wrong.
  - It is not a general utility library. Helpers are not policy.
  - A shared contract creates versioned coupling: one change can fail many repositories at once. It needs the same
    compatibility discipline as any shared dependency. A repository with no common requirements has no need for one.
  - Boilerplate sets a project's starting state. A shared contract sets what it must keep satisfying. A repository made
    from an older boilerplate still receives a newly found protection through the shared contract.
- A passing contract means the known mechanical requirements hold. It does not show that no defect exists, and it does not
  replace human judgment. Each addition costs maintenance and run time, so it must reduce a real risk.
- Analysis, evidence, policy and verdict stay separate stages, so one analysis can be replaced without changing the
  contract interface.
