import { getErrorDocsUrl } from "./error-docs.js"

/**
 * Error hierarchy for repo-contract. Every concrete error carries a stable
 * `code` string for programmatic handling. Its message never embeds raw
 * stdout/stderr/env values, only check ids and field names (see SECURITY.md).
 *
 * Three failure classes stay separate (see specs/architecture.md):
 *   - Structural config problems throw synchronously, before any process
 *     spawns (`InvalidRepoContractConfigError`, `InvalidCheckConfigError`).
 *   - Anything only discoverable by attempting execution becomes evidence,
 *     never a throw. A bad `cwd` or a missing binary is recorded as
 *     `status: "spawn_error"` on that check's `CheckEvidence`.
 *   - A policy function throwing or rejecting is a bug in consumer code, not
 *     a check failing its contract. It propagates as a rejected
 *     `runRepoContract()` promise (`PolicyThrewError`). It never becomes a
 *     failed verdict entry.
 * @public
 * @example
 * ```ts
 * import { RepoContractError, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * try {
 *   await runRepoContract(config)
 * } catch (error) {
 *   if (error instanceof RepoContractError) console.error(error.code, error.docs)
 *   else throw error
 * }
 * ```
 */
export abstract class RepoContractError extends Error {
  /** Stable, machine-readable identifier for this error's specific failure mode. */
  abstract readonly code: string
  /**
   * The link to this code's page on the documentation site: what causes it and what to do. An own property, so
   * Node prints it beside `code` when the error goes uncaught.
   */
  abstract readonly docs: string
}

/**
 * The top-level `RepoContractConfig` itself is structurally invalid: e.g. `checks` is not an
 * object, or `concurrency` is not a positive integer. A `checks` object with zero entries is
 * valid: the run produces an empty, passing `Verdict`. `runRepoContract` throws this
 * synchronously, before anything spawns. `defineRepoContract` never throws it, because it
 * performs no runtime validation (see its doc comment).
 * @remarks
 * Read the reason after the colon in the message. Fix that field in your `defineRepoContract` config (`checks` must be an object, `concurrency` a positive integer), then run again.
 * @public
 * @example
 * ```ts
 * import { InvalidRepoContractConfigError, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * try {
 *   await runRepoContract(config)
 * } catch (error) {
 *   if (error instanceof InvalidRepoContractConfigError) console.error(error.code, error.docs)
 *   else throw error
 * }
 * ```
 */
export class InvalidRepoContractConfigError extends RepoContractError {
  /** Always `"REPO_CONTRACT_INVALID_CONFIG"`. */
  readonly code = "REPO_CONTRACT_INVALID_CONFIG"
  /** {@inheritDoc RepoContractError.docs} */
  readonly docs = getErrorDocsUrl(this.code)

  constructor(reason: string) {
    super(`Invalid repo-contract config: ${reason}`)
    this.name = "InvalidRepoContractConfigError"
  }
}

/**
 * One check's `CheckDefinition` is structurally invalid: e.g. an empty `run`, a `run` string
 * containing an unquoted shell operator without `shell: true`, or a missing `policy`. Thrown
 * synchronously, before that check (or any other) spawns.
 * @remarks
 * Read the check id and the reason in the message. Fix that check's `run`, `shell`, `policy` or other field in your config, then run again. Write a shell operator inside a quoted argument, or set `shell: true`.
 * @public
 * @example
 * ```ts
 * import { InvalidCheckConfigError, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * try {
 *   await runRepoContract(config)
 * } catch (error) {
 *   if (error instanceof InvalidCheckConfigError) console.error(error.code, error.docs)
 *   else throw error
 * }
 * ```
 */
export class InvalidCheckConfigError extends RepoContractError {
  /** Always `"REPO_CONTRACT_INVALID_CHECK_CONFIG"`. */
  readonly code = "REPO_CONTRACT_INVALID_CHECK_CONFIG"
  /** {@inheritDoc RepoContractError.docs} */
  readonly docs = getErrorDocsUrl(this.code)
  /** The id of the check whose configuration was invalid. */
  readonly checkId: string

  constructor(checkId: string, reason: string) {
    super(`Invalid check config for "${checkId}": ${reason}`)
    this.name = "InvalidCheckConfigError"
    this.checkId = checkId
  }
}

