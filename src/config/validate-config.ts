import {
  DependencyDeclaredLaterError,
  InvalidCheckConfigError,
  InvalidRepoContractConfigError,
} from "../errors.js"
import type { OutputFormat, RepoContractConfig } from "../types.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { tokenizeRunString } from "./tokenize-command.js"

const OUTPUT_FORMATS: readonly OutputFormat[] = ["json", "text"]

/** The names `Object.prototype` defines, listed here so a polluted prototype cannot add to or hide from the list. */
const OBJECT_MEMBERS: ReadonlySet<string> = new Set([
  "__proto__",
  "__defineGetter__",
  "__defineSetter__",
  "__lookupGetter__",
  "__lookupSetter__",
  "constructor",
  "hasOwnProperty",
  "isPrototypeOf",
  "propertyIsEnumerable",
  "toLocaleString",
  "toString",
  "valueOf",
])

/**
 * Validates a `RepoContractConfig` structurally and throws before any
 * process spawns. A config with zero checks is valid: an empty `checks`
 * object vacuously satisfies "every check passed". Everything else here is
 * a structural problem. Runtime checks test field types instead of trusting
 * the compile-time type. A config can arrive from plain JavaScript or as a
 * widened or cast value.
 * @param config - the config to validate; throws if structurally invalid.
 */
export function validateRepoContractConfig(config: RepoContractConfig): void {
  // Typed as `unknown` at this internal boundary (not the declared
  // `RepoContractConfig` parameter type) deliberately. This function's
  // whole purpose is verifying something whose actual runtime shape isn't
  // trusted (plain JavaScript callers, a widened or cast value). Narrowing
  // from `unknown` keeps every check below meaningful, rather than flagged
  // as redundant against a type that's assumed valid.
  const untrusted: unknown = config

  if (!getIsObject(untrusted)) {
    throw new InvalidRepoContractConfigError("config must be an object.")
  }

  const { checks, concurrency, spawn, env, shell, killProcessTree, redact, dedupe } = untrusted

  if (!getIsObject(checks) || Array.isArray(checks)) {
    throw new InvalidRepoContractConfigError(
      "checks must be an object mapping check id to check definition.",
    )
  }

  if (concurrency !== undefined) {
    // `Number.isInteger` is false for every non-number, so `Number()` below only reads an integer, unchanged.
    if (!Number.isInteger(concurrency) || Number(concurrency) < 1) {
      throw new InvalidRepoContractConfigError(
        "concurrency must be a positive integer when provided.",
      )
    }
  }

  // The package never imports a process-spawning implementation itself (see
  // specs/capabilities.md).
  // So `spawn` is a required, consumer-supplied capability, not an optional
  // field with an internal fallback. Its absence is a config error, the same
  // as any other missing required field.
  if (typeof spawn !== "function") {
    throw new InvalidRepoContractConfigError("spawn must be a function.")
  }

  // Same reason as `spawn` above, for `process.env`. `env` is required, not defaulted to `{}`
  // internally: a silent empty environment would break `PATH` resolution for most check
  // commands. Its validation lives in a separate function, like validateEnv's per-check
  // counterpart below. That keeps this function's complexity flat however much one field's
  // validation needs.
  validateConfigEnv(env)

  if (shell !== undefined && typeof shell !== "boolean") {
    throw new InvalidRepoContractConfigError("shell must be a boolean when provided.")
  }
  const globalShell = shell === true
  if (dedupe !== undefined && typeof dedupe !== "boolean") {
    throw new InvalidRepoContractConfigError("dedupe must be a boolean when provided.")
  }

  // Optional, unlike spawn/env: omitting it is a documented choice. Windows then kills only a
  // timed-out or aborted check's immediate process, not its descendant tree. See
  // killProcessTree's doc comment on RepoContractConfig.
  if (killProcessTree !== undefined && typeof killProcessTree !== "function") {
    throw new InvalidRepoContractConfigError("killProcessTree must be a function when provided.")
  }

  validateRedact(redact)

  // Each check is validated in key order, and its parsed `dependsOn` kept for the graph, which enumerates in the same
  // order as `checks`. A check id naming an Object.prototype member is refused before it can reach the graph.
  const graph = Object.fromEntries(
    Object.entries(checks).map(([checkId, check]) => [
      checkId,
      validateCheckDefinition(checkId, check, globalShell),
    ]),
  )
  validateDependencyGraph(graph)
}

