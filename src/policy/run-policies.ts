import type { ParsedCheckEntry } from "../evidence/build-evidence.js"
import { redactResult, redactThrown } from "../execution/redact.js"
import { notify } from "../notify.js"
import {
  PolicyReadFailedParseValueError,
  PolicyReadUnrequestedOutputError,
  PolicyThrewError,
} from "../errors.js"
import type {
  CheckEvidence,
  Evidence,
  ParsedOutput,
  PolicyOutcome,
  PolicyResult,
  Verdict,
} from "../types.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { getIsOneOf } from "../parsing/get-is-one-of.js"

const POLICY_OUTCOMES: readonly PolicyOutcome[] = ["pass", "fail", "warn"]

/**
 * Phrases that `PolicyResult.rationale`'s doc comment says defeat a structured rationale. Each
 * defers a reader back to raw, unstructured output instead of stating what happened. This is a
 * fixed, deliberately narrow blocklist, not a general vagueness detector. Catching every
 * non-specific rationale is undecidable. These phrases (and the close variants a check author
 * reaches for first) are common enough, and specific enough, to catch soundly. A legitimate
 * rationale that mentions "the report" or "the log" in a specific sentence never matches. Each
 * pattern requires "see"/"check" immediately before it, not mere co-occurrence anywhere in the
 * string.
 */
// Flat, fully-enumerated phrase alternatives: no nested or back-to-back
// optional-quantified groups (e.g. `(?:the\s+)?` followed by another `\s+`).
// Those trip this project's `security/detect-unsafe-regex` ReDoS guard even
// when not exponential. Enumerating the handful of phrase variants keeps
// every pattern provably linear. This repository's dependency-cruiser config
// applies the same "no nested quantifiers" discipline to `no-orphans`.
const VAGUE_RATIONALE_PATTERNS: readonly { readonly label: string; readonly pattern: RegExp }[] = [
  {
    label: `"see output above" (or "check the log(s) above")`,
    pattern: /\b(?:see output|see the output|check the log|check the logs) above\b/i,
  },
  {
    label: `"check the report for details" (or "see the log(s)/output for details")`,
    pattern:
      /\b(?:check the report|see the report|see the log|see the logs|see the output) for details\b/i,
  },
  { label: `"see above for details"`, pattern: /\bsee above for details\b/i },
]

/**
 * Whether `rationale` matches one of `VAGUE_RATIONALE_PATTERNS`: see that
 * constant's doc comment for what this deliberately does and doesn't
 * catch.
 * @param rationale - a candidate `PolicyResult.rationale` string, already known to be a string
 * @returns the first matching pattern's human-readable label, for a specific, quotable error message, or `undefined` if none match
 */
function matchedVagueRationalePattern(rationale: string): string | undefined {
  return VAGUE_RATIONALE_PATTERNS.find(({ pattern }) => pattern.test(rationale))?.label
}

/**
 * `ParsedOutput`'s field names. Reading `result.output` while it is `undefined` can throw only on
 * these, so only these can trigger `PolicyReadUnrequestedOutputError` below.
 */
const OUTPUT_PROPERTIES: ReadonlySet<string | undefined> = new Set([
  "success",
  "value",
  "error",
  "format",
])

/**
 * Recognizes the one `TypeError` message shape Node/V8 produces for reading a
 * property off `undefined` ("Cannot read properties of undefined (reading
 * 'x')"), and returns `x`. Returns `undefined` for any other error: a
 * `TypeError` with a different message, or anything that isn't a `TypeError`
 * at all.
 * @param error - the value caught from invoking (or awaiting) a check's `policy`
 * @returns the read property name, or `undefined` if `error` doesn't match this exact shape
 */
function readPropertyOfUndefined(error: unknown): string | undefined {
  let message: unknown
  try {
    if (error instanceof TypeError) {
      // Read as a data field, so a getter cannot run code here.
      const descriptor: PropertyDescriptor = Object.getOwnPropertyDescriptor(error, "message") ?? {}
      message = descriptor.value
    }
  } catch {
    // A Proxy trap threw, so there is no message to read.
  }
  if (typeof message !== "string") return undefined
  return /^Cannot read properties of undefined \(reading '([^']+)'\)$/.exec(message)?.[1]
}

