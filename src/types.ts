// The capabilities below are Node's own (`spawn` from node:child_process, `process.env`), so typed use needs
// @types/node, an optional peer dependency. `preserve` keeps this line in the emitted declarations: since
// TypeScript 5.5 a plain reference is dropped, and a consumer without @types/node would get no hint why.
/// <reference types="node" preserve="true" />
/**
 * Public type surface for repo-contract. Evidence describes what happened;
 * Verdict describes whether it was acceptable. They are deliberately
 * separate concepts (see specs/architecture.md) even though
 * `runRepoContract` returns both together.
 */

import type {
  ChildProcess,
  SpawnOptions,
  SpawnSyncOptions,
  SpawnSyncReturns,
} from "node:child_process"

import type { StandardSchemaV1 } from "./standard-schema/types.js"

/**
 * Output interpretation a check can explicitly request. No format requested means no parsing:
 * the consumer gets raw stdout/stderr only. Other formats (e.g. YAML) are left out on purpose:
 * JSON and plain text cover every check this package or its consumers run. A check whose tool
 * emits another format converts it in its `run` step. Or its `policy` function reads it with a
 * library the check already depends on. That keeps this package free of an optional peer
 * dependency carried on everyone's behalf.
 * @public
 */
export type OutputFormat = "json" | "text"

/**
 * Why a check's process ended up in its terminal state. `"completed"` means
 * the process ran to exit by itself. The exit code may still be non-zero;
 * the check's policy interprets it, never this package. The other five
 * values all mean the process did not exit by itself. Either repo-contract
 * terminated it, or something else did, for a reason repo-contract can
 * observe but did not cause.
 *
 * `"signaled"` specifically means a signal repo-contract did *not* itself request: an
 * externally-caused termination. A check is instead `"host_terminated"` when the *host* process
 * running repo-contract received its SIGINT/SIGTERM (see `run-checks.ts`'s termination-handler
 * cleanup). In that case repo-contract did request the signal, though not via `options.signal` or
 * `timeoutMs` (see `"aborted"`/`"timed_out"`). So it must not be conflated with an
 * externally-caused `"signaled"`.
 * @public
 */
export type CheckStatus =
  "completed" | "timed_out" | "signaled" | "host_terminated" | "spawn_error" | "aborted"

/**
 * A requested parse of a check's stdout succeeded.
 * @public
 */
export interface ParsedOutputSuccess<T> {
  /** The format that was requested and successfully parsed. */
  readonly format: OutputFormat
  /** Always `true`. */
  readonly success: true
  /**
   * The parsed value. For `format: "json"` it is plain parsed JSON, ordinary objects with `Object.prototype`, so it
   * works with any schema or library. A field the JSON leaves out reads through the prototype, so a policy that
   * reads an optional field should test it with `Object.hasOwn(value, "field")` first, or copy the value; the
   * bundled presets copy it to own fields before reading it.
   */
  readonly value: T
}

/**
 * A requested parse of a check's stdout failed. The raw stdout on the
 * parent `CheckEvidence` is preserved unchanged: a parse failure is never
 * silently reinterpreted or discarded.
 * @public
 */
export interface ParsedOutputFailure {
  /** The format that was requested (and failed to parse). */
  readonly format: OutputFormat
  /** Always `false`. */
  readonly success: false
  /** The parse error's message. */
  readonly error: string
}

/**
 * The result of a check's requested output-format parse: either a successful `ParsedOutputSuccess`, or a `ParsedOutputFailure`.
 * @public
 */
export type ParsedOutput<T> = ParsedOutputSuccess<T> | ParsedOutputFailure

/**
 * What happened when one configured check ran. `output` is present only if
 * that check's config requested a format; otherwise it is `undefined`. A
 * policy narrows with `ctx.result.output?.success` (or an
 * `if (ctx.result.output) { ... }` guard) before reading `.value`/`.error`.
 *
 * `output.value` is the value the configured `format` parser produced. A check's config may
 * supply `output.schema` (see `CheckDefinitionConfig.output.schema`). The schema then validates
 * the value and may replace it with a transformed one, so it is not always the raw parser result.
 *
 * It is typed `unknown` for every format, including `"text"` (where `parseText` always produces a
 * `string`), with or without a schema. Several checks with different formats can share one
 * `checks` record. TypeScript's generic inference then cannot carry one check's literal
 * `output.format`, or its schema's output type, through to that check's `policy`.
 * specs/decisions/ holds the isolated repro. This is a deliberate tradeoff. A
 * schema still types its author's code through `StandardSchemaV1<Input, Output>`, but not this
 * shared `CheckEvidence` shape. A policy author narrows or casts `.value`, as they already must for
 * `"json"` or `"text"` without a schema.
 * @public
 */
