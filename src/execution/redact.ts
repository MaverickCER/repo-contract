import type { CheckEvidence, PolicyResult, RedactSettings } from "../types.js"

/** What a hidden value reads as in evidence. */
const REDACTED = "[redacted]"

/** A shorter value is left in place: hiding `true` or `1` would hide ordinary words, not secrets. */
const MIN_SECRET_LENGTH = 8

const SECRET_NAME =
  /token|secret|passw(?:or)?d|passphrase|private|credential|api_?key|access_?key|authorization|bearer|cookie/i

const USERNAME_NAME = /(?:^|_)(?:user(?:name)?|login)$/i

/** What an address reads as in evidence. */
const REDACTED_EMAIL = "[redacted-email]"

// Two bounded runs with no nested quantifier, so a long run of address characters costs a fixed amount per
// start. The domain's shape is checked in code: at least one dot, and no empty label.
const EMAIL = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,253}/g

/**
 * @param match - a local part, `@` and a run of domain characters.
 * @returns the match with its address hidden and any trailing dots kept, or the match unchanged when the domain
 * has no dot or an empty label.
 */
function hideAddress(match: string): string {
  const at = match.indexOf("@")
  let end = match.length
  // The loop stops at the `@` at the latest, so it never reaches the local part.
  while (match[end - 1] === ".") end -= 1
  const domain = match.slice(at + 1, end)
  const trailing = match.slice(end)
  const labels = domain.split(".")
  if (labels.length < 2 || labels.some((label) => label === "")) return match
  return `${REDACTED_EMAIL}${trailing}`
}

/**
 * Tells whether an environment variable's name marks its value as a secret. It matches a name that contains
 * `TOKEN`, `SECRET`, `PASSWORD`, `PASSWD`, `PASSPHRASE`, `PRIVATE`, `CREDENTIAL`, `API_KEY`, `APIKEY`, `ACCESS_KEY`,
 * `AUTHORIZATION`, `BEARER` or `COOKIE`, in any case. It is the default for `RedactSettings.getIsSecretName`.
 * @example
 * ```ts
 * import { getIsSecretEnvName } from "repo-contract"
 *
 * getIsSecretEnvName("GITHUB_TOKEN") // true
 * getIsSecretEnvName("SSH_AUTH_SOCK") // false
 * ```
 * @param name - an environment variable's name.
 * @returns `true` when the value is to be hidden from evidence.
 * @public
 */
export function getIsSecretEnvName(name: string): boolean {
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
  const isSecret = settings.getIsSecretName ?? getIsSecretEnvName
  const found = new Set(settings.values ?? [])
  const usernames = new Set<string>()
  for (const [name, value] of Object.entries(env)) {
    if (isSecret(name)) found.add(value)
    if (getIsUsernameEnvName(name) && value !== "") usernames.add(value)
  }
  // A Basic-auth header is base64("user:secret"), so the pair is hidden as well as the secret.
  const secrets = longestFirst(found)
  const pairs = [...usernames].flatMap((user) => secrets.map((secret) => `${user}:${secret}`))
  return longestFirst([...secrets, ...pairs])
}

/**
 * Tells whether an environment variable's name marks its value as a username: `USER`, `USERNAME`, `LOGIN`, or any
 * of them after an underscore, such as `NPM_USER`. A secret's Basic-auth form is `user:secret` in base64, so a run
 * hides that form for each username it finds.
 * @example
 * ```ts
 * import { getIsUsernameEnvName } from "repo-contract"
 *
 * getIsUsernameEnvName("NPM_USERNAME") // true
 * getIsUsernameEnvName("USER_AGENT") // false
 * ```
 * @param name - an environment variable's name.
 * @returns `true` when the value is a username. Never throws; returns `false` for any other name.
 * @public
 */
export function getIsUsernameEnvName(name: string): boolean {
  return USERNAME_NAME.test(name)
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
 * @param value - a secret.
 * @returns the forms a tool commonly prints it in: URL-encoded, base64 with and without padding, and base64url.
 */
function encodedForms(value: string): string[] {
  const base64 = Buffer.from(value).toString("base64")
  return [
    encodeURIComponent(value),
    base64,
    base64.replaceAll("=", ""),
    Buffer.from(value).toString("base64url"),
  ]
}

/**
 * @param value - a secret.
 * @returns its bytes as hex in lower and upper case, the form a tool prints for a key.
 */
function hexForms(value: string): string[] {
  const hex = Buffer.from(value).toString("hex")
  return [hex, hex.toUpperCase()]
}

/**
 * @param lists - each check's secrets.
 * @param options - which extra forms to hide.
 * @param options.hex - also each secret's hex forms; off by default, because hex of ordinary text is common.
 * @returns every secret of the run and its encoded forms, once, longest first. A value too short to hide is not
 *   encoded either.
 */
export function mergeSecrets(
  lists: readonly (readonly string[])[],
  options: { readonly hex?: boolean } = {},
): string[] {
  return longestFirst(
    longestFirst(lists.flat()).flatMap((value) => [
      value,
      ...encodedForms(value),
      ...(options.hex === true ? hexForms(value) : []),
    ]),
  )
}

/**
 * @param text - captured text.
 * @param secrets - the values to hide, longest first.
 * @returns the text with every occurrence of each value replaced.
 */
function hide(text: string, secrets: readonly string[]): string {
  let out = text
  for (const secret of secrets) {
    out = out.split(secret).join(REDACTED)
  }
  return out
}

/**
 * @param text - captured text.
 * @returns the text with every email address replaced.
 */
function hideEmails(text: string): string {
  return text.replace(EMAIL, hideAddress)
}

/**
 * @param evidence - a check's evidence, before it is kept.
 * @param secrets - the values to hide, longest first.
 * @param options - what else to hide.
 * @param options.emails - also email addresses, such as a commit author a tool prints; off by default.
 * @returns the same evidence when there is nothing to hide, else a copy with the command, arguments, output and
 * spawn error hidden.
 */
export function redactEvidence(
  evidence: CheckEvidence,
  secrets: readonly string[],
  options: { readonly emails?: boolean } = {},
): CheckEvidence {
  const emails = options.emails === true
  if (secrets.length === 0 && !emails) return evidence
  const scrub = (text: string): string => {
    const hidden = hide(text, secrets)
    return emails ? hideEmails(hidden) : hidden
  }
  return {
    ...evidence,
    command: scrub(evidence.command),
    args: evidence.args.map(scrub),
    stdout: scrub(evidence.stdout),
    stderr: scrub(evidence.stderr),
    ...(evidence.spawnError === undefined ? {} : { spawnError: scrub(evidence.spawnError) }),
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
