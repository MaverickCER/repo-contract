# Error codes

Every error repo-contract throws carries a stable `code`. This page is generated from `src/errors.ts`; each section is one code, what causes it and what to do.

## REPO_CONTRACT_INVALID_CONFIG

Class: `InvalidRepoContractConfigError`.

**When it is thrown.** The top-level `RepoContractConfig` itself is structurally invalid: e.g. `checks` is not an object, or `concurrency` is not a positive integer. A `checks` object with zero entries is valid: the run produces an empty, passing `Verdict`. `runRepoContract` throws this synchronously, before anything spawns. `defineRepoContract` never throws it, because it performs no runtime validation (see its doc comment).

**What to do.** Read the reason after the colon in the message. Fix that field in your `defineRepoContract` config (`checks` must be an object, `concurrency` a positive integer), then run again.

## REPO_CONTRACT_INVALID_CHECK_CONFIG

Class: `InvalidCheckConfigError`.

**When it is thrown.** One check's `CheckDefinition` is structurally invalid: e.g. an empty `run`, a `run` string containing an unquoted shell operator without `shell: true`, or a missing `policy`. Thrown synchronously, before that check (or any other) spawns.

**What to do.** Read the check id and the reason in the message. Fix that check's `run`, `shell`, `policy` or other field in your config, then run again. Write a shell operator inside a quoted argument, or set `shell: true`.

## REPO_CONTRACT_UNKNOWN_CHECK_ID

Class: `UnknownCheckIdError`.

**When it is thrown.** `RunRepoContractOptions.checks` (a partial-run request) names a check id that doesn't exist in the configured `checks`. `validateRepoContractConfig` checks every `dependsOn` id before a run starts. `options.checks` has no such earlier pass: `runChecks` checks it when it resolves it.

**What to do.** Pass only ids that are keys of your `checks` object to `options.checks`. Fix the spelling of the id in the message, or add that check to your config.

## REPO_CONTRACT_DEPENDENCY_DECLARED_LATER

Class: `DependencyDeclaredLaterError`.

**When it is thrown.** A check's `dependsOn` names a check declared _later_ in the same `checks` object. `dependsOn` may only reference a check declared earlier: see `CheckDefinition.dependsOn`'s doc comment. Declaration order doubles as the required topological order. This is the only way an invalid dependency graph can arise. A cycle is structurally impossible once every edge points backward. Thrown synchronously, before any check spawns.

**What to do.** Move the named dependency above the check that lists it in `dependsOn`, so declaration order is the order the checks depend on each other.

## REPO_CONTRACT_STANDARD_SCHEMA_VALIDATE_THREW

Class: `StandardSchemaValidateThrewError`.

**When it is thrown.** A check's `output.schema["~standard"].validate()` threw synchronously, or returned a `Promise` that rejected, instead of returning a `Result`. This is a bug in the consumer-supplied schema object, not malformed check output. `PolicyThrewError` below draws the same line for a throwing policy. A schema _returning_ failure `issues` becomes an ordinary `ParsedOutputFailure`, reported as data like a malformed-JSON parse failure. A schema _throwing_ means the validator itself is broken, so it propagates as a rejected `runRepoContract()` promise instead. The original thrown/rejected value is preserved verbatim via the native `Error` `cause` chain.

**What to do.** Fix the schema you gave the check's `output.schema`: its `~standard.validate` must return a result, never throw or reject. The original error is in `error.cause`.

## REPO_CONTRACT_POLICY_THREW

Class: `PolicyThrewError`.

**When it is thrown.** A check's `policy` function threw synchronously, or returned a `Promise` that later rejected. Both failure modes are wrapped identically. The original thrown/rejected value is preserved verbatim via the native `Error` `cause` chain (never stringified, summarized, or discarded). A consumer catching this can inspect what their policy code did wrong. A policy throwing never stops any other check's policy from running. Every configured check's policy is invoked exactly once, whatever any other policy does. If more than one policy fails this way in the same run, `runRepoContract()` rejects with a native `AggregateError` instead of surfacing only the first. Its `errors` array holds one error per failing check. Each is a `PolicyThrewError`, or one of its two narrower siblings below when the failure matches their shape (`PolicyReadUnrequestedOutputError`, `PolicyReadFailedParseValueError`).

**What to do.** Fix the check's `policy` so it returns a `PolicyResult` for every input, and handle a failed output parse instead of reading `result.output.value`. The original error is in `error.cause`.

## REPO_CONTRACT_POLICY_READ_UNREQUESTED_OUTPUT

Class: `PolicyReadUnrequestedOutputError`.

**When it is thrown.** A narrower error `runPolicies` throws instead of `PolicyThrewError`. Two conditions must hold. The thrown `TypeError`'s message shows it came from reading a `result.output` property (`.success`, `.value`, `.error`, or `.format`). And this check's `CheckEvidence.output` is `undefined`, which happens only when its config never requested `output: { format: ... }` (see `CheckEvidence.output` in types.ts). The first condition is read from V8's exact message ("Cannot read properties of undefined (reading '...')"). So this error is thrown only for a policy that plausibly made this mistake. Any other `TypeError`, or a check that did request a format, becomes a plain `PolicyThrewError`. This is best-effort inference from message text, not a verified trace back to `result.output`. V8's message carries only the property name. So an unrelated bug that reads the same property name off some other `undefined` value can be misclassified (see `unrequestedOutputProperty` in run-policies.ts). `cause` holds the original `TypeError` verbatim, as `PolicyThrewError` keeps for every policy failure. The true cause stays recoverable.

**What to do.** Add `output: { format: "json" }` (or `"text"`) to the check's definition, then narrow with `result.output?.success` before reading `.value` or `.error`.

## REPO_CONTRACT_POLICY_READ_FAILED_PARSE_VALUE

Class: `PolicyReadFailedParseValueError`.

**When it is thrown.** `PolicyThrewError`'s other special case, alongside `PolicyReadUnrequestedOutputError`. This check _did_ request `output: { format: ... }`, but that parse failed (`result.output.success === false`). `ParsedOutputFailure` in types.ts has no `value` field, only `error`. The policy read a property off `result.output.value` without checking `.success` first. `runPolicies` detects it as it does the sibling case: a thrown `TypeError` whose message shows a property read off `undefined`. It then confirms this check's evidence has `output.success === false`. So an unrelated `TypeError`, or a check whose parse succeeded, becomes a plain `PolicyThrewError`. Unlike `PolicyReadUnrequestedOutputError`, this match does not restrict the read property to a known list. `result.output.value`'s shape is whatever the external tool printed, unknown to repo-contract. So this match is a little broader. `cause` holds the original `TypeError` verbatim. The message never repeats `result.output.error`'s text, which may contain raw stdout content (see SECURITY.md).

**What to do.** Check `result.output.success` before reading `result.output.value`. A failed parse has `result.output.error` and no `.value`; report it as a failure with that error.

## REPO_CONTRACT_FS_UNREADABLE

Class: `FileUnreadableError`.

**When it is thrown.** A file repo-contract needed is there but could not be read: its permissions refuse it, or the file system failed. repo-contract treats a file as missing only when the operating system says it does not exist (`ENOENT`, or `ENOTDIR` when a folder on the way is a file). Any other failure stops the run with this error, so a file that is there but unreadable never quietly turns into defaults, a smaller test selection or a skipped check.

**What to do.** Read `developerMessage` for the path and the system's error code. Fix the file's permissions (or the disk), then run again. The message itself names neither, so it is safe to show to a user.

Next: [Troubleshooting](../GUIDE.md#troubleshooting)