/**
 * Validates that `env` (`RepoContractConfig.env`, required) maps every key to a string or
 * `undefined`, as its type `Readonly<Record<string, string | undefined>>` allows. `validateEnv` below differs: it validates the
 * per-check `env` field against a stricter string-only `Record<string, string>`.
 * `undefined` is accepted here because `buildEnv` filters it out. It is a legitimate value, not
 * a type escape hatch.
 * @param env - the config's raw `env` field to validate.
 */
function validateConfigEnv(env: unknown): void {
  if (!getIsObject(env) || Array.isArray(env)) {
    throw new InvalidRepoContractConfigError(
      "env must be an object mapping variable name to value.",
    )
  }
  for (const [key, value] of Object.entries(env)) {
    if (typeof value !== "string" && value !== undefined) {
      throw new InvalidRepoContractConfigError(`env["${key}"] must be a string or undefined.`)
    }
  }
}

/**
 * Orchestrates one check's field-level validators. It is a flat
 * sequence of calls with no branching. Each field's validation logic
 * (and its complexity) lives in a separate small function below. So
 * this function's cyclomatic complexity (and CRAP score) stays low
 * however many fields there are to check.
 * @param checkId - identifies which check is being validated, used in thrown error messages.
 * @param check - the check definition to validate.
 * @param globalShell - the run-wide `shell` default (`config.shell ?? false`, already validated), used when this check doesn't set its `shell`.
 * @returns the check's validated `dependsOn`, for the dependency graph.
 */
function validateCheckDefinition(
  checkId: string,
  check: unknown,
  globalShell: boolean,
): { dependsOn: readonly string[] | undefined } {
  // An integer-like key ("0", "42", ...) is enumerated by `Object.keys` in
  // ascending numeric order ahead of every other key, regardless of insertion
  // order. So `validateDependencyGraph`'s `ids`/`indexById` (and the runtime
  // scheduler) would see a different order than the source declares. That
  // silently breaks the "declaration order is the required topological order" contract.
  if (/^(?:0|[1-9]\d*)$/.test(checkId)) {
    throw new InvalidCheckConfigError(
      checkId,
      "check id must not be an integer-like string. JavaScript would reorder it ahead of every " +
        "other key and break the declaration-order-is-topological-order contract.",
    )
  }

  // Evidence and verdicts are records keyed by check id, so "__proto__" would set a prototype and "toString" would
  // shadow a method code may call. Such an id is refused, as `--checks toString` already finds no check.
  if (OBJECT_MEMBERS.has(checkId)) {
    throw new InvalidCheckConfigError(
      checkId,
      "check id must not name a member of Object.prototype, such as toString or __proto__. Rename the check.",
    )
  }

  if (!getIsObject(check)) {
    throw new InvalidCheckConfigError(checkId, "check definition must be an object.")
  }

  const fields = check
  const usesShell = validateShell(checkId, fields.shell, globalShell)
  validateRun(checkId, fields.run, usesShell)
  validateCwd(checkId, fields.cwd)
  validatePrepare(checkId, fields.prepare)
  validateEnv(checkId, fields.env)
  validateInheritEnv(checkId, fields.inheritEnv)
  validateTimeoutMs(checkId, fields.timeoutMs)
  validateOutput(checkId, fields.output)
  const dependsOn = validateDependsOn(checkId, fields.dependsOn)
  validateIsolated(checkId, fields.isolated)
  validateExpensive(checkId, fields.expensive)
  validatePolicy(checkId, fields.policy)
  return { dependsOn }
}