/**
 * `RunRepoContractOptions.checks` (a partial-run request) names a check id that doesn't exist in
 * the configured `checks`. `validateRepoContractConfig` checks every `dependsOn` id before a run
 * starts. `options.checks` has no such earlier pass: `runChecks` checks it when it resolves it.
 * @remarks
 * Pass only ids that are keys of your `checks` object to `options.checks`. Fix the spelling of the id in the message, or add that check to your config.
 * @public
 * @example
 * ```ts
 * import { UnknownCheckIdError, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * try {
 *   await runRepoContract(config)
 * } catch (error) {
 *   if (error instanceof UnknownCheckIdError) console.error(error.code, error.docs)
 *   else throw error
 * }
 * ```
 */
export class UnknownCheckIdError extends RepoContractError {
  /** Always `"REPO_CONTRACT_UNKNOWN_CHECK_ID"`. */
  readonly code = "REPO_CONTRACT_UNKNOWN_CHECK_ID"
  /** {@inheritDoc RepoContractError.docs} */
  readonly docs = getErrorDocsUrl(this.code)
  /** The unrecognized check id named in `options.checks`. */
  readonly checkId: string

  constructor(checkId: string) {
    super(
      `options.checks names "${checkId}", which is not a check id in this config's checks object.`,
    )
    this.name = "UnknownCheckIdError"
    this.checkId = checkId
  }
}

/**
 * A check's `dependsOn` names a check declared *later* in the same `checks` object.
 * `dependsOn` may only reference a check declared earlier: see `CheckDefinition.dependsOn`'s
 * doc comment. Declaration order doubles as the required topological order. This is the only way
 * an invalid dependency graph can arise. A cycle is structurally impossible once every edge points
 * backward. Thrown synchronously, before any check spawns.
 * @remarks
 * Move the named dependency above the check that lists it in `dependsOn`, so declaration order is the order the checks depend on each other.
 * @public
 * @example
 * ```ts
 * import { DependencyDeclaredLaterError, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * try {
 *   await runRepoContract(config)
 * } catch (error) {
 *   if (error instanceof DependencyDeclaredLaterError) console.error(error.code, error.docs)
 *   else throw error
 * }
 * ```
 */
export class DependencyDeclaredLaterError extends RepoContractError {
  /** Always `"REPO_CONTRACT_DEPENDENCY_DECLARED_LATER"`. */
  readonly code = "REPO_CONTRACT_DEPENDENCY_DECLARED_LATER"
  /** {@inheritDoc RepoContractError.docs} */
  readonly docs = getErrorDocsUrl(this.code)
  /** The id of the check whose `dependsOn` names a later-declared check. */
  readonly checkId: string
  /** The later-declared check id named in `checkId`'s `dependsOn`. */
  readonly dependencyId: string

  constructor(checkId: string, dependencyId: string) {
    super(
      `Invalid check config for "${checkId}": dependsOn names "${dependencyId}", which ` +
        `is declared later in the checks object. dependsOn may only reference a check declared ` +
        `earlier. Reorder the checks object so "${dependencyId}" is declared before "${checkId}".`,
    )
    this.name = "DependencyDeclaredLaterError"
    this.checkId = checkId
    this.dependencyId = dependencyId
  }
}

/**
 * A check's `output.schema["~standard"].validate()` threw synchronously, or returned a `Promise`
 * that rejected, instead of returning a `Result`. This is a bug in the consumer-supplied schema
 * object, not malformed check output. `PolicyThrewError` below draws the same line for a
 * throwing policy. A schema *returning* failure `issues` becomes an ordinary
 * `ParsedOutputFailure`, reported as data like a malformed-JSON parse failure. A
 * schema *throwing* means the validator itself is broken, so it propagates as a rejected
 * `runRepoContract()` promise instead. The original thrown/rejected value is preserved verbatim
 * via the native `Error` `cause` chain.
 * @remarks
 * Fix the schema you gave the check's `output.schema`: its `~standard.validate` must return a result, never throw or reject. The original error is in `error.cause`.
 * @public
 * @example
 * ```ts
 * import { StandardSchemaValidateThrewError, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * try {
 *   await runRepoContract(config)
 * } catch (error) {
 *   if (error instanceof StandardSchemaValidateThrewError) console.error(error.code, error.docs)
 *   else throw error
 * }
 * ```
 */
export class StandardSchemaValidateThrewError extends RepoContractError {
  /** Always `"REPO_CONTRACT_STANDARD_SCHEMA_VALIDATE_THREW"`. */
  readonly code = "REPO_CONTRACT_STANDARD_SCHEMA_VALIDATE_THREW"
  /** {@inheritDoc RepoContractError.docs} */
  readonly docs = getErrorDocsUrl(this.code)
  /** The id of the check whose `output.schema` threw during validation. */
  readonly checkId: string