export interface CheckEvidence {
  /** The executable that was spawned (after tokenization, if `run` was a string). */
  readonly command: string
  /** The arguments passed to `command`, exactly as spawned. */
  readonly args: readonly string[]
  /** ISO 8601 timestamp of when the process was spawned. */
  readonly startedAt: string
  /** ISO 8601 timestamp of when the process reached its terminal state. */
  readonly completedAt: string
  /** Wall-clock time from spawn to termination, in milliseconds. */
  readonly durationMs: number
  /** `null` when the process never exited normally: see `signal` and `status`. */
  readonly exitCode: number | null
  /** The signal that terminated the process, if any. `null` for a normal exit or a spawn failure. */
  readonly signal: ChildProcess["signalCode"]
  /** The process's raw standard output, captured verbatim up to an internal size cap (10 MiB); content beyond the cap is replaced with a truncation marker. */
  readonly stdout: string
  /** The process's raw standard error, captured verbatim up to an internal size cap (10 MiB); content beyond the cap is replaced with a truncation marker. */
  readonly stderr: string
  /** Why the process reached its terminal state; see `CheckStatus`. */
  readonly status: CheckStatus
  /**
   * Present only when the check never spawned because the run opted in to fail-fast
   * (`RunRepoContractOptions.failFast`) and a cheaper check had already failed (see
   * `CheckDefinitionConfig.expensive`). Such a check has `status: "aborted"`: it did not run, so a
   * policy must never read it as a pass.
   */
  readonly skipReason?: "fail-fast"
  /**
   * Present only when `dedupe` gave this check another check's result instead of spawning again: the id of the
   * check whose spawn it shares.
   */
  readonly reusedFrom?: string
  /** Present with `reusedFrom`: the milliseconds the shared spawn took, which this check did not spend again. */
  readonly savedMs?: number
  /** Populated only for `status === "spawn_error"`: the underlying Node error message (e.g. "spawn foo ENOENT"). Never populated for any other status. */
  readonly spawnError?: string
  /** Populated only for `status === "spawn_error"`: the underlying Node `ErrnoException`'s structured `.code` (e.g. `"ENOENT"`, `"EACCES"`), when Node provides one. Never populated for any other status. Distinguishes "the executable does not exist" from other spawn failures (permission denied, invalid executable format, etc.) without parsing `spawnError`'s free-text message. */
  readonly spawnErrorCode?: string
  /**
   * The check's `cwd`, as its config gives it, when it sets one. A policy resolves a file the
   * command wrote, such as a report, against it. Absent when the check ran in the run's own
   * directory.
   */
  readonly cwd?: string
  /**
   * The parsed interpretation of `stdout`, present only if this check's config requested a
   * `format`. When that config also supplied `output.schema`, that schema validates (and may
   * transform) a successful parse before it lands here. See this interface's doc comment above
   * and `CheckDefinitionConfig.output.schema`.
   */
  readonly output?: ParsedOutput<unknown>
}

/**
 * Versioned, immutable record of one complete `runRepoContract` execution:
 * every configured check's evidence, plus timing for the run as a whole.
 * Says nothing about whether any of it was acceptable; see `Verdict`.
 * Adding, removing or changing a direct member of this interface requires
 * bumping `version`. This repository's `api-contract` check fails the change
 * otherwise. It does not compare the members of `CheckEvidence`, so changes
 * there are held to the rule in `VERSIONING.md` by review only.
 * @public
 */
export interface Evidence<TChecks extends CheckSchema = CheckSchema> {
  /** Schema version of this shape; see `VERSIONING.md`. */
  readonly version: 1
  /** ISO 8601 timestamp of when the run began. */
  readonly startedAt: string
  /** ISO 8601 timestamp of when the last check finished. */
  readonly completedAt: string
  /** Wall-clock time for the run as a whole, in milliseconds. */
  readonly durationMs: number
  /** Each configured check's evidence, keyed by check id. */
  readonly checks: { readonly [K in keyof TChecks]: CheckEvidence }
}