/**
 * Narrows `readPropertyOfUndefined` to the specific shape
 * `PolicyReadUnrequestedOutputError` covers: the read property must also be
 * one of `ParsedOutput`'s fields. This narrows false positives: an
 * unrelated `TypeError` reading some other property name never matches.
 * But it is not proof the read came from `result.output` itself. V8's error
 * message carries only the property name, never the object expression it
 * was read from. An unrelated bug in a policy can still be misclassified as
 * this mistake. That happens when it reads `.success`/`.value`/`.error`/
 * `.format` off some other `undefined` value (a `Result`-shaped helper's
 * return value, for instance). The residual risk is a misleading message,
 * never a lost error. `cause` always preserves the original `TypeError`
 * verbatim, whichever class wraps it. A consumer that inspects it can still
 * recover the true cause.
 * @param error - the value caught from invoking (or awaiting) a check's `policy`
 * @returns the read property name, or `undefined` if `error` doesn't match this exact shape
 */
function unrequestedOutputProperty(error: unknown): string | undefined {
  const property = readPropertyOfUndefined(error)
  return OUTPUT_PROPERTIES.has(property) ? property : undefined
}

/**
 * Chooses which error wraps one check's caught policy failure. The default is a plain
 * `PolicyThrewError`. Two known mistakes get a more specific, more actionable class. Each is
 * recognized by cross-checking the failure's `TypeError` message shape against this check's
 * `output` evidence:
 *  - `PolicyReadUnrequestedOutputError`: `output === undefined` (this check never requested a
 *    format), and the read property is one of `ParsedOutput`'s fields.
 *  - `PolicyReadFailedParseValueError`: `output.success === false`, and *any* property was read
 *    off the resulting `undefined`. This check requested a format, but that parse failed, so
 *    `result.output` has no `value` field.
 * Any other `TypeError`, or a check whose `output` matches neither state, falls back to the plain
 * `PolicyThrewError` every other policy failure gets. Both upgrades are best-effort inference from
 * the failure's message text, not a verified trace back to `result.output`. See
 * `unrequestedOutputProperty`'s doc comment for the known false-positive channel this leaves open.
 * @param checkId - the failing check's id
 * @param output - that check's `CheckEvidence.output`, tested against the two shapes above
 * @param error - the value caught from invoking (or awaiting) the check's `policy`
 * @returns the error to record for this check
 */
function wrapPolicyFailure(
  checkId: string,
  output: ParsedOutput<unknown> | undefined,
  error: unknown,
): PolicyThrewError | PolicyReadUnrequestedOutputError | PolicyReadFailedParseValueError {
  if (output === undefined) {
    const property = unrequestedOutputProperty(error)
    if (property !== undefined) {
      return new PolicyReadUnrequestedOutputError(checkId, property, error)
    }
  } else if (!output.success) {
    const property = readPropertyOfUndefined(error)
    if (property !== undefined) {
      return new PolicyReadFailedParseValueError(checkId, property, error)
    }
  }
  return new PolicyThrewError(checkId, error)
}

/**
 * Describes why `value` is not a valid `PolicyResult`, or `undefined` if it
 * is one. A TypeScript-authored policy can never fail the shape checks below
 * (the type checker already ensures `outcome`/`rationale`'s types).
 * But nothing stops a JavaScript consumer, or a typo'd literal (`"failed"`
 * instead of `"fail"`), from returning something else at runtime. `passed`
 * below is computed by comparing `outcome` against `"fail"`, so an
 * unvalidated garbage value would otherwise be silently treated as
 * non-failing. The one check TypeScript cannot enforce is `rationale` being
 * specific rather than a vague deferral to raw output. That IS caught here
 * too, against `VAGUE_RATIONALE_PATTERNS` (specs/execution.md). It is a structural
 * backstop for the "never 'see output above'" rule `PolicyResult`'s doc
 * comment states. Without it, a JavaScript consumer or a future check could
 * break that rule and CI would not notice.
 * @param value - the raw, `await`-ed return value of a check's `policy` call
 * @returns a human-readable reason `value` is invalid, or `undefined` if it is a valid `PolicyResult`
 */