  constructor(checkId: string, cause: unknown) {
    super(
      `Check "${checkId}"'s output.schema["~standard"].validate() threw instead of returning a Result`,
      { cause },
    )
    this.name = "StandardSchemaValidateThrewError"
    this.checkId = checkId
  }
}

/**
 * A check's `policy` function threw synchronously, or returned a `Promise`
 * that later rejected. Both failure modes are wrapped identically. The
 * original thrown/rejected value is preserved verbatim via the native
 * `Error` `cause` chain (never stringified, summarized, or discarded).
 * A consumer catching this can inspect what their policy code did
 * wrong.
 *
 * A policy throwing never stops any other check's policy from running.
 * Every configured check's policy is invoked exactly once, whatever any
 * other policy does. If more than one policy fails this way in the
 * same run, `runRepoContract()` rejects with a native `AggregateError`
 * instead of surfacing only the first. Its `errors` array holds one error per
 * failing check. Each is a `PolicyThrewError`, or one of its two narrower
 * siblings below when the failure matches their shape
 * (`PolicyReadUnrequestedOutputError`, `PolicyReadFailedParseValueError`).
 * @remarks
 * Fix the check's `policy` so it returns a `PolicyResult` for every input, and handle a failed output parse instead of reading `result.output.value`. The original error is in `error.cause`.
 * @public
 * @example
 * ```ts
 * import { PolicyThrewError, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * try {
 *   await runRepoContract(config)
 * } catch (error) {
 *   if (error instanceof PolicyThrewError) console.error(error.code, error.docs)
 *   else throw error
 * }
 * ```
 */
export class PolicyThrewError extends RepoContractError {
  /** Always `"REPO_CONTRACT_POLICY_THREW"`. */
  readonly code = "REPO_CONTRACT_POLICY_THREW"
  /** {@inheritDoc RepoContractError.docs} */
  readonly docs = getErrorDocsUrl(this.code)
  /** The id of the check whose policy threw or rejected. */
  readonly checkId: string

  constructor(checkId: string, cause: unknown) {
    super(`Policy for check "${checkId}" threw instead of returning a PolicyResult`, { cause })
    this.name = "PolicyThrewError"
    this.checkId = checkId
  }
}

/**
 * A narrower error `runPolicies` throws instead of `PolicyThrewError`. Two
 * conditions must hold. The thrown `TypeError`'s message shows it came from
 * reading a `result.output` property (`.success`, `.value`, `.error`, or
 * `.format`). And this check's `CheckEvidence.output` is `undefined`,
 * which happens only when its config never requested
 * `output: { format: ... }` (see `CheckEvidence.output` in types.ts).
 *
 * The first condition is read from V8's exact message ("Cannot read
 * properties of undefined (reading '...')"). So this error is thrown only for
 * a policy that plausibly made this mistake. Any other `TypeError`, or a
 * check that did request a format, becomes a plain `PolicyThrewError`.
 * This is best-effort inference from message text, not a verified trace back
 * to `result.output`. V8's message carries only the property name. So an
 * unrelated bug that reads the same property name off some other `undefined`
 * value can be misclassified (see `unrequestedOutputProperty` in
 * run-policies.ts). `cause` holds the original `TypeError` verbatim, as
 * `PolicyThrewError` keeps for every policy failure. The true cause
 * stays recoverable.
 * @remarks
 * Add `output: { format: "json" }` (or `"text"`) to the check's definition, then narrow with `result.output?.success` before reading `.value` or `.error`.
 * @public
 * @example
 * ```ts
 * import { PolicyReadUnrequestedOutputError, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * try {
 *   await runRepoContract(config)
 * } catch (error) {
 *   if (error instanceof PolicyReadUnrequestedOutputError) console.error(error.code, error.docs)
 *   else throw error
 * }
 * ```
 */
export class PolicyReadUnrequestedOutputError extends RepoContractError {
  /** Always `"REPO_CONTRACT_POLICY_READ_UNREQUESTED_OUTPUT"`. */
  readonly code = "REPO_CONTRACT_POLICY_READ_UNREQUESTED_OUTPUT"
  /** {@inheritDoc RepoContractError.docs} */
  readonly docs = getErrorDocsUrl(this.code)
  /** The id of the check whose policy read `result.output` without requesting a format. */
  readonly checkId: string

  constructor(checkId: string, property: string, cause: unknown) {
    super(
      `Policy for check "${checkId}" read \`result.output.${property}\`, but "${checkId}" never ` +
        `requested an output format, so \`result.output\` is undefined. Add ` +
        `\`output: { format: "json" }\` (or "text") to check "${checkId}"'s definition to ` +
        `parse its stdout, then narrow with \`result.output?.success\` before reading ` +
        `\`.value\`/\`.error\`.`,
      { cause },
    )
    this.name = "PolicyReadUnrequestedOutputError"
    this.checkId = checkId
  }
}