/**
 * What a check's `policy` function is called with. `result` is that check's
 * evidence. `evidence` is the complete run's evidence, including every
 * sibling check, so a policy can make cross-check decisions (e.g. "only
 * enforce the mutation-score threshold if the tests check passed"). Before
 * any policy runs, every check has finished executing and every check's
 * evidence has been assembled. No policy ever observes a partially-populated
 * `evidence` (see specs/architecture.md).
 * @public
 */
export interface PolicyContext<TChecks extends CheckSchema = CheckSchema> {
  /** This check's evidence. */
  readonly result: CheckEvidence
  /** The complete run's evidence, including every sibling check. */
  readonly evidence: Evidence<TChecks>
  /**
   * This check's declared `dependsOn` dependencies' evidence, keyed by
   * check id. It is a convenience view, fully derivable from
   * `evidence.checks` plus this check's `dependsOn`, so no policy has to do
   * that lookup itself. It is `{}` for a check with no `dependsOn`: always
   * an object, never `undefined`. That matches how `evidence.checks` is used
   * (a policy narrows a specific key's presence, never the field itself).
   * It holds evidence only, not policy outcomes. A dependency's policy
   * result stays visible only via the top-level `Verdict`. That keeps
   * policy evaluation fully parallel and unaffected by `dependsOn`.
   */
  readonly dependencies: Readonly<Record<string, CheckEvidence>>
}

/**
 * `"pass"`: the repository-owned policy evaluated the captured evidence as
 * satisfying its configured requirements. `"fail"`: the evidence did not
 * satisfy them. `"warn"`: the evidence does not violate the policy's
 * blocking requirements, but the policy decided the condition matters and
 * wants it surfaced. It is not a synonym for "minor failure". A `warn` never
 * fails `Verdict.passed` (see `runPolicies` in `src/policy/run-policies.ts`).
 * @public
 */
export type PolicyOutcome = "pass" | "fail" | "warn"

/**
 * A repository-owned policy's interpretation of one check's captured
 * evidence. It is a plain object of primitives, never an `Error`, class
 * instance, function or tool-specific object. So it can be persisted,
 * transmitted, aggregated across parallel checks, and read by a human or an
 * AI without rerunning anything.
 *
 * `rationale` is mandatory. It must hold enough actionable detail (specific
 * file/line locations, rule ids, test names, counts) to explain *why* the
 * policy reached its outcome. A consumer should need nothing but this value.
 * A rationale like "see output above" or "check the report for details"
 * defeats the purpose. It sends the consumer back to raw command output,
 * which this type exists to avoid. `runPolicies` rejects such a rationale at
 * runtime (`src/policy/run-policies.ts`'s `VAGUE_RATIONALE_PATTERNS`; see
 * specs/execution.md, "The verdict contract"), the same as any other malformed
 * `PolicyResult`. So a check that
 * regresses to a vague deferral fails loudly instead of shipping silently.
 * specs/architecture.md describes the split this type is built around.
 * Evidence answers "what happened?". `rationale` answers "what does the
 * repository's policy conclude about what happened?". A policy's `outcome`
 * is not the final word: a human or AI consumer still judges using both.
 * @public
 */
export interface PolicyResult {
  /** The policy's pass/fail/warn decision. */
  readonly outcome: PolicyOutcome
  /** Why the policy reached `outcome`, in enough detail to act on without rerunning anything. */
  readonly rationale: string
  /**
   * The next step, for a reader who has to act on `outcome`. Renderers print it after the
   * rationale, so the command is the last line a person sees and can copy. Absent by default:
   * leave it out when no single command or page helps.
   * @defaultValue `undefined`
   */
  readonly fix?: PolicyFix
  /**
   * Named whole numbers behind `outcome`, such as `{ verified: 40, rateLimited: 2 }`, so a tool reads them
   * without parsing `rationale`. Each name is lowerCamelCase of at most 64 characters, each value a whole number
   * from 0 to 2^53 - 1, and there are at most 32. The JSON verdict carries them verbatim. Absent by default.
   * @defaultValue `undefined`
   */
  readonly counts?: Readonly<Record<string, number>>
  /**
   * `true` when the check judged nothing, because it is turned off or does not apply here. Reports then show the
   * check as skipped instead of passed. It goes with `outcome: "pass"` only, so it never changes `Verdict.passed`,
   * and `rationale` says why the check was skipped. Absent by default.
   * @defaultValue `undefined`
   */
  readonly skipped?: true
}