function invalidPolicyResultReason(value: unknown): string | undefined {
  if (!getIsObject(value)) {
    // `typeof null === "object"` in JavaScript, so falling back to `typeof value`
    // here would nonsensically report "got object" for a null result.
    return `expected an object with "outcome" and "rationale", got ${value === null ? "null" : typeof value}`
  }
  const { outcome, rationale, fix, counts, skipped } = value
  if (!getIsOneOf(POLICY_OUTCOMES, outcome)) {
    return `"outcome" must be "pass", "fail", or "warn", got ${typeof outcome === "string" ? `"${outcome}"` : typeof outcome}`
  }
  if (typeof rationale !== "string") {
    return `"rationale" must be a string, got ${typeof rationale}`
  }
  const vaguePattern = matchedVagueRationalePattern(rationale)
  if (vaguePattern !== undefined) {
    return (
      `"rationale" defers a reader back to raw, unstructured output instead of stating what ` +
      `happened (matched the ${vaguePattern} pattern). See PolicyResult's own doc comment. ` +
      `State the specific finding directly in "rationale" instead.`
    )
  }
  // A skip beside a warning or a failure would hide it in the reports.
  if (skipped !== undefined && (skipped !== true || outcome !== "pass")) {
    return `"skipped" must be true, and only beside the outcome "pass"`
  }
  return invalidFixReason(fix) ?? invalidCountsReason(counts)
}

/**
 * @param value - the raw, `await`-ed return value of a check's `policy` call
 * @param checkId - the check, for the error
 * @throws {Error} naming why `value` is not a valid `PolicyResult`
 */
function assertPolicyResult(value: unknown, checkId: string): asserts value is PolicyResult {
  const invalidReason = invalidPolicyResultReason(value)
  if (invalidReason !== undefined) {
    throw new Error(
      `Policy for check "${checkId}" returned an invalid PolicyResult: ${invalidReason}.`,
    )
  }
}

/** The most names a `PolicyResult.counts` may hold. */
const MAX_COUNTS = 32

/** A lowerCamelCase name of at most 64 characters. */
const COUNT_NAME = /^[a-z][a-zA-Z0-9]{0,63}$/

/**
 * Describes why a `PolicyResult.counts` is malformed.
 * @param counts - the result's `counts`, untrusted.
 * @returns why it is invalid, or `undefined` when it is absent or valid.
 */
function invalidCountsReason(counts: unknown): string | undefined {
  if (counts === undefined) return undefined
  if (!getIsObject(counts) || Array.isArray(counts)) {
    const kind = counts === null ? "null" : Array.isArray(counts) ? "array" : typeof counts
    return `"counts" must be an object of named whole numbers, got ${kind}`
  }
  const entries = Object.entries(counts)
  if (entries.length > MAX_COUNTS) {
    return `"counts" must hold at most ${String(MAX_COUNTS)} names, got ${String(entries.length)}`
  }
  for (const [name, value] of entries) {
    if (!COUNT_NAME.test(name)) {
      return `"counts" name ${JSON.stringify(name)} must be a lowerCamelCase name of at most 64 characters`
    }
    // `Number.isSafeInteger` is false for every non-number, so `Number()` below only reads a whole number, unchanged.
    if (!Number.isSafeInteger(value) || Number(value) < 0) {
      return `"counts.${name}" must be a whole number from 0 to 2^53 - 1`
    }
  }
  return undefined
}

/**
 * Describes why a `PolicyResult.fix` is malformed. Renderers print `command` and `docs` as single
 * lines, so a line break in either is refused here rather than mangled there.
 * @param fix - the result's `fix`, untrusted.
 * @returns why it is invalid, or `undefined` when it is absent or valid.
 */
function invalidFixReason(fix: unknown): string | undefined {
  if (fix === undefined) return undefined
  const shape = '"fix" must be an object with "command", "docs" or both'
  if (!getIsObject(fix) || Array.isArray(fix)) {
    const kind = fix === null ? "null" : Array.isArray(fix) ? "array" : typeof fix
    return `${shape}, got ${kind}`
  }
  const { command, docs } = fix
  if (command === undefined && docs === undefined) return `${shape}, got neither`
  for (const [name, field] of [
    ["command", command],
    ["docs", docs],
  ] as const) {
    if (field !== undefined && !getIsOneLine(field)) {
      return `"fix.${name}" must be a non-empty string on one line`
    }
  }
  return undefined
}

/**
 * @param value - a candidate `fix` field.
 * @returns whether it is a string with text and no line break.
 */
function getIsOneLine(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "" && !/[\r\n]/.test(value)
}

