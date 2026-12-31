# Execution, scheduling and verdict rules

What the code must do when it runs checks, orders them and turns evidence into a verdict. The pipeline, the status
priority, process-tree cleanup and the policy failure wrapper are in [architecture.md](architecture.md). This file
holds the rules around them. The reasons are in [ADR 3](decisions/0003-checks-finish-before-policies-run-and-verdicts-explain-themselves.md).

- [Phasing](#phasing)
- [The verdict contract](#the-verdict-contract)
- [Scheduling](#scheduling)
- [Orchestration races](#orchestration-races)
- [Reporting hooks](#reporting-hooks)
- [Output validation with Standard Schema](#output-validation-with-standard-schema)
- [Command tokenization](#command-tokenization)
- [Process cleanup](#process-cleanup)
- [Output capture](#output-capture)
- [Runtimes](#runtimes)

## Phasing

- `runRepoContract` composes `runChecks`, then `buildEvidence`, then `runPolicies`. No stage starts before the
  one before it has finished.
- Every check finishes and has its evidence assembled into one immutable object before any policy is invoked.
- Every configured check's policy is invoked once per run, whichever terminal state its evidence shows. The package
  draws no line on which states count as a failure. `CheckEvidence.status` says why the process ended. It is
  information, not a judgment.
- A policy that tests `result.exitCode === 0` treats a timeout or a spawn failure as a failure, because `exitCode`
  is `null` in both cases. No special case is needed.
- A check queued behind the concurrency limit when the run is aborted gets a well-formed evidence entry with
  `status: "aborted"`, and its policy is invoked.
- No API reports progress while checks run, except the reporting hooks below. Real time is spent in execution, and
  the policy phase is in-process code with no I/O.
- Evidence and verdict stay separate objects. A consumer may persist the evidence without any policy's reading of it.

## The verdict contract

- A policy returns `PolicyResult`: `{ outcome: "pass" | "fail" | "warn", rationale: string }`.
- `"warn"` means the evidence does not break the policy's blocking requirements and the policy wants the condition
  surfaced. `Verdict.passed` is `false` only when some outcome is `"fail"`. A policy must not use `"warn"` as a
  softer `"fail"`.
- `rationale` is required for every outcome, `"pass"` included. It must carry enough detail (locations, rule ids,
  test names, counts) that a reader does not rerun the command or parse the raw output.
- `PolicyResult` is plain JSON. It is never an `Error`, a class instance or a tool-specific report shape. This makes
  a verdict storable and sendable between processes without package-specific decoding.
- Whether an observation deserves `"warn"` or a plain `"pass"` is the repository's decision. The package does not make
  it, as it does not decide what makes a check pass or fail.
- `Verdict.checks[id]` is the `PolicyResult` itself. There is no separate `passed` boolean beside it.
- `runPolicies` validates every returned value (`invalidPolicyResultReason` in `src/policy/run-policies.ts`).
  `outcome` must be one of the three values and `rationale` must be a string.
- The optional `fix` holds a one-line `command`, a one-line `docs` link, or both. The optional `counts` holds named
  whole numbers a tool reads without parsing the rationale: at most 32 lowerCamelCase names of up to 64 characters,
  each a whole number from 0 to 2^53 - 1. Both are carried verbatim, and any other shape is invalid.
- The optional `skipped: true` says the check judged nothing: it is turned off, or does not apply. Reports then show
  `SKIP`. It is valid only beside `"pass"`, so it never changes `Verdict.passed` and never hides a failure.
- A rationale that matches a known vague deferral is invalid in the same way. The phrases are matched whole, with
  no case sensitivity, so a sentence that merely mentions "the report" is not caught. The patterns in
  `VAGUE_RATIONALE_PATTERNS` are:
  - `see output above`, `see the output above`, `check the log above`, `check the logs above`;
  - `check the report for details`, `see the report for details`, `see the log for details`,
    `see the logs for details`, `see the output for details`;
  - `see above for details`.
- An invalid result is handled as a throw: the policy call is wrapped in `PolicyThrewError`, and the message names
  the pattern that matched and tells the author to state the finding. The list is fixed and narrow. It is a backstop
  for the rule in `PolicyResult`'s doc comment, not a test for specificity.
- A minimum length is not required. Length does not measure specificity.
- `result.output.value` is `unknown` for every output format. A policy author narrows or casts it.
- `evidence.checks` and `verdict.checks` are keyed and typed per configured check id. A known id completes in the
  editor and an unknown id is a compile error. That does not depend on a per-check generic.
- The strict phasing is part of the Stable surface ([surface.md](surface.md#stability-tiers)). A partial run
  (`options.checks`) contains only the requested checks and their transitive `dependsOn`.

## Scheduling

- Declaration order in the `checks` object is the topological order. Reordering is not cosmetic.
- `dependsOn` names check ids that must reach a terminal status before the check spawns. It orders execution only.
  Whether a dependency's policy passed is never consulted to decide whether a dependent spawns. A dependent that
  cares reads the evidence in `ctx.dependencies`.
- A `dependsOn` id must be declared earlier than the check that names it. A forward reference throws
  `DependencyDeclaredLaterError` from `validateRepoContractConfig`, before anything spawns. A cycle is impossible
  because no edge points forward. There is no cycle detector. `validate-config.ts` makes one pass that compares each
  id's index with the declaring check's index.
- A mistyped `dependsOn` id is a compile error for a config written through `defineRepoContract`, because
  `ValidatedCheckSchema` (`src/types.ts`) types each entry as a check id of the same config. A self-reference and a
  forward reference are refused at run time. `runRepoContract` validates every config before it spawns, whether or
  not it came through `defineRepoContract`.
- The self-reference check is a run-time check on purpose. A compile-time one needs a type mapped over the check ids.
  With a policy written `({ result }) => ...`, that type made TypeScript settle the checks as the general
  `CheckSchema`, and every `dependsOn` id then failed to compile.
- A non-empty `dependsOn`, or `isolated: true` on any check, makes `run-checks.ts` use `runWithConcurrencyGraph`
  (`execution/dependency-scheduler.ts`), a reactive scheduler. A run with neither uses the flat `runWithConcurrency`.
  Scheduling is event-driven. A layer-based scheduler would hold a dependent behind an unrelated slow check.
- `isolated: boolean` (default `false`) is a barrier at the check's own position. It waits for every check declared
  earlier. Every check declared later waits for it. `dependencyIndexesFor` in `run-checks.ts` is the only place that
  computes these implied edges.
- `isolated` names no other check, so it lives on `CheckDefinitionConfig`. It is never merged into `dependsOn`. It
  never appears in `ctx.dependencies`. It adds nothing to the transitive closure of a partial run.
- Two isolated checks in one run are sequential. Requesting only an isolated check runs only that check.
- A phase layout needs no extra field. Declare every file-writing check first, then one `isolated: true` build check,
  then every read-only check.
- A reader of a build in a partial run sees whatever is on disk, not a fresh build. A caller that needs a fresh build
  declares `dependsOn: ["build"]` on that reader. This is a judgment call that no data has tested. Make `isolated`
  pull in the checks before it only if a real caller needs a partial run to provide a fresh build.
- `isolated` must not fill `ctx.dependencies` with every earlier check. That would add irrelevant evidence for every
  check declared after a barrier, and requesting one reader would pull in the whole suite.
- There is no `order`, `phase` or `isWriteCheck` field. A check that
  needs the machine to itself (tooling that starts its own workers) uses `isolated`, not a hand-written `dependsOn`
  list of every other check.
- The `createMutationCheck()` preset sets `isolated` itself, because a mutation run starts its own workers.

## Orchestration races

Two checks that share mutable state with no declared order are a defect in the contract.

- The fix is a `dependsOn` edge from the reader to the writer. The write then settles before the read on every run.
- Retrying a check or a run is not a fix. A retry runs after the first attempt's write has landed, so it passes
  without the ordering being repaired.
- The sign to look for is a check or test that passes alone and fails only in the full concurrent run. The response is
  an edge, not a rerun.
- Making the writing check read-only is a larger change than an edge. The edge is the standard fix.
- A test must not re-run the work of the check it depends on. It reads the state that check left. Two copies of the
  same logic drift.
- A check or test that reads a file another check writes declares the same kind of `dependsOn`.
- In this repository's `repo-contract.config.ts`, `test-integration` and `mutation` both have
  `dependsOn: ["suppression-governance"]`, because that check writes the suppression registry. The check is declared
  before both. The same file's writers, `build` barrier and readers follow the phase layout above.
- `suppression-governance` reconciles the registry with `reconcileExceptions` and writes it back when it changes.
  `test/integration/suppression-governance/real-source.integration.test.ts` only reads: it calls `reconcileExceptions`
  and expects zero stale records and zero scaffolded stubs.

## Reporting hooks

- `RunRepoContractOptions.onEvidence(checkId, evidence)` is called once per check when its evidence is final.
  `onVerdict(checkId, result)` is called once per check when its policy has returned a valid result.
- A hook is an input. It receives its own copy of what it is given. Its return value is ignored. A hook that throws
  or an `async` hook that rejects is ignored too. A hook cannot change which checks run or what the verdict is.
- A policy that throws is reported through the run's usual error, not through the hook.
- A run with neither hook behaves as a run without the option.
- Verdict hooks fire after every check has finished, in the order the policies settle.
- Writing a log is outside the core. `repo-contract/helpers` offers `createEvidenceLogHandler` and
  `createVerdictLogHandler` (`src/helpers/contract-logs.ts`). They are built on the hooks and on file
  operations the caller can replace. A write problem is reported once per run through `onProblem` and is not thrown.
- The core has no built-in logger and no event or plugin system.

## Output validation with Standard Schema

- `CheckDefinitionConfig.output` takes an optional `schema?: StandardSchemaV1`. `parseOutput` is the only place that
  uses it. `parse-json.ts` and `parse-text.ts` know nothing about schemas.
- Standard Schema is a vendor-neutral validation interface that Zod 3.24.0 and later, Valibot 1.0 and later, and
  ArkType 2.0 and later implement ([standardschema.dev](https://standardschema.dev), read 2026-12-23). A schema
  exposes `~standard.validate()`.
- After a requested format parses, `schema["~standard"].validate()` runs once.
  - A success (`issues === undefined`) replaces `CheckEvidence.output.value` with the schema's output, which may be
    transformed or coerced.
  - A failure becomes an ordinary `ParsedOutputFailure`, the same shape as a malformed-JSON failure. It is data, not
    a throw. `formatSchemaIssues` (`src/parsing/format-schema-issues.ts`) builds the `error` string from every
    issue's path, rendered dotted and bracketed (`items[2].name`), and message.
  - A `validate()` that throws, or returns a promise that rejects, is a defect in the schema. It surfaces as
    `StandardSchemaValidateThrewError`. If several checks' schemas throw in one run, `build-evidence.ts` aggregates
    them into an `AggregateError` instead of letting `Promise.all` reject on the first.
- `validateOutputSchema` in `validate-config.ts` checks structure only, and never calls `validate`:
  - `schema` and `schema["~standard"]` are non-null objects;
  - `"~standard".version === 1`;
  - `"~standard".vendor` is a string;
  - `"~standard".validate` is a function.
- The optional `types` field is not enforced. Config validation cannot know that `validate` will throw without
  calling it.
- The schema's inferred output type is not threaded to `CheckEvidence.output.value`, which stays `unknown`. The
  reason is the heterogeneous-record inference limit described in [architecture.md](architecture.md#type-system-boundaries).
- `RepoContractConfig`'s own shape is not a place for a consumer schema. It is hand-validated field by field.
- Adding `schema` changes no `Evidence.version` or `Verdict.version`. Their shapes are unchanged.
- `StandardJSONSchemaV1` (conversion to JSON Schema, [standardschema.dev/json-schema](https://standardschema.dev/json-schema),
  read 2026-12-23) is not supported. Nothing in the pipeline consumes a JSON Schema derived from a check's output
  schema. The two specs are independent.
- The `StandardSchemaV1` interface is vendored as one type-only file, `src/standard-schema/types.ts`. It was copied
  from `@standard-schema/spec@1.1.0` (npm, published 2025-12-15, about 22 KB unpacked, declarations plus a no-op
  `.js`/`.cjs`) on 2026-09-04. Upstream's `StandardSchemaV1.Props` extends a shared `StandardTypedV1.Props`
  (`version`, `vendor`, `types`). The vendored copy inlines those three fields into one flat interface. Re-diff
  against that package's `dist/index.d.ts` whenever the file changes.
- `repo-contract/helpers` re-exports `StandardSchemaV1` so a consumer can type `loadExceptionRegistry`'s `schema`
  argument without reaching into the root barrel.

## Command tokenization

- `config/tokenize-command.ts` splits a `run` string into argv without a shell. Quotes (`'...'`, `"..."`) group
  whitespace. `\` escapes the next character.
- These are rejected when unquoted, as a configuration error: `;`, `&`, `|`, a backtick, `$(`, `<`, `>`, a newline.
- These are passed through as literal argv content: the glob characters `*`, `?`, `~`, `[`, `]`, `{`, `}` and a bare
  `$`. No shell expands them. Many tools expand their own arguments. `eslint "src/**/*.ts"` must work.
- `run: "eslint 'src/**/*.ts'"` and its array form behave the same.
- An array `run` skips tokenization and is used as argv as written.
- `shell: true` hands the string to the platform shell as written. It must not be built from untrusted input.
- Precedence for the shell setting is `check.shell ?? config.shell ?? false`.

## Process cleanup

- `killTree` (`execution/process-tree.ts`) ends the whole tree. A check's command is often a wrapper, and Node's own
  `timeout` and `signal` options reach only the direct child.
- On POSIX the check is spawned with `detached: true` so it leads a process group. The signal goes to the negative pid.
- On Windows `killTree` runs `taskkill /pid <pid> /t /f` through the consumer's `killProcessTree`. Without it, only
  the check's own tracked process is ended.
- An exited pid or a permission error is a no-op. Cleanup must not end the run.
- The Windows path can only run on a Windows runner. A Windows-only test covers it and is skipped elsewhere.
- The tree is ended on a timeout, an abort and a host `SIGINT` or `SIGTERM`.
- Process cleanup is hand-written, not a dependency. It is small enough to test against a real process tree and owns
  its never-throw rule.

## Output capture

- `spawn-check.ts` resolves a check on the child's `"close"` event. `"exit"` can fire before the stdio streams have
  delivered their last data.
- `secretlint`'s `bin/secretlint.js` calls `console.log(largeJsonString)` and then `process.exit(exitStatus)` with no
  flush. Resolving on `"exit"` truncated captured stdout at about 64 KB.
- `"close"` fires after every stream has ended and carries the same `(code, signal)` pair.
- A fixed delay before resolving is not acceptable. It is racy where `"close"` is exact.

## Runtimes

- Node.js `>=22` is the engine floor in `package.json`. Every Node API the package uses was checked against that
  floor. One API that landed slightly above an earlier floor has a manual fallback for the narrow range, whatever the
  floor is. Only this repository's mutation testing needs a newer local Node. Every other self-hosting check runs on
  the published floor.
- Node.js is the fully supported and tested runtime, and `package.json` `engines` names Node only.
- On Bun and Deno only the core is supported. CI's `runtime-compat` job installs the packed tarball and smoke-tests
  both entry points (ESM and CommonJS), the `./presets`, `./helpers`, `./affected` and `./metrics` exports, and the CLI's `--version` and `--help`
  (`test/e2e/consumer-install-{bun,deno}.test.ts`). Nothing else is claimed for them.
- Package managers are covered by `scripts/package-managers-smoke.mjs` (install and import of every entry point). The gate installs the exact pnpm and Yarn versions pinned there, bumped with dependency refreshes; `--latest` runs the newest releases, which the scheduled `package-managers-latest` workflow does weekly, outside the CI badge.