/**
 * The next step a policy hands its reader. It holds a command, a link to the docs, or both. Each
 * is one line. `runPolicies` refuses any other shape.
 * @example
 * ```ts
 * import type { PolicyResult } from "repo-contract"
 *
 * const result: PolicyResult = {
 *   outcome: "fail",
 *   rationale: "src/a.ts:3:1 no-unused-vars: 'x' is assigned a value but never used.",
 *   fix: { command: "npx eslint . --fix", docs: "CONTRIBUTING.md#lint" },
 * }
 * ```
 * @public
 */
export interface PolicyFix {
  /**
   * A shell command that fixes the finding or starts the fix, such as `npx eslint . --fix`. Absent by default.
   * @defaultValue `undefined`
   */
  readonly command?: string
  /**
   * A link to the page that explains the finding and its fix. Absent by default.
   * @defaultValue `undefined`
   */
  readonly docs?: string
}

/**
 * A repository-owned decision about whether one check's evidence is
 * acceptable. It returns a `PolicyResult`, never a bare boolean or string.
 * So a policy can communicate more than pass/fail, even when the run is
 * otherwise acceptable (see `PolicyResult`/`PolicyOutcome`). It may be
 * synchronous or return a `Promise`. repo-contract stores and surfaces
 * `rationale` verbatim and does not interpret it. The package has no
 * opinion about what makes a check pass, fail, or warrant a `warn`.
 * @public
 */
export type Policy<TChecks extends CheckSchema = CheckSchema> = (
  ctx: PolicyContext<TChecks>,
) => PolicyResult | Promise<PolicyResult>

/**
 * One partially configured check. It says how to run the check and how (if at all) to interpret
 * its output. Its policy decides whether its evidence is acceptable.
 * @public
 */
