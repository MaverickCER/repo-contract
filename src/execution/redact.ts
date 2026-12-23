import type { CheckEvidence, PolicyResult, RedactSettings } from "../types.js"

/** What a hidden value reads as in evidence. */
const REDACTED = "[redacted]"

/** A shorter value is left in place: hiding `true` or `1` would hide ordinary words, not secrets. */
const MIN_SECRET_LENGTH = 8

const SECRET_NAME =
  /token|secret|passw(?:or)?d|passphrase|private|credential|api_?key|access_?key|authorization|bearer|cookie/i

/**
 * Tells whether an environment variable's name marks its value as a secret. It matches a name that contains
 * `TOKEN`, `SECRET`, `PASSWORD`, `PASSWD`, `PASSPHRASE`, `PRIVATE`, `CREDENTIAL`, `API_KEY`, `APIKEY`, `ACCESS_KEY`,
 * `AUTHORIZATION`, `BEARER` or `COOKIE`, in any case. It is the default for `RedactSettings.names`.
 * @example
 * ```ts
 * import { isSecretEnvName } from "repo-contract"
 *
 * isSecretEnvName("GITHUB_TOKEN") // true
 * isSecretEnvName("SSH_AUTH_SOCK") // false
 * ```
 * @param name - an environment variable's name.
 * @returns `true` when the value is to be hidden from evidence.
 * @public
 */
export function isSecretEnvName(name: string): boolean {
  return SECRET_NAME.test(name)
}

/**
 * @param env - the environment the check runs with.
 * @param settings - which names mark a secret, and which other values to hide.
 * @returns every value to hide, longest first, so a shorter secret inside a longer one leaves nothing behind.
 */
export function secretsFor(
  env: Readonly<Record<string, string>>,
  settings: RedactSettings,
): string[] {
  const isSecret = settings.names ?? isSecretEnvName
  const found = new Set(settings.values ?? [])
  for (const [name, value] of Object.entries(env)) {
    if (isSecret(name)) found.add(value)
  }
  return longestFirst(found)
}

/**
 * @param values - candidate secrets.
 * @returns each value long enough to hide, once, longest first.
 */
function longestFirst(values: Iterable<string>): string[] {
  return [...new Set(values)]
    .filter((value) => value.length >= MIN_SECRET_LENGTH)
    .sort((a, b) => b.length - a.length)
}

/**
 * @param lists - each check's secrets.
 * @returns every secret of the run, once, longest first.
 */
export function mergeSecrets(lists: readonly (readonly string[])[]): string[] {
  return longestFirst(lists.flat())
}

/**
 * @param text - captured text.
 * @param secrets - the values to hide, longest first.
 * @returns the text with every occurrence of each value replaced.
 */
function hide(text: string, secrets: readonly string[]): string {
  let out = text
  for (const secret of secrets) {
    if (out.includes(secret)) out = out.split(secret).join(REDACTED)
  }
  return out
}

/**
 * @param evidence - a check's evidence, before it is kept.
 * @param secrets - the values to hide, longest first.
 * @returns the same evidence when there is nothing to hide, else a copy with the command, arguments, output and
 * spawn error hidden.
 */
export function redactEvidence(evidence: CheckEvidence, secrets: readonly string[]): CheckEvidence {
  if (secrets.length === 0) return evidence
  return {
    ...evidence,
    command: hide(evidence.command, secrets),
    args: evidence.args.map((arg) => hide(arg, secrets)),
    stdout: hide(evidence.stdout, secrets),
    stderr: hide(evidence.stderr, secrets),
    ...(evidence.spawnError === undefined
      ? {}
      : { spawnError: hide(evidence.spawnError, secrets) }),
  }
}

/**
 * @param result - a policy's valid result.
 * @param secrets - the values to hide, longest first.
 * @returns the same result when there is nothing to hide, else a copy with the rationale and the fix hidden.
 */
export function redactResult(result: PolicyResult, secrets: readonly string[]): PolicyResult {
  if (secrets.length === 0) return result
  const { fix } = result
  return {
    ...result,
    rationale: hide(result.rationale, secrets),
    ...(fix === undefined
      ? {}
      : {
          fix: {
            ...(fix.command === undefined ? {} : { command: hide(fix.command, secrets) }),
            ...(fix.docs === undefined ? {} : { docs: hide(fix.docs, secrets) }),
          },
        }),
  }
}

/** How deep `redactThrown` follows `cause` and `errors`; a deeper error is left as it is. */
const MAX_THROWN_DEPTH = 8

/**
 * Hides secrets in a value a policy threw. A thrown string comes back hidden. A thrown error is hidden in place, so
 * it keeps its identity and class: its message, stack and other own string fields, then each error or string its
 * `cause` and `errors` hold. Only plain data fields are read, so no getter runs. Any other object is left
 * untouched, even inside an error, because it may be the caller's own, such as a config or request headers. A
 * failure part way leaves what remains as it was, and never replaces the thrown value.
 * @param value - what was thrown.
 * @param secrets - the values to hide, longest first.
 * @returns the hidden string for a thrown string; the same value otherwise.
 */
export function redactThrown(value: unknown, secrets: readonly string[]): unknown {
  if (secrets.length === 0) return value
  if (typeof value === "string") return hide(value, secrets)
  try {
    redactError(value, secrets, new Set(), 0)
  } catch {
    // A Proxy trap or an exotic object threw; the thrown value is kept as it is.
  }
  return value
}

/**
 * @param value - a thrown value, or an error its `cause` or `errors` held.
 * @param secrets - the values to hide, longest first.
 * @param seen - errors already visited, so a cycle ends.
 * @param depth - how far below the thrown value this is.
 */
function redactError(
  value: unknown,
  secrets: readonly string[],
  seen: Set<object>,
  depth: number,
): void {
  if (!(value instanceof Error) || seen.has(value) || depth > MAX_THROWN_DEPTH) return
  seen.add(value)
  for (const key of Object.getOwnPropertyNames(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    // An accessor is never called: it could run the policy's code or throw.
    if (descriptor === undefined || !("value" in descriptor)) continue
    const field: unknown = descriptor.value
    if (typeof field === "string") {
      writeHidden(value, key, descriptor, hide(field, secrets))
    } else if (key === "cause") {
      redactError(field, secrets, seen, depth + 1)
    } else if (key === "errors" && Array.isArray(field)) {
      // An AggregateError's own list: its strings are hidden in place, its errors followed.
      field.forEach((item: unknown, index) => {
        if (typeof item === "string") field[index] = hide(item, secrets)
        else redactError(item, secrets, seen, depth + 1)
      })
    }
  }
}

/**
 * @param target - the error.
 * @param key - its field.
 * @param descriptor - the field's descriptor, a data one.
 * @param hidden - the field's text with secrets hidden.
 */
function writeHidden(
  target: Error,
  key: string,
  descriptor: PropertyDescriptor,
  hidden: string,
): void {
  if (hidden === descriptor.value || descriptor.writable !== true) return
  Object.defineProperty(target, key, { ...descriptor, value: hidden })
}