/**
 * Returns this check's effective shell mode (`check.shell ?? globalShell`), having already
 * validated `shell`'s type.
 * @param checkId - identifies which check is being validated, used in thrown error messages.
 * @param shell - the check's raw `shell` field to validate.
 * @param globalShell - the run-wide `shell` default, used when this check's `shell` is omitted.
 * @returns this check's effective shell mode: `shell` itself when set, `globalShell` otherwise.
 */
function validateShell(checkId: string, shell: unknown, globalShell: boolean): boolean {
  if (shell !== undefined && typeof shell !== "boolean") {
    throw new InvalidCheckConfigError(checkId, "shell must be a boolean when provided.")
  }
  return typeof shell === "boolean" ? shell : globalShell
}

/**
 * Validates that `run` is a string or an array of strings, then delegates to the matching shape-specific validator.
 * @param checkId - identifies which check is being validated, used in thrown error messages.
 * @param run - the check's raw `run` field to validate.
 * @param usesShell - whether `shell: true` was set, from `validateShell`.
 */
function validateRun(checkId: string, run: unknown, usesShell: boolean): void {
  if (typeof run !== "string" && !Array.isArray(run)) {
    throw new InvalidCheckConfigError(checkId, "run must be a string or an array of strings.")
  }
  if (typeof run === "string") {
    validateStringRun(checkId, run, usesShell)
  } else {
    const items: readonly unknown[] = run
    validateArrayRun(checkId, items, usesShell)
  }
}

/**
 * Validates a string-form `run`. Without a shell, it tokenizes `run` to reject unquoted shell
 * operators. With a shell, it rejects an empty or whitespace-only string.
 * @param checkId - identifies which check is being validated, used in thrown error messages.
 * @param run - the check's raw `run` string to validate.
 * @param usesShell - whether `shell: true` was set, from `validateShell`.
 */
function validateStringRun(checkId: string, run: string, usesShell: boolean): void {
  if (!usesShell) {
    // Tokenized here to throw on an empty string or an unquoted shell operator. Spawn time
    // recomputes the tokens, since tokenization is cheap and pure. The first token is also checked
    // for emptiness: `run: "''"` / `run: "'  ' build"` tokenizes to a non-empty array whose
    // executable is `""`. That would otherwise fail later as an opaque spawn error, not as a
    // synchronous config error like every other structurally-broken `run`.
    // `tokenizeRunString` throws on any input that would produce no tokens, so there is always a first one.
    const [executable] = tokenizeRunString(run, checkId)
    if (String(executable).trim() === "") {
      throw new InvalidCheckConfigError(
        checkId,
        "run string's first token (the executable) is empty or contains only whitespace.",
      )
    }
    return
  }
  if (run.trim().length === 0) {
    throw new InvalidCheckConfigError(checkId, "run string is empty or contains only whitespace.")
  }
}

/**
 * Validates an array-form `run`. With a shell it is rejected, because array args can't express
 * shell operators. Without one, it must be a non-empty array of strings.
 * @param checkId - identifies which check is being validated, used in thrown error messages.
 * @param items - the check's raw `run` array to validate.
 * @param usesShell - whether `shell: true` was set, from `validateShell`.
 */