export interface CheckDefinitionConfig {
  /**
   * The command to run. A `string` is tokenized into executable + arguments
   * without invoking a shell. Shell operators (`;`, `&`, `|`, backticks,
   * `$(`, `<`, `>`, newlines) are rejected with a configuration error, not
   * passed through as literal arguments. A string containing one almost
   * always means its author assumed a shell would interpret it. Glob characters (`*`, `?`, `~`,
   * `[`, `]`, `{`, `}`) are NOT rejected. They are common, legitimate literal argv content
   * (e.g. `eslint "src/**\/*.ts"`) that many CLI tools glob-expand internally. They carry no
   * shell-injection risk when no shell is invoked.
   * An array bypasses tokenization entirely and is used as argv verbatim.
   */
  readonly run: string | readonly string[]
  /**
   * Opt into shell execution instead of the safe argv-only default. This
   * applies when `true`, or when unset with `RepoContractConfig.shell: true`
   * as the run-wide default (see that field). `run` must then be a `string`.
   * It is passed to the platform shell as-is, via the supplied `Spawner`'s
   * `shell` option. Shell metacharacter rejection does not apply. See
   * SECURITY.md before enabling this.
   * @defaultValue `undefined` (the run's `shell`, which defaults to `false`)
   */
  readonly shell?: boolean
  /**
   * Working directory for the spawned process. Defaults to the current process's `cwd`.
   * @defaultValue the current process's working directory
   */
  readonly cwd?: string
  /**
   * Runs right before the command starts, such as to create the folder a tool writes its report into
   * (`createReportFolderStep` from `repo-contract/helpers`). It is given the check's `cwd`. When it throws or
   * rejects, the command does not start and the evidence is a `"spawn_error"` with that message. It does not run for
   * a check that is skipped or already aborted. `timeoutMs` counts from when the command starts. A check with a
   * `prepare` never shares its run through `dedupe`.
   * @defaultValue `undefined`
   */
  readonly prepare?: (context: { readonly cwd: string | undefined }) => void | Promise<void>
  /**
   * Additional environment variables for the spawned process, applied on top of (or, if `inheritEnv` is `false`, instead of) the inherited environment.
   * Defaults to `{}`: nothing added to the inherited environment.
   * @defaultValue `{}`
   */
  readonly env?: Readonly<Record<string, string>>
  /**
   * Whether the spawned process inherits `process.env`. Defaults to `true`: most check commands (npm scripts, locally-installed CLIs) need `PATH` and similar to resolve at all. Set to `false` for a minimal environment containing only `env` (plus whatever the OS itself always provides).
   * @defaultValue `true`
   */
  readonly inheritEnv?: boolean
  /**
   * Maximum time to let this check's process run before it is terminated and recorded with `status: "timed_out"`. No timeout by default.
   * @defaultValue `undefined` (no timeout)
   */
  readonly timeoutMs?: number
  /**
   * Request that stdout be parsed as this format. By default nothing is parsed: the consumer gets raw stdout/stderr only.
   * @defaultValue `undefined` (nothing is parsed)
   */
  readonly output?: {
    readonly format: OutputFormat
    /**
     * An optional Standard Schema validator: Zod, Valibot, ArkType, or any other
     * implementation of standardschema.dev. It runs once the requested `format` parse
     * itself succeeds. repo-contract never imports a schema library itself.
     * `StandardSchemaV1` is hand-vendored (see `src/standard-schema/types.ts`) as a
     * type-level contract only. So accepting a consumer's schema object adds no runtime or
     * dev dependency (see
     * specs/execution.md).
     *
     * A successful `~standard.validate()` result *replaces* the parsed value on
     * `CheckEvidence.output.value`, so a schema can transform its input, not only check it.
     * A failing result becomes an ordinary `ParsedOutputFailure`, the same shape as a
     * malformed-JSON parse failure. Both mean "this check's output isn't what was expected"
     * and are reported as data, never thrown (see `parseOutput`). `validate()` itself
     * throwing or rejecting is a different case: a bug in the supplied schema, not malformed
     * output. It surfaces as `StandardSchemaValidateThrewError` instead (see that error's doc
     * comment).
     *
     * As with every other format's `value`, `schema`'s inferred output type is *not* carried
     * to `CheckEvidence.output.value`'s declared type, which stays `unknown`. The reason is the
     * TypeScript inference limit for heterogeneous checks in one record, documented on
     * `CheckEvidence` above. A policy still narrows or casts `.value` itself, even though
     * `schema` shaped it at runtime.
     */
    readonly schema?: StandardSchemaV1
  }
  /**
   * A full scheduling barrier at this check's position in the `checks` object. It does not
   * spawn until every check declared *earlier* has reached a terminal status. Every check
   * declared *after* it waits for it in turn, so nothing overlaps it in either direction. When its turn
   * comes, only earlier-declared checks can be in flight, since later ones have not been reached.
   *
   * It is a scheduling primitive only. It suits a check whose tooling spawns concurrent workers
   * that would contend with the rest of the run for machine resources (e.g. Stryker's worker
   * pool). It needs no other check's evidence, only the machine to itself. So by itself it never
   * appears in a policy's `ctx.dependencies` or in a partial `options.checks` run's transitive
   * closure. An explicit `dependsOn` alongside it works as it would on any other check.
   *
   * Defaults to `false`: fully-parallel scheduling in declaration order. Two isolated checks always
   * run one after the other: the one declared second waits for the first, as it does for every
   * earlier check. See specs/execution.md.
   * @defaultValue `false`
   */
  readonly isolated?: boolean
  /**
   * Marks a check as costly enough to be worth skipping under fail-fast. That applies when the run
   * asked for fail-fast (`RunRepoContractOptions.failFast`) and an unmarked check has already
   * failed. A marked check that has not yet spawned then resolves to `status: "aborted"` evidence
   * with `skipReason: "fail-fast"` instead of running.
   * A check that is already running is never killed, and an `expensive` check failing never skips
   * anything. Skipping is decided when the check's turn comes, so to make it certain, declare the
   * expensive check after (or `dependsOn`) the cheap ones. Does nothing unless the run opts in to
   * fail-fast. Defaults to `false`.
   * @defaultValue `false`
   */
  readonly expensive?: boolean
  /** Decides whether this check's evidence is acceptable, once its process has finished running. */
  readonly policy: Policy
}

/**
 * One fully configured check. It says how to run the check and how (if at all) to interpret its
 * output. Its policy decides whether its evidence is acceptable.
 * @public
 */
