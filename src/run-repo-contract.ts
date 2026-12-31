import * as os from "node:os"
import { ownConfig, ownFields } from "./parsing/own-fields.js"
import { machineConcurrency } from "./execution/default-concurrency.js"
import { validateRepoContractConfig } from "./config/validate-config.js"
import { buildEvidence } from "./evidence/build-evidence.js"
import { mergeSecrets, secretsFor } from "./execution/redact.js"
import { buildEnv } from "./execution/spawn-check.js"
import type { ExecutionCapability } from "./execution/spawn-check.js"
import { runChecks } from "./execution/run-checks.js"
import { unfinishedChecks } from "./execution/unfinished-checks.js"
import { runPolicies } from "./policy/run-policies.js"
import type {
  CheckSchema,
  Evidence,
  RedactSettings,
  RepoContractConfig,
  RunRepoContractOptions,
  Verdict,
} from "./types.js"

/**
 * A verdict, plus the checks that did not finish when the run was interrupted. `unfinished` is
 * present, and `passed` is `false`, only when an abort signal or a host SIGINT or SIGTERM stopped
 * at least one check.
 */
export type RunVerdict<TChecks extends CheckSchema> = Verdict<TChecks> & {
  /** The ids of the checks the interruption stopped, in declaration order. */
  readonly unfinished?: readonly string[]
}

/**
 * Runs every configured check, then every check's policy against the complete evidence, and
 * returns the evidence and the aggregated verdict. A check's output is parsed when it asks for
 * that. It never calls `process.exit()`: the caller decides what to do with `verdict.passed`.
 *
 * Structural configuration problems throw synchronously before any process
 * spawns. Anything only discoverable by attempting execution (a missing
 * binary, a bad `cwd`) becomes evidence on that check (`status:
 * "spawn_error"`), never a throw. A policy function throwing or rejecting
 * rejects this function's returned promise (`PolicyThrewError`, or an
 * `AggregateError` of them if more than one policy failed this way). That
 * differs from a policy that ran and returned a failing `PolicyResult`. See
 * `src/errors.ts` for the full distinction.
 *
 * Execution and policy evaluation are strictly phased. Every check finishes
 * running, and every check's evidence is fully assembled, before any policy
 * is invoked (see specs/architecture.md). A policy can safely read
 * `ctx.evidence` for any sibling check's result.
 *
 * Deliberately not declared `async`: validation runs and can throw before this function returns
 * anything at all. So a config problem is a synchronous exception to the caller (as
 * documented above and on `InvalidRepoContractConfigError`/`InvalidCheckConfigError`/
 * `DependencyDeclaredLaterError`). An `async function`'s body runs to its first `await` still
 * inside the caller's call stack. But the language converts any throw before that point into a
 * rejected `Promise`, never a synchronous exception. This synchronous wrapper validates, and the
 * `async` function below does the rest. That split keeps the documented synchronous-throw
 * guarantee true.
 * @param config - the repo-contract configuration to run: its checks, concurrency, and their policies
 * @param options - run options; `options.checks` restricts execution to specific check ids, `options.signal` allows cancelling the run
 * @returns the assembled `evidence` for every check together with the aggregated `verdict`. An interrupted run's verdict has `passed: false` and `unfinished`, the ids of the checks that did not finish.
 * @example
 * ```ts
 * import { spawn } from "node:child_process"
 * import { defineRepoContract, runRepoContract } from "repo-contract"
 * import { createTypecheckCheck } from "repo-contract/presets"
 *
 * const config = defineRepoContract({ spawn, env: process.env, checks: { typecheck: createTypecheckCheck() } })
 * const { verdict } = await runRepoContract(config, { failFast: true })
 * console.log(verdict.checks.typecheck.outcome, verdict.checks.typecheck.rationale)
 * process.exitCode = verdict.passed ? 0 : 1
 * ```
 * @public
 */
export function runRepoContract<const TChecks extends CheckSchema>(
  config: RepoContractConfig<TChecks>,
  options?: RunRepoContractOptions,
): Promise<{ evidence: Evidence<TChecks>; verdict: RunVerdict<TChecks> }> {
  // Own fields only, so a field another library put on Object.prototype (a `shell`, a `cwd`) never reads as config.
  // The validator and the run both see this copy.
  const own = ownConfig(config)
  validateRepoContractConfig(own)
  return runRepoContractAfterValidation(own, ownFields(options))
}

/**
 * The rest of `runRepoContract`'s work, once its config has been validated. That function's doc
 * comment says why validation lives in a separate, non-`async` wrapper.
 * @param config - the already-validated repo-contract configuration to run.
 * @param options - run options; see `runRepoContract`.
 * @returns the assembled `evidence` for every check together with the aggregated `verdict`
 */
async function runRepoContractAfterValidation<const TChecks extends CheckSchema>(
  config: RepoContractConfig<TChecks>,
  options: RunRepoContractOptions | undefined,
): Promise<{ evidence: Evidence<TChecks>; verdict: RunVerdict<TChecks> }> {
  // An explicit `config.concurrency` (a positive integer, already validated) wins. Otherwise one check runs per
  // available core, and fewer when memory would not hold that many at DEFAULT_CHECK_MEMORY_BYTES each. Total memory,
  // not free memory: macOS counts its file cache as used, so its free figure would hold most runs to one check.
  // Under Deno without --allow-sys=systemMemoryInfo memory is left out, and one check runs per core.
  const concurrency = config.concurrency ?? machineConcurrency(os)
  const startedAt = new Date()

  // Resolved once, here, and threaded through by reference. `env` must not be
  // copied, because a live `process.env` reference needs to stay live (see
  // ExecutionCapability's doc comment).
  const redact = readRedactSettings(config)
  const execution: ExecutionCapability = {
    spawn: config.spawn,
    killProcessTree: config.killProcessTree,
    env: config.env,
    shell: config.shell ?? false,
    secrets: runSecrets(config, redact),
    dedupe: config.dedupe === true,
    redactEmails: redact?.emails === true,
  }

  const results = await runChecks(config.checks, concurrency, execution, options)
  const completedAt = new Date()

  const { evidence, entries } = await buildEvidence(results, startedAt, completedAt)
  const verdict = await runPolicies(entries, evidence, options?.onVerdict, execution.secrets)

  const unfinished = unfinishedChecks(results)
  // A run that stopped part way cannot pass, whatever the policies said of the checks that ran.
  const reported = unfinished.length === 0 ? verdict : { ...verdict, passed: false, unfinished }

  return { evidence, verdict: reported } as {
    evidence: Evidence<TChecks>
    verdict: RunVerdict<TChecks>
  }
}

/**
 * The run's redaction settings: none with `redact: false`, the defaults when `redact` is left out.
 * @param config - the validated config.
 * @returns the settings, or `undefined` when redaction is off.
 */
function readRedactSettings(config: RepoContractConfig): RedactSettings | undefined {
  return config.redact === false ? undefined : (config.redact ?? {})
}

/**
 * Every value the run hides: each secret any configured check is given, and `redact.values`. One list for the
 * whole run, so a secret one check holds is hidden where another check, or a policy, prints it too.
 * @param config - the validated config.
 * @param settings - the run's redaction settings, from {@link readRedactSettings}.
 * @returns the values, longest first; none when redaction is off.
 */
function runSecrets(
  config: RepoContractConfig,
  settings: RedactSettings | undefined,
): readonly string[] {
  if (settings === undefined) return []
  return mergeSecrets(
    Object.values(config.checks).map((check) => secretsFor(buildEnv(check, config.env), settings)),
    { hex: settings.hex === true },
  )
}