function validateArrayRun(checkId: string, items: readonly unknown[], usesShell: boolean): void {
  if (usesShell) {
    throw new InvalidCheckConfigError(
      checkId,
      "shell: true requires run to be a string. An array of arguments is individually " +
        "escaped for the shell and cannot express shell operators like pipes or redirects, " +
        "so combining the two forms would silently do nothing useful.",
    )
  }
  if (items.length === 0) {
    throw new InvalidCheckConfigError(checkId, "run array must not be empty.")
  }
  if (!items.every((item): item is string => typeof item === "string")) {
    throw new InvalidCheckConfigError(checkId, "run array must contain only strings.")
  }
  // The first element is the executable. An empty or whitespace-only value there would fail
  // later as an opaque spawn error. Rejecting it here matches every other structurally-broken
  // `run`.
  const [executable] = items
  if (String(executable).trim() === "") {
    throw new InvalidCheckConfigError(
      checkId,
      "run array's first element (the executable) is empty or contains only whitespace.",
    )
  }
}

/**
 * Validates that `cwd`, if provided, is a string.
 * @param checkId - identifies which check is being validated, used in thrown error messages.
 * @param cwd - the check's raw `cwd` field to validate.
 */
function validateCwd(checkId: string, cwd: unknown): void {
  if (cwd !== undefined && typeof cwd !== "string") {
    throw new InvalidCheckConfigError(checkId, "cwd must be a string when provided.")
  }
}

/**
 * Validates that `prepare`, if provided, is a function.
 * @param checkId - identifies which check is being validated, used in thrown error messages.
 * @param prepare - the check's raw `prepare` field to validate.
 */
function validatePrepare(checkId: string, prepare: unknown): void {
  if (prepare !== undefined && typeof prepare !== "function") {
    throw new InvalidCheckConfigError(checkId, "prepare must be a function when provided.")
  }
}

/**
 * Validates that `env`, if provided, is an object mapping names to string values.
 * @param checkId - identifies which check is being validated, used in thrown error messages.
 * @param env - the check's raw `env` field to validate.
 */
function validateEnv(checkId: string, env: unknown): void {
  if (env === undefined) return
  if (env === null || typeof env !== "object" || Array.isArray(env)) {
    throw new InvalidCheckConfigError(
      checkId,
      "env must be an object mapping name to value when provided.",
    )
  }
  for (const [key, value] of Object.entries(env)) {
    if (typeof value !== "string") {
      throw new InvalidCheckConfigError(checkId, `env["${key}"] must be a string.`)
    }
  }
}

/**
 * Validates that `inheritEnv`, if provided, is a boolean.
 * @param checkId - identifies which check is being validated, used in thrown error messages.
 * @param inheritEnv - the check's raw `inheritEnv` field to validate.
 */
function validateInheritEnv(checkId: string, inheritEnv: unknown): void {
  if (inheritEnv !== undefined && typeof inheritEnv !== "boolean") {
    throw new InvalidCheckConfigError(checkId, "inheritEnv must be a boolean when provided.")
  }
}

/**
 * Validates that `timeoutMs`, if provided, is a positive finite number.
 * @param checkId - identifies which check is being validated, used in thrown error messages.
 * @param timeoutMs - the check's raw `timeoutMs` field to validate.
 */
function validateTimeoutMs(checkId: string, timeoutMs: unknown): void {
  if (timeoutMs === undefined) return
  // `Number.isFinite` is false for every non-number, so `Number()` below only reads a finite number, unchanged.
  if (!Number.isFinite(timeoutMs) || Number(timeoutMs) <= 0) {
    throw new InvalidCheckConfigError(checkId, "timeoutMs must be a positive number when provided.")
  }
}

/**
 * Validates that `output`, if provided, is an object whose `format` is one of the supported `OUTPUT_FORMATS`.
 * @param checkId - identifies which check is being validated, used in thrown error messages.
 * @param output - the check's raw `output` field to validate.
 */
function validateOutput(checkId: string, output: unknown): void {
  if (output === undefined) return
  if (!getIsObject(output)) {
    throw new InvalidCheckConfigError(checkId, "output must be an object when provided.")
  }
  const { format, schema } = output
  // Compared strictly, so a non-string `format` never matches an entry of `OUTPUT_FORMATS`.
  if (!OUTPUT_FORMATS.some((known) => known === format)) {
    throw new InvalidCheckConfigError(
      checkId,
      `output.format must be one of ${OUTPUT_FORMATS.map((f) => `"${f}"`).join(", ")}.`,
    )
  }
  validateOutputSchema(checkId, schema)
}