/**
 * `PolicyThrewError`'s other special case, alongside
 * `PolicyReadUnrequestedOutputError`. This check *did* request
 * `output: { format: ... }`, but that parse failed
 * (`result.output.success === false`). `ParsedOutputFailure` in types.ts has
 * no `value` field, only `error`. The policy read a property off
 * `result.output.value` without checking `.success` first. `runPolicies` detects it as it does
 * the sibling case: a thrown `TypeError` whose message shows a property read off `undefined`.
 * It then confirms this check's evidence has `output.success === false`. So an unrelated
 * `TypeError`, or a check whose parse succeeded, becomes a plain `PolicyThrewError`.
 * Unlike `PolicyReadUnrequestedOutputError`, this match does not restrict the read property to a
 * known list. `result.output.value`'s shape is whatever the external tool printed, unknown to
 * repo-contract. So this match is a little broader. `cause` holds the original `TypeError`
 * verbatim. The message never repeats `result.output.error`'s text, which may contain raw stdout
 * content (see SECURITY.md).
 * @remarks
 * Check `result.output.success` before reading `result.output.value`. A failed parse has `result.output.error` and no `.value`; report it as a failure with that error.
 * @public
 * @example
 * ```ts
 * import { PolicyReadFailedParseValueError, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * try {
 *   await runRepoContract(config)
 * } catch (error) {
 *   if (error instanceof PolicyReadFailedParseValueError) console.error(error.code, error.docs)
 *   else throw error
 * }
 * ```
 */
export class PolicyReadFailedParseValueError extends RepoContractError {
  /** Always `"REPO_CONTRACT_POLICY_READ_FAILED_PARSE_VALUE"`. */
  readonly code = "REPO_CONTRACT_POLICY_READ_FAILED_PARSE_VALUE"
  /** {@inheritDoc RepoContractError.docs} */
  readonly docs = getErrorDocsUrl(this.code)
  /** The id of the check whose policy read `result.output.value` after a failed parse. */
  readonly checkId: string

  constructor(checkId: string, property: string, cause: unknown) {
    super(
      `Policy for check "${checkId}" read \`result.output.value.${property}\`, but "${checkId}"'s ` +
        `output failed to parse. A failed parse has \`result.output.error\`, never \`.value\`. ` +
        `Check \`result.output.success\` before reading \`.value\`.`,
      { cause },
    )
    this.name = "PolicyReadFailedParseValueError"
    this.checkId = checkId
  }
}

/**
 * A file repo-contract needed is there but could not be read: its permissions refuse it, or the file system failed.
 * repo-contract treats a file as missing only when the operating system says it does not exist (`ENOENT`, or
 * `ENOTDIR` when a folder on the way is a file). Any other failure stops the run with this error, so a file that is
 * there but unreadable never quietly turns into defaults, a smaller test selection or a skipped check.
 * @remarks
 * Read `developerMessage` for the path and the system's error code. Fix the file's permissions (or the disk), then
 * run again. The message itself names neither, so it is safe to show to a user.
 * @public
 * @example
 * ```ts
 * import { FileUnreadableError } from "repo-contract"
 * import { readTextIfPresent } from "repo-contract/helpers"
 *
 * try {
 *   const text = await readTextIfPresent("tsconfig.json")
 *   console.log(text === undefined ? "no tsconfig.json" : "read tsconfig.json")
 * } catch (error) {
 *   if (error instanceof FileUnreadableError) console.error(error.developerMessage, error.docs)
 *   else throw error
 * }
 * ```
 */
export class FileUnreadableError extends RepoContractError {
  /** Always `"REPO_CONTRACT_FS_UNREADABLE"`. */
  readonly code = "REPO_CONTRACT_FS_UNREADABLE"
  /** {@inheritDoc RepoContractError.docs} */
  readonly docs = getErrorDocsUrl(this.code)
  /** The path that could not be read, as the caller gave it. */
  readonly path: string
  /** The system's error code, such as `"EACCES"`, or `"UNKNOWN"` when the failure carried none. */
  readonly errno: string
  /** For the developer, not the user: the path and the system's error code. */
  readonly developerMessage: string

  constructor(path: string, errno: string, cause: unknown) {
    super("A file this run needs is there but could not be read. Check its permissions.", { cause })
    this.name = "FileUnreadableError"
    this.path = path
    this.errno = errno
    this.developerMessage = `Could not read ${path}: ${errno}.`
  }
}