export interface CheckDefinition extends CheckDefinitionConfig {
  /**
   * Other check ids (from this same `checks` record) that must reach a
   * terminal status (not necessarily a passing policy) before this
   * check's process is spawned. It orders execution only. repo-contract never
   * consults whether a dependency's *policy* passed to decide whether this
   * check spawns. That is for this check's command or policy to decide (see
   * `ctx.dependencies` on `PolicyContext`). Omit, or an empty array, for no dependencies: the
   * default, fully-parallel behavior. Validated before any process spawns.
   * Every named id must exist in `checks`, and a check cannot depend on itself.
   * Declaration order in the `checks` object doubles as the required
   * topological order. So every named id must be declared *earlier* than the
   * check that depends on it, and a forward reference throws
   * `DependencyDeclaredLaterError`. A cycle is impossible, since no
   * edge can point forward. See
   * specs/execution.md.
   */
  readonly dependsOn?: readonly string[]
}

/**
 * The full set of checks in a `RepoContractConfig`, keyed by check id.
 * @public
 */
export type CheckSchema = Record<string, CheckDefinition>

/**
 * The constraint `defineRepoContract` adds to `checks`: every `dependsOn` entry names a check id of
 * that same config. So a mistyped id fails to compile, and the compiler suggests the id it meant.
 * `validate-config.ts` checks the same thing at runtime, and also refuses a check that depends on
 * itself, for a config that reaches `runRepoContract` without `defineRepoContract`.
 *
 * It is keyed by any string, not mapped over the check ids, on purpose. A policy written
 * `({ result }) => ...` is typed only after TypeScript has inferred the checks. A mapped type over
 * `keyof T` made TypeScript settle the checks before that, as the general `CheckSchema`, and every
 * `dependsOn` id then failed to compile. That is also why a self-reference is refused at runtime,
 * not by this type. Every other setting keeps its `CheckDefinition` type.
 * @public
 */
export type ValidatedCheckSchema<T> = Readonly<
  Record<
    string,
    Omit<CheckDefinition, "dependsOn"> & { readonly dependsOn?: readonly (keyof T & string)[] }
  >
>

/**
 * Spawns a child process, given a resolved command, argv, and options. It is
 * modeled on `node:child_process`'s `spawn(command, args, options)`
 * signature. So both `node:child_process.spawn` and cross-spawn's exported
 * `spawn` are drop-in values with no adapter code (see
 * specs/capabilities.md).
 * repo-contract treats the supplied function as a trusted capability. It
 * calls it with a resolved command/argv/options and does not inspect, wrap,
 * or sanitize it. The spawned process's security properties are those of
 * the supplied function.
 * @public
 */
export type Spawner = (
  command: string,
  args: readonly string[],
  options: SpawnOptions,
) => ChildProcess

/**
 * Synchronously spawns a child process and waits for it to exit. It is modeled on
 * `node:child_process`'s `spawnSync(command, args, options)` signature, the same
 * drop-in-compatibility approach as `Spawner`. Only `RepoContractConfig.killProcessTree` uses it,
 * for Windows process-tree cleanup via `taskkill`. That cleanup runs from a signal-handling
 * context that cannot `await`, so it must be synchronous (see
 * specs/capabilities.md).
 * `node:child_process.spawnSync` and cross-spawn's exported `spawnSync` (`sync` in cross-spawn 7) are both valid, drop-in values.
 * @public
 */
export type SyncSpawner = (
  command: string,
  args: readonly string[],
  options: SpawnSyncOptions,
) => SpawnSyncReturns<Uint8Array | string>

/**
 * Top-level configuration passed to `defineRepoContract`/`runRepoContract`.
 * @public
 */