/**
 * Validates that `schema`, when provided, is at least *plausibly* a `StandardSchemaV1`-conforming
 * object (standardschema.dev). It checks only the three fields every
 * `StandardSchemaV1.Props` object must have (`version`, `vendor`, `validate`). `schema` is an
 * opaque, consumer-supplied object. The rest of its shape (e.g. the optional `types` field) is
 * outside the contract this function enforces. It never calls `validate`: that happens only once
 * a check's stdout parses (see `parseOutput`). This function's job is structural, not
 * behavioral.
 *
 * Accepts a callable `schema` (`typeof schema === "function"`), not only a plain object. ArkType's
 * `Type` values are callable functions with `"~standard"` attached as a property. They are as
 * valid a Standard Schema value as a plain object (e.g. Zod's): `["~standard"]` property access
 * works the same on either. Rejecting callable schemas would reject a popular Standard Schema
 * implementation.
 * @param checkId - identifies which check is being validated, used in thrown error messages.
 * @param schema - the check's raw `output.schema` field to validate.
 */
function validateOutputSchema(checkId: string, schema: unknown): void {
  if (schema === undefined) return
  // An array is an object here; it has no "~standard" property, so the check below rejects it.
  if (!getIsObject(schema) && typeof schema !== "function") {
    throw new InvalidCheckConfigError(
      checkId,
      "output.schema must be a Standard Schema-compliant object or function when provided (see standardschema.dev).",
    )
  }

  // `schema` is an object or a function here; both carry "~standard" as a property.
  const standard: unknown = Reflect.get(schema, "~standard")
  if (!getIsObject(standard)) {
    throw new InvalidCheckConfigError(
      checkId,
      'output.schema must have a "~standard" property (see standardschema.dev).',
    )
  }

  const { version, vendor, validate } = standard
  if (version !== 1) {
    throw new InvalidCheckConfigError(checkId, 'output.schema["~standard"].version must be 1.')
  }
  if (typeof vendor !== "string") {
    throw new InvalidCheckConfigError(
      checkId,
      'output.schema["~standard"].vendor must be a string.',
    )
  }
  if (typeof validate !== "function") {
    throw new InvalidCheckConfigError(
      checkId,
      'output.schema["~standard"].validate must be a function.',
    )
  }
}

/**
 * Validates that `policy` is a function.
 * @param checkId - identifies which check is being validated, used in thrown error messages.
 * @param policy - the check's raw `policy` field to validate.
 */
function validatePolicy(checkId: string, policy: unknown): void {
  if (typeof policy !== "function") {
    throw new InvalidCheckConfigError(checkId, "policy must be a function.")
  }
}

/**
 * Validates this check's `dependsOn` shape (array of strings) and self-dependency. Both need
 * nothing beyond this one check's id and field. Self-dependency is a one-node cycle, caught here
 * and not in `validateDependencyGraph` below. Here it needs no other check's data and gives a
 * clearer message. It also fails in this per-check pass instead of a second one.
 * @param checkId - identifies which check is being validated, used in thrown error messages and to detect self-dependency.
 * @param dependsOn - the check's raw `dependsOn` field to validate.
 * @returns the validated list, or `undefined` when the check has none.
 */
function validateDependsOn(checkId: string, dependsOn: unknown): readonly string[] | undefined {
  if (dependsOn === undefined) return undefined
  if (!Array.isArray(dependsOn) || !dependsOn.every((id): id is string => typeof id === "string")) {
    throw new InvalidCheckConfigError(
      checkId,
      "dependsOn must be an array of check ids (strings) when provided.",
    )
  }
  if (dependsOn.includes(checkId)) {
    throw new InvalidCheckConfigError(checkId, "dependsOn must not include the check's own id.")
  }
  return dependsOn
}