/**
 * Invokes every check's `policy` against the complete, already-assembled
 * `evidence` and aggregates the results into a `Verdict`. Each check's
 * `PolicyResult` is stored verbatim under `checks[checkId]`. `passed` is
 * `true` only if every check's `outcome` is `"pass"` or `"warn"`. No
 * check's failure is ever collapsed into another's or into one generic
 * message.
 *
 * Every `policy` call is isolated. The call itself is wrapped in `try/catch`
 * (a policy doesn't have to be `async` to misbehave). Its returned value is
 * `await`-ed inside that same `try`, so a promise that rejects later is
 * caught identically to a synchronous throw. The resolved value is then
 * validated against the `PolicyResult` contract before it is trusted.
 * `outcome` must be `"pass"`, `"fail"`, or `"warn"`, and `rationale` a
 * string. A malformed result is treated like a throw, never silently
 * coerced into a pass. Each of these failure modes is wrapped in
 * `PolicyThrewError`. `cause` preserves the original thrown value (or a
 * descriptive validation error, for a malformed result), never stringified
 * or discarded.
 *
 * Two specific, common mistakes get a more actionable error instead, chosen
 * by `wrapPolicyFailure` (see its doc comment):
 * - reading a `result.output` property on a check that never requested a
 *   format (`PolicyReadUnrequestedOutputError`);
 * - reading `result.output.value` on a check whose requested parse failed
 *   (`PolicyReadFailedParseValueError`).
 *
 * Both still preserve the original `TypeError` via `cause`, like the plain
 * `PolicyThrewError` case. One policy failing this way never stops any
 * other check's policy from running. If more than one policy fails this way
 * in the same run, this function throws a native `AggregateError`. Its
 * `errors` holds one such error per failing check, rather than surfacing
 * only the first one found. If exactly one policy fails, it throws that
 * single error unwrapped.
 * @param entries - each check's id, definition, and final (possibly parsed-output) evidence to invoke its policy against
 * @param evidence - the complete, already-assembled evidence for the whole run, passed to every policy call
 * @param onVerdict - told of each check's `PolicyResult` as soon as it is valid; a hook that throws is ignored
 * @param secrets - the run's secrets, hidden from each rationale and fix before anything sees them
 * @returns the aggregated `Verdict` (throws instead if one or more policies failed to produce a valid `PolicyResult`)
 */
export async function runPolicies(
  entries: readonly ParsedCheckEntry[],
  evidence: Evidence,
  onVerdict?: (checkId: string, result: PolicyResult) => void | Promise<void>,
  secrets: readonly string[] = [],
): Promise<Verdict> {
  const thrown: (
    PolicyThrewError | PolicyReadUnrequestedOutputError | PolicyReadFailedParseValueError
  )[] = []
  // Tagged with each entry's position. The policies run concurrently and settle in arbitrary order;
  // `Verdict.checks` must still follow declaration order, as `Evidence.checks` does, so the results
  // are sorted by that position once every policy has answered.
  const checkResults: { readonly at: number; readonly entry: readonly [string, PolicyResult] }[] =
    []

  await Promise.all(
    entries.map(async ([checkId, check, checkEvidence], entryIndex) => {
      // Derived on the fly from data that already exists (this check's
      // dependsOn plus the fully assembled evidence.checks). It is never
      // persisted, so Evidence's shape/schema doesn't grow. It is `{}` for a
      // check with no dependsOn, never undefined. validate-config.ts
      // ensures every dependsOn id names a check in this run. The phasing
      // invariant ensures its evidence is assembled before any policy runs.
      const dependencies = Object.fromEntries(
        (check.dependsOn ?? []).map((depId) => [depId, evidence.checks[depId]]),
      ) as Record<string, CheckEvidence>

      let outcome: PolicyResult
      try {
        const rawResult: unknown = await check.policy({
          result: checkEvidence,
          evidence,
          dependencies,
        })
        assertPolicyResult(rawResult, checkId)
        // A policy may quote a report file it read, which redaction never saw.
        outcome = redactResult(rawResult, secrets)
      } catch (error) {
        // The thrown value can quote anything the policy read; it is hidden in place, keeping its identity.
        thrown.push(wrapPolicyFailure(checkId, checkEvidence.output, redactThrown(error, secrets)))
        return
      }
      checkResults.push({ at: entryIndex, entry: [checkId, outcome] })
      notify(onVerdict, checkId, { ...outcome })
    }),
  )

  const [firstThrown, ...laterThrown] = thrown
  if (firstThrown !== undefined) {
    throw laterThrown.length === 0
      ? firstThrown
      : new AggregateError(
          thrown,
          `${String(thrown.length)} check policies threw instead of returning a PolicyResult.`,
        )
  }

  // A policy that threw took the early-return path above, so `thrown.length === 0` here means every
  // `entries.map` callback pushed its result.
  const orderedResults = checkResults.sort((a, b) => a.at - b.at).map(({ entry }) => entry)
  const checks = Object.fromEntries(orderedResults)
  const passed = orderedResults.every(([, result]) => result.outcome !== "fail")

  return { version: 2, passed, checks }
}