export interface RepoContractConfig<TChecks extends CheckSchema = CheckSchema> {
  /** Every check to run, keyed by check id. */
  readonly checks: TChecks
  /**
   * Maximum number of checks to execute concurrently. Must be a positive integer. Defaults to one check per available
   * core, fewer when total memory would not hold that many at `DEFAULT_CHECK_MEMORY_BYTES` each (`getDefaultConcurrency`).
   * Where the runtime refuses to report memory, as Deno does without `--allow-sys=systemMemoryInfo`, one per core.
   * @defaultValue `getDefaultConcurrency({ cores: os.availableParallelism(), memoryBytes: os.totalmem() })`
   */
  readonly concurrency?: number
  /**
   * Whether two checks with the same command and settings share one spawn and its evidence. Each check still runs
   * its own policy, and an isolated check never shares.
   * @defaultValue `false`
   */
  readonly dedupe?: boolean
  /**
   * The trusted capability repo-contract calls to spawn every check's
   * process: e.g. `child_process.spawn` (from `"node:child_process"`) or
   * cross-spawn's exported `spawn`. Required: repo-contract never imports a
   * process-spawning implementation itself (see specs/capabilities.md above `Spawner`).
   * `child_process.spawn` alone does not resolve Windows `.cmd`/`.bat`
   * shims (most npm-installed CLI tools on Windows) without `shell: true`.
   * Pass cross-spawn instead to resolve them without enabling shell
   * metacharacter interpretation. cross-spawn is a spawn implementation
   * choice, not a `shell: true` equivalent. See `shell` below.
   */
  readonly spawn: Spawner
  /**
   * The ambient environment repo-contract treats as inheritable by each
   * check whose `inheritEnv` is not `false` (the default). Typically
   * `process.env`, passed through by reference, never copied. So a consumer
   * that mutates `process.env` mid-run sees the change in later-spawned
   * checks, as if repo-contract had read `process.env` itself. Required: repo-contract never reads
   * `process.env` internally (see specs/capabilities.md above `Spawner`). Any read-only
   * record of names to values: `process.env` assigns with no cast, as does a plain object
   * such as a test's fixed environment.
   */
  readonly env: Readonly<Record<string, string | undefined>>
  /**
   * Global default for every check's `shell` when that check doesn't
   * set one itself (`check.shell ?? shell ?? false`). Defaults to `false`,
   * the safe argv-only mode: unrelated to which `spawn` is supplied; see
   * `spawn`'s doc comment for that distinction.
   * @defaultValue `false`
   */
  readonly shell?: boolean
  /**
   * The trusted capability repo-contract calls, on Windows only, to forcibly terminate a check's
   * entire process tree, not only its immediate process. It runs on a timeout, an aborted run, or
   * a host-process SIGINT/SIGTERM. Examples: `child_process.spawnSync` (from
   * `"node:child_process"`) or cross-spawn's exported `spawnSync` (`sync` in cross-spawn 7). It is optional, unlike `spawn`/`env`.
   * By default there is none, so Windows cleanup terminates only the check's immediate process, not any
   * subprocess it spawned. That is correct for the common case. But a check that spawns its
   * descendants (e.g. `npm test` spawning the test runner) may leave them running. POSIX cleanup
   * never needs this: `process.kill(-pid, signal)` reaches the whole process group with no spawn.
   * See specs/capabilities.md.
   * @defaultValue `undefined`
   */
  readonly killProcessTree?: SyncSpawner
  /**
   * Hides secrets from evidence and verdicts. A secret is the value of a variable whose name `names`
   * accepts, in the environment of any check in the run, or a value in `values`. Before a check's evidence
   * is kept, each secret becomes `[redacted]` in its command, arguments, stdout, stderr and spawn error.
   * Each policy's rationale and fix, and an error or string a policy throws, are hidden the same way. Policies, the `onEvidence` and `onVerdict`
   * hooks, logs and `serializeRun` see only the hidden form. A value shorter than eight characters is left
   * as is, and a report file a check writes to disk is not read. Defaults to `{}`: secret-named variables are hidden, as
   * `getIsSecretEnvName` picks them. `false` keeps output exactly as printed.
   * @defaultValue `{}`
   */
  readonly redact?: RedactSettings | false
}

/**
 * Which values a run hides from evidence. See `RepoContractConfig.redact`.
 * @example
 * ```ts
 * import { getIsSecretEnvName } from "repo-contract"
 * import type { RedactSettings } from "repo-contract"
 *
 * const redact: RedactSettings = {
 *   getIsSecretName: (name) => getIsSecretEnvName(name) || name.startsWith("VAULT_"),
 *   values: ["a-token-read-from-a-file"],
 * }
 * ```
 * @public
 */