/**
 * Validates that `isolated`, if provided, is a boolean.
 * @param checkId - identifies which check is being validated, used in thrown error messages.
 * @param isolated - the check's raw `isolated` field to validate.
 */
function validateIsolated(checkId: string, isolated: unknown): void {
  if (isolated !== undefined && typeof isolated !== "boolean") {
    throw new InvalidCheckConfigError(checkId, "isolated must be a boolean when provided.")
  }
}

/**
 * Validates that `expensive`, if provided, is a boolean.
 * @param checkId - identifies which check is being validated, used in thrown error messages.
 * @param expensive - the check's raw `expensive` field to validate.
 */
function validateExpensive(checkId: string, expensive: unknown): void {
  if (expensive !== undefined && typeof expensive !== "boolean") {
    throw new InvalidCheckConfigError(checkId, "expensive must be a boolean when provided.")
  }
}

/**
 * Whole-graph properties that can't be checked one check at a time. It runs once, after
 * `validateDependsOn` has validated every check's `dependsOn` shape. So it walks every
 * `dependsOn` array without re-checking its shape.
 *
 * Declaration order in the `checks` object doubles as the required topological order (see
 * `CheckDefinition.dependsOn`'s doc comment). Every `dependsOn` id must name a check declared
 * earlier* than the check declaring it. This one backward-reference check catches unknown ids
 * and cycles alike: no cycle can exist when every edge points backward. `isolated` needs no edge
 * computation here. Its implied positional edges (see `run-checks.ts`'s `dependencyIndexesFor`)
 * point backward to earlier-declared checks, or are pointed at by later-declared ones. So they
 * cannot introduce a cycle either.
 * @param checks - the full check map, keyed by check id, in declaration order.
 */
export function validateDependencyGraph(
  checks: Record<string, { dependsOn?: readonly string[] }>,
): void {
  const entries = Object.entries(checks)
  const indexById = new Map(entries.map(([id], index) => [id, index]))

  for (const [index, [id, check]] of entries.entries()) {
    for (const depId of check.dependsOn ?? []) {
      const depIndex = indexById.get(depId)
      if (depIndex === undefined) {
        throw new InvalidCheckConfigError(id, `dependsOn references unknown check id "${depId}".`)
      }
      if (depIndex >= index) {
        throw new DependencyDeclaredLaterError(id, depId)
      }
    }
  }
}

/**
 * Validates `RepoContractConfig.redact`: absent, `false`, or settings whose `getIsSecretName` is a function and whose
 * `values` is an array of strings.
 * @param redact - the config's raw `redact` field.
 */
function validateRedact(redact: unknown): void {
  if (redact === undefined || redact === false) return
  if (!getIsObject(redact) || Array.isArray(redact)) {
    const kind = Array.isArray(redact) ? "array" : redact === true ? "true" : typeof redact
    throw new InvalidRepoContractConfigError(
      `redact must be false or an object with getIsSecretName and values, got ${kind}.`,
    )
  }
  const { getIsSecretName, values, hex, emails } = redact
  if (getIsSecretName !== undefined && typeof getIsSecretName !== "function") {
    throw new InvalidRepoContractConfigError(
      "redact.getIsSecretName must be a function that takes a variable name and returns true for a secret.",
    )
  }
  if (
    values !== undefined &&
    (!Array.isArray(values) || values.some((value) => typeof value !== "string"))
  ) {
    throw new InvalidRepoContractConfigError("redact.values must be an array of strings.")
  }
  for (const [name, value] of [
    ["hex", hex],
    ["emails", emails],
  ] as const) {
    if (value !== undefined && typeof value !== "boolean") {
      throw new InvalidRepoContractConfigError(
        `redact.${name} must be true or false, got ${typeof value}.`,
      )
    }
  }
}