export interface RedactSettings {
  /**
   * Tells whether a variable's name marks its value as a secret. Defaults to `getIsSecretEnvName`. A function given
   * here replaces it; call `getIsSecretEnvName` inside to extend it.
   * @defaultValue `getIsSecretEnvName`
   */
  readonly getIsSecretName?: (name: string) => boolean
  /**
   * Further values to hide, such as a token a check reads from a file. None by default.
   * @defaultValue `[]`
   */
  readonly values?: readonly string[]
  /**
   * Also hide the lower and upper case hex form of each secret's bytes, for tools that print a key as hex.
   * @defaultValue `false`
   */
  readonly hex?: boolean
  /**
   * Also hide email addresses in evidence, such as commit authors a tool prints, as `[redacted-email]`.
   * Evidence may otherwise hold personal data a tool prints; the app chooses how long to keep it.
   * @defaultValue `false`
   */
  readonly emails?: boolean
}

/**
 * Optional per-run controls for `runRepoContract`.
 * @public
 */
export interface RunRepoContractOptions {
  /**
   * Abort the entire run. Checks already in flight are terminated; checks not yet started never spawn. Every configured check still receives a well-formed evidence entry (`status: "aborted"`) and still has its policy invoked.
   * None by default, so nothing outside the run can abort it.
   * @defaultValue `undefined`
   */
  readonly signal?: AbortSignal
  /**
   * Restrict this run to only these check ids (and whatever they `dependsOn`, transitively). By default every configured check runs.
   * @defaultValue `undefined` (every check)
   */
  readonly checks?: string[]
  /**
   * Opt in to fail-fast. Once a check that is not `expensive` has failed (it did not finish, or its
   * process exited non-zero), no further `expensive` check runs. Each one that has not spawned yet
   * is recorded as `status: "aborted"` with `skipReason: "fail-fast"`. Off by default, so a run
   * reports every problem. A skipped check still gets evidence and a policy invocation, and is
   * never a pass.
   * @defaultValue `false`
   */
  readonly failFast?: boolean
  /**
   * Called once for each check as soon as it has reached a terminal state. Other checks may still
   * be running, and no policy has run yet. Use it for progress output, or to write a check's raw
   * output somewhere durable while the run is still going. Its return value is ignored. A hook
   * that throws is ignored too, as is an `async` hook whose promise rejects. An `async` hook is
   * not waited for. Reporting can never change what a run does. The hook gets its own top-level
   * copy of the evidence; the nested values are shared and read-only.
   * None by default.
   * @defaultValue `undefined`
   */
  readonly onEvidence?: (checkId: string, evidence: CheckEvidence) => void | Promise<void>
  /**
   * Called once for each check as soon as its policy has returned a valid result, with that
   * check's `PolicyResult`. Policies run after every check's evidence is assembled. So this fires
   * once the checks have all finished, in the order the policies settle, not declaration order. A
   * policy that throws is reported through the run's usual error, never through this hook. Its
   * return value is ignored. A hook that throws, or an `async` one that rejects, is ignored too.
   * Reporting can never change what a run does. The hook gets its own copy of the result.
   * None by default.
   * @defaultValue `undefined`
   */
  readonly onVerdict?: (checkId: string, result: PolicyResult) => void | Promise<void>
}

/**
 * Versioned, immutable aggregate result of evaluating every configured
 * check's policy against its evidence: each check's `PolicyResult`,
 * verbatim, keyed by check id. `passed` is `true` only if every check's
 * `outcome` is `"pass"` or `"warn"`. `"fail"` is the only outcome that
 * fails the run. One failing check never collapses into a single generic
 * message; every check remains individually inspectable under `checks`.
 * Versioned independently of `Evidence` (see `VERSIONING.md`'s
 * schema-versioning policy). `version: 2` reflects `checks[id]` changing
 * shape from `{ passed, reason? }` to a full `PolicyResult`
 * (`{ outcome, rationale }`); see specs/execution.md.
 * @public
 */
export interface Verdict<TChecks extends CheckSchema = CheckSchema> {
  /** Schema version of this shape; see `VERSIONING.md`. */
  readonly version: 2
  /** `true` only if every check's `outcome` is `"pass"` or `"warn"`. */
  readonly passed: boolean
  /** Each configured check's `PolicyResult`, verbatim, keyed by check id. */
  readonly checks: { readonly [K in keyof TChecks]: PolicyResult }
}
