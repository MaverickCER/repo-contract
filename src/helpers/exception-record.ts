/**
 * The v2 exception record every `.repo-contract/exceptions/*.json` registry shares, and its
 * vocabulary: eight exception types and three methods. A check plugs its own record shape in
 * through an {@link ExceptionRegistrySchema}; this module owns the core, the v2 fields and the
 * security fields.
 *
 * A registry fails to load on an unknown key, an id outside its namespace, a duplicate id, a wrong
 * version or a malformed field. A blank field loads: completeness is each check's policy, so a
 * fresh stub loads and then fails as incomplete. A `version: 1` record still loads, so a registry
 * can migrate one record at a time.
 */
import type { StandardSchemaV1 } from "../standard-schema/types.js"
import type {
  ExceptionClassification,
  ExceptionPolicy,
  ExceptionPolicyConfig,
} from "./exception-policy.js"
import { evaluateExceptionRecord } from "./exception-policy.js"
import type { ExceptionRecordCore } from "./reconcile-exceptions.js"
import { getIsOneOf } from "../parsing/get-is-one-of.js"

/**
 * A per-registry validator plugged into {@link validateExceptionRegistry}. It owns one registry's
 * record shape beyond the core every `.repo-contract/exceptions/*.json` record shares.
 */
export interface ExceptionRegistrySchema<TRecord extends { readonly id: string }> {
  /** The mandatory `id` prefix, such as `"mutation:"`. A record outside it fails validation; it is never called stale. */
  readonly namespace: string
  /** Every own key a record may carry beyond `id`, `version` and `justification`. Any other key fails validation. */
  readonly metadataKeys: readonly string[]
  /**
   * Validates the registry's own fields and rebuilds the typed record from scratch.
   * @param options - The arguments, as one object.
   * @param options.core - the validated `id`, `version` and `justification`.
   * @param options.raw - the untrusted parsed object.
   * @param options.index - the record's index, for messages.
   * @param options.errors - collects one message per problem.
   * @returns the rebuilt record, or `undefined` when a field is invalid.
   */
  readonly validateRecord: (options: {
    readonly core: ExceptionRecordCore
    readonly raw: Readonly<Record<string, unknown>>
    readonly index: number
    readonly errors: string[]
  }) => TRecord | undefined
}

/**
 * The six text fields a `version: 2` record adds. With `expires`, they make an exception auditable.
 * @example
 * ```ts
 * import { EXCEPTION_V2_FIELD_KEYS } from "repo-contract/helpers"
 *
 * const blank = Object.fromEntries(EXCEPTION_V2_FIELD_KEYS.map((key) => [key, ""]))
 * ```
 */
export const EXCEPTION_V2_FIELD_KEYS = [
  "ruleBroken",
  "attempted",
  "constraint",
  "whyPreferable",
  "residualRisk",
  "revisitWhen",
] as const

/** The fields of a `version: 2` record. Each is `""` on a fresh stub until a person writes it. */
export interface ExceptionV2Fields {
  /** The rule the exception breaks. */
  readonly ruleBroken: string
  /** What was tried before breaking the rule. */
  readonly attempted: string
  /** The limit that stops the rule being met. */
  readonly constraint: string
  /** Why breaking the rule is better than the alternatives. */
  readonly whyPreferable: string
  /** The risk that remains. */
  readonly residualRisk: string
  /** The event or date that should prompt a second look. */
  readonly revisitWhen: string
  /** `YYYY-MM-DD`, or `""` for none. The key must be present. */
  readonly expires: string
}

/** A record of either version. A registry can migrate one record at a time. */
export interface VersionedExceptionRecord {
  /** The record's id, including its namespace prefix. */
  readonly id: string
  /** The record's format: `1` is legacy, `2` carries the v2 fields. */
  readonly version: 1 | 2
}

/**
 * Why an exception is legitimate. A check may accept only some of them.
 * `required-for-package-to-exist` and `dev-only-not-shipped` came from internal-package-contract;
 * consumer registries already use them.
 * @example
 * ```ts
 * import { EXCEPTION_TYPES, type ExceptionType } from "repo-contract/helpers"
 *
 * const isType = (value: string): value is ExceptionType =>
 *   (EXCEPTION_TYPES as readonly string[]).includes(value)
 * ```
 */
export const EXCEPTION_TYPES = [
  "validated-false-positive",
  "accepted-risk",
  "compensating-control",
  "tooling-limitation",
  "scheduled-remediation",
  "platform-or-vendor-constraint",
  "required-for-package-to-exist",
  "dev-only-not-shipped",
] as const

/**
 * One of the {@link EXCEPTION_TYPES}: the kind of reason a security-family record gives for its exception.
 */
export type ExceptionType = (typeof EXCEPTION_TYPES)[number]

/**
 * How an exception's claim was substantiated. `validated-false-positive` needs `mechanical-reverification`.
 * @example
 * ```ts
 * import { EXCEPTION_METHODS } from "repo-contract/helpers"
 *
 * const needsRerun = EXCEPTION_METHODS.includes("mechanical-reverification")
 * ```
 */
export const EXCEPTION_METHODS = [
  "mechanical-reverification",
  "independent-human-review",
  "policy-rule",
] as const

/**
 * One of the {@link EXCEPTION_METHODS}: how an exception's claim was substantiated.
 */
export type ExceptionMethod = (typeof EXCEPTION_METHODS)[number]

/** The four fields a security-family record adds. Each is `""` on a fresh stub. */
export interface SecurityExceptionFields {
  /** The alternatives that were considered. */
  readonly alternatives: string
  /** What would remove the need for the exception. */
  readonly remediation: string
  /** How the claim was substantiated; `""` on a fresh stub. */
  readonly method: "" | ExceptionMethod
  /** Why the exception is legitimate; `""` on a fresh stub. */
  readonly exceptionType: "" | ExceptionType
}

/**
 * The {@link SecurityExceptionFields} keys, in canonical order, for a schema's `metadataKeys`.
 * @example
 * ```ts
 * import { SECURITY_EXCEPTION_FIELD_KEYS } from "repo-contract/helpers"
 *
 * const metadataKeys = [...SECURITY_EXCEPTION_FIELD_KEYS]
 * ```
 */
export const SECURITY_EXCEPTION_FIELD_KEYS = [
  "alternatives",
  "remediation",
  "method",
  "exceptionType",
] as const

/**
 * What a `version: 1` record answers for a v2 field it never had. Non-empty, so the record still passes.
 * @example
 * ```ts
 * import { LEGACY_FIELD_VALUE, getRecordFieldValue } from "repo-contract/helpers"
 *
 * const legacy = getRecordFieldValue({ id: "waiver:a", version: 1 }, "ruleBroken") === LEGACY_FIELD_VALUE
 * ```
 */
export const LEGACY_FIELD_VALUE = "(legacy version 1 record)"

/**
 * Returns the six v2 text fields and `expires`, all blank, for a new stub.
 * @returns every v2 field blank: what a new stub starts with.
 * @example
 * ```ts
 * import { createEmptyV2Fields } from "repo-contract/helpers"
 *
 * const stub = { id: "waiver:a", version: 2, justification: "", ...createEmptyV2Fields() }
 * ```
 * @remarks
 * Never throws.
 */
export function createEmptyV2Fields(): ExceptionV2Fields {
  return {
    ruleBroken: "",
    attempted: "",
    constraint: "",
    whyPreferable: "",
    residualRisk: "",
    revisitWhen: "",
    expires: "",
  }
}

/**
 * Tells a legacy `version: 1` record from a `version: 2` one.
 * @param record - a record of either version.
 * @param record.version - `1` or `2`.
 * @returns whether it is a legacy `version: 1` record.
 * @example
 * ```ts
 * import { getIsLegacyRecord } from "repo-contract/helpers"
 *
 * const records = [{ id: "waiver:a", version: 1 as const }, { id: "waiver:b", version: 2 as const }]
 * const toUpgrade = records.filter(getIsLegacyRecord)
 * ```
 * @remarks
 * Never throws; returns false for any record whose `version` is not `1`.
 */
export function getIsLegacyRecord(record: { readonly version: 1 | 2 }): boolean {
  return record.version === 1
}

const EXCEPTION_V2_ALL_KEYS = [...EXCEPTION_V2_FIELD_KEYS, "expires"] as const

/**
 * @param value - a date field such as `expires`, untrusted.
 * @returns whether `value` is a string holding a real calendar date written `YYYY-MM-DD`, so
 * `2027-02-30` is not. Only such a string equals the first ten characters of its own date's ISO
 * form, so that one comparison checks the type, the shape and the date.
 */
export function isCalendarDate(value: unknown): value is string {
  // Untrusted JSON can hold an object whose own `toString` is not a function, which has no text to parse.
  if (typeof value !== "string") return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

/**
 * Tells whether a record's `expires` date has passed. A blank or malformed value never expires.
 * @param expires - a record's `expires` (`""` never expires), untrusted.
 * @param now - the clock to compare against.
 * @returns `true` only for a valid date strictly before `now`'s date.
 * @example
 * ```ts
 * import { getIsExpired } from "repo-contract/helpers"
 *
 * getIsExpired("2026-01-31", new Date("2026-02-01T00:00:00Z")) // true
 * getIsExpired("") // false: no expiry
 * ```
 * @throws {RangeError} If `expires` is a valid date and `now` is an invalid `Date`. Any other `expires` returns `false` without reading `now`.
 */
export function getIsExpired(expires: unknown, now: Date = new Date()): boolean {
  // `YYYY-MM-DD` strings sort as dates, so a string comparison is a date comparison.
  return isCalendarDate(expires) && expires < now.toISOString().slice(0, 10)
}

/**
 * @param value - a candidate value.
 * @returns whether it is a non-`null`, non-array object.
 */
function getIsPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * @param entry - the untrusted record.
 * @param index - its position, for messages.
 * @param errors - collects one message per problem.
 * @returns the v2 fields, or `undefined` when one is missing or malformed.
 */
function validateV2Fields(
  entry: Readonly<Record<string, unknown>>,
  index: number,
  errors: string[],
): ExceptionV2Fields | undefined {
  const at = `exceptions[${String(index)}]`
  const problems: string[] = []
  const read = (key: (typeof EXCEPTION_V2_FIELD_KEYS)[number]): string => {
    const value = entry[key]
    if (typeof value !== "string") {
      problems.push(`${at}.${key} must be a string (a version 2 record carries it).`)
    }
    // Reaches the caller only when it is a string: any problem below drops the whole record.
    return value as string
  }
  const fields = {
    ruleBroken: read("ruleBroken"),
    attempted: read("attempted"),
    constraint: read("constraint"),
    whyPreferable: read("whyPreferable"),
    residualRisk: read("residualRisk"),
    revisitWhen: read("revisitWhen"),
    expires: entry.expires as string,
  }
  if (entry.expires !== "" && !isCalendarDate(entry.expires)) {
    problems.push(
      `${at}.expires must be "" or a YYYY-MM-DD date (got ${JSON.stringify(entry.expires)}).`,
    )
  }
  errors.push(...problems)
  return problems.length > 0 ? undefined : fields
}

/**
 * @param entry - the untrusted record.
 * @param index - its position, for messages.
 * @param schema - the registry's schema.
 * @param errors - collects one message per problem.
 * @returns the rebuilt record, or `undefined` when anything is invalid.
 */
function validateOneExceptionRecord<TRecord extends { readonly id: string }>(
  entry: unknown,
  index: number,
  schema: ExceptionRegistrySchema<TRecord>,
  errors: string[],
): TRecord | undefined {
  const at = `exceptions[${String(index)}]`
  if (!getIsPlainObject(entry)) {
    errors.push(`${at} must be an object.`)
    return undefined
  }

  const allowedKeys = new Set<string>(["id", "version", "justification", ...schema.metadataKeys])
  if (entry.version === 2) for (const key of EXCEPTION_V2_ALL_KEYS) allowedKeys.add(key)
  const unknownKeys = Object.keys(entry).filter((key) => !allowedKeys.has(key))
  if (unknownKeys.length > 0) {
    errors.push(
      `${at} has unrecognized field(s) ${unknownKeys.map((key) => JSON.stringify(key)).join(", ")}: only ${[...allowedKeys].map((key) => JSON.stringify(key)).join(", ")} are permitted.`,
    )
  }

  const { id, version, justification } = entry
  const idValid =
    typeof id === "string" && id.startsWith(schema.namespace) && id.length > schema.namespace.length
  if (!idValid) {
    errors.push(
      `${at}.id must be a non-empty string beginning with ${JSON.stringify(schema.namespace)} (got ${JSON.stringify(id)}).`,
    )
  }
  const versionValid = version === 1 || version === 2
  if (!versionValid) {
    errors.push(
      `${at}.version must be the number 2 (or the legacy 1) (got ${JSON.stringify(version)}).`,
    )
  }
  const justificationValid = typeof justification === "string"
  if (!justificationValid) errors.push(`${at}.justification must be a string.`)

  // The v2 fields are checked before any return, so one pass names every problem in the record.
  const v2 = version === 2 ? validateV2Fields(entry, index, errors) : undefined
  if (!idValid || !versionValid || !justificationValid || unknownKeys.length > 0) return undefined

  // The schema rebuilds at version 1, so a validator written before v2 keeps working unchanged.
  const record = schema.validateRecord({
    core: { id, version: 1, justification },
    raw: entry,
    index,
    errors,
  })
  if (record === undefined || version === 1) return record
  if (v2 === undefined) return undefined
  return { ...record, version: 2, ...v2 }
}

/**
 * Validates an untrusted `exceptions` array: the core, the id namespace, unknown keys, duplicate
 * ids, the v2 fields of a `version: 2` record, then `schema.validateRecord`. Reports every
 * problem. A blank field is valid data; completeness is the check's policy.
 * @param value - the parsed `exceptions` value.
 * @param schema - the registry's schema.
 * @returns every rebuilt record, or every problem found.
 * @example
 * ```ts
 * import { readFileSync } from "node:fs"
 * import { validateExceptionRegistry } from "repo-contract/helpers"
 *
 * const result = validateExceptionRegistry(JSON.parse(readFileSync("waivers.json", "utf8")), {
 *   namespace: "waiver:",
 *   metadataKeys: [],
 *   validateRecord: ({ core }) => core,
 * })
 * if (!result.ok) throw new Error(result.errors.join("\n"))
 * ```
 */
export function validateExceptionRegistry<TRecord extends { readonly id: string }>(
  value: unknown,
  schema: ExceptionRegistrySchema<TRecord>,
):
  | { readonly ok: true; readonly records: readonly TRecord[] }
  | { readonly ok: false; readonly errors: readonly string[] } {
  if (!Array.isArray(value)) {
    return {
      ok: false,
      errors: ['An exception registry\'s "exceptions" must be a JSON array of records.'],
    }
  }

  const errors: string[] = []
  const records: TRecord[] = []
  const seenIds = new Map<string, number>()
  for (const [index, entry] of value.entries()) {
    const record = validateOneExceptionRecord(entry, index, schema, errors)
    if (record === undefined) continue
    const firstIndex = seenIds.get(record.id)
    if (firstIndex !== undefined) {
      errors.push(
        `exceptions[${String(index)}] reuses the id ${JSON.stringify(record.id)} already held by exceptions[${String(firstIndex)}].`,
      )
      continue
    }
    seenIds.set(record.id, index)
    records.push(record)
  }

  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, records }
}

/**
 * Wraps {@link validateExceptionRegistry} as the Standard Schema `loadExceptionRegistry` takes.
 * @param schema - the registry's schema.
 * @returns a Standard Schema whose output is the validated records.
 * @example
 * ```ts
 * import { createExceptionRegistryStandardSchema } from "repo-contract/helpers"
 *
 * interface Waiver {
 *   readonly id: string
 *   readonly version: number
 *   readonly justification: string
 *   readonly owner: string
 * }
 *
 * const schema = createExceptionRegistryStandardSchema<Waiver>({
 *   namespace: "waiver:",
 *   metadataKeys: ["owner"],
 *   validateRecord: ({ core, raw, index, errors }) => {
 *     if (typeof raw.owner !== "string") {
 *       errors.push(`exceptions[${index}].owner must be a string.`)
 *       return undefined
 *     }
 *     return { ...core, owner: raw.owner }
 *   },
 * })
 *
 * const result = await schema["~standard"].validate({ exceptions: [] })
 * if (result.issues !== undefined) console.log(result.issues)
 * ```
 * @remarks
 * Never throws for a bad registry: each problem comes back as an entry in `issues`. It throws only if your own `validateRecord` does.
 */
export function createExceptionRegistryStandardSchema<TRecord extends { readonly id: string }>(
  schema: ExceptionRegistrySchema<TRecord>,
): StandardSchemaV1<unknown, readonly TRecord[]> {
  return {
    "~standard": {
      version: 1,
      vendor: "repo-contract",
      validate: (value: unknown) => {
        const result = validateExceptionRegistry(value, schema)
        return result.ok
          ? { value: result.records }
          : { issues: result.errors.map((message) => ({ message })) }
      },
    },
  }
}

/**
 * Validates the four security fields. Each must be a string; `method` and `exceptionType` must be
 * `""` or a known member. A filled `validated-false-positive` needs `mechanical-reverification`.
 * @param options - The arguments, as one object.
 * @param options.raw - the untrusted record.
 * @param options.index - its index, for messages.
 * @param options.allowedExceptionTypes - the types this registry accepts.
 * @param options.errors - collects one message per problem.
 * @returns the four fields, or `undefined` when one is invalid.
 * @example
 * ```ts
 * import { validateSecurityExceptionFields, validateExceptionRegistry } from "repo-contract/helpers"
 *
 * const schema = {
 *   namespace: "socket:",
 *   metadataKeys: ["alternatives", "remediation", "method", "exceptionType"],
 *   validateRecord: ({ core, raw, index, errors }: {
 *     core: { id: string; version: number; justification: string }
 *     raw: Readonly<Record<string, unknown>>
 *     index: number
 *     errors: string[]
 *   }) => {
 *     const allowedExceptionTypes = ["accepted-risk", "dev-only-not-shipped"] as const
 *     const fields = validateSecurityExceptionFields({ raw, index, allowedExceptionTypes, errors })
 *     return fields === undefined ? undefined : { ...core, ...fields }
 *   },
 * }
 * const result = validateExceptionRegistry({ exceptions: [] }, schema)
 * ```
 * @remarks
 * Never throws. Each problem is added to `errors` and the function returns `undefined`.
 */
export function validateSecurityExceptionFields(options: {
  readonly raw: Readonly<Record<string, unknown>>
  readonly index: number
  readonly allowedExceptionTypes: readonly ExceptionType[]
  readonly errors: string[]
}): SecurityExceptionFields | undefined {
  const { raw, index, allowedExceptionTypes, errors } = options
  const at = `exceptions[${String(index)}]`
  const { alternatives, remediation, method, exceptionType } = raw

  const alternativesValid = typeof alternatives === "string"
  if (!alternativesValid) errors.push(`${at}.alternatives must be a string.`)
  const remediationValid = typeof remediation === "string"
  if (!remediationValid) errors.push(`${at}.remediation must be a string.`)

  // Compared strictly, so a non-string never matches a member.
  const methodValid = method === "" || getIsOneOf(EXCEPTION_METHODS, method)
  if (!methodValid) {
    errors.push(
      `${at}.method must be "" or one of ${EXCEPTION_METHODS.map((m) => JSON.stringify(m)).join(", ")} (got ${JSON.stringify(method)}).`,
    )
  }
  const exceptionTypeValid =
    exceptionType === "" || getIsOneOf(allowedExceptionTypes, exceptionType)
  if (!exceptionTypeValid) {
    errors.push(
      `${at}.exceptionType must be "" or one of ${allowedExceptionTypes.map((t) => JSON.stringify(t)).join(", ")} (got ${JSON.stringify(exceptionType)}).`,
    )
  }

  if (!alternativesValid || !remediationValid || !methodValid || !exceptionTypeValid) {
    return undefined
  }

  // A false-positive claim rests on re-running the tool. A blank method is an unfinished stub.
  if (
    exceptionType === "validated-false-positive" &&
    method !== "" &&
    method !== "mechanical-reverification"
  ) {
    errors.push(
      `${at}: exceptionType "validated-false-positive" requires method "mechanical-reverification" (a false-positive claim rests on a re-run, not opinion); got method ${JSON.stringify(method)}.`,
    )
    return undefined
  }

  return {
    alternatives,
    remediation,
    method,
    exceptionType,
  }
}

/**
 * Checks that a field is a non-empty string and records a message when it is not, for a registry's `validateRecord`.
 * @param value - a field value.
 * @param at - its path, for the message.
 * @param errors - collects `"<at> must be a non-empty string."`.
 * @returns whether `value` is a non-empty string.
 * @example
 * ```ts
 * import { getIsValidNonEmptyStringField } from "repo-contract/helpers"
 *
 * const errors: string[] = []
 * const raw: Readonly<Record<string, unknown>> = { owner: "" }
 * if (getIsValidNonEmptyStringField(raw.owner, "exceptions[0].owner", errors)) console.log(raw.owner)
 * // errors: ["exceptions[0].owner must be a non-empty string."]
 * ```
 * @remarks
 * Never throws. A value that is not a non-empty string adds one message to `errors` and returns `false`.
 */
export function getIsValidNonEmptyStringField(
  value: unknown,
  at: string,
  errors: string[],
): value is string {
  const valid = typeof value === "string" && value.length > 0
  if (!valid) errors.push(`${at} must be a non-empty string.`)
  return valid
}

/**
 * The `getFieldValue` accessor `evaluateExceptionRecord` takes. A legacy record answers
 * {@link LEGACY_FIELD_VALUE} for a v2 field.
 * @param record - a flat record.
 * @param requirement - the field name.
 * @returns the field's text, or `""`.
 * @example
 * ```ts
 * import { getRecordFieldValue } from "repo-contract/helpers"
 *
 * getRecordFieldValue({ id: "waiver:a", justification: "Reviewed." }, "justification") // "Reviewed."
 * getRecordFieldValue({ id: "waiver:a", version: 1 }, "ruleBroken") // the legacy placeholder
 * ```
 * @remarks
 * Never throws; returns `""` for a record that is not an object.
 */
export function getRecordFieldValue(record: unknown, requirement: string): string {
  if (!getIsPlainObject(record)) return ""
  const value = record[requirement]
  if (typeof value === "string") return value
  const isV2Field = getIsOneOf(EXCEPTION_V2_FIELD_KEYS, requirement)
  return isV2Field && record.version === 1 ? LEGACY_FIELD_VALUE : ""
}

/**
 * Widens typed records to the flat shape `writeExceptionRegistry` takes.
 * @param records - typed records.
 * @returns the same array, typed as flat records.
 * @example
 * ```ts
 * import { flattenExceptionRecords, writeExceptionRegistry } from "repo-contract/helpers"
 *
 * interface Waiver {
 *   readonly id: string
 *   readonly justification: string
 * }
 * const records: readonly Waiver[] = [{ id: "waiver:a", justification: "Reviewed." }]
 * await writeExceptionRegistry({ path: "waivers.json", records: flattenExceptionRecords(records) })
 * ```
 * @remarks
 * Never throws; it returns its argument unchanged.
 */
export function flattenExceptionRecords(
  records: readonly { readonly id: string }[],
): readonly (Record<string, unknown> & { readonly id: string })[] {
  return records
}

/**
 * Judges one finding against its reconciled record. A missing record is `"unmatched"`.
 * @param options - The arguments, as one object.
 * @param options.record - the finding's record, or `undefined`.
 * @param options.classifications - the finding's classifications.
 * @param options.config - the check's policy config.
 * @param options.globalDefault - the check's fallback policy.
 * @returns the verdict and the fields still missing.
 * @example
 * ```ts
 * import { evaluateFindingVerdict } from "repo-contract/helpers"
 *
 * const { verdict, missing } = evaluateFindingVerdict({
 *   record: { id: "socket:left-pad", version: 2, justification: "" },
 *   classifications: [{ group: "socket", category: "high" }],
 *   config: {},
 *   globalDefault: { mode: "exception", requirements: ["justification", "ruleBroken"] },
 * })
 * // verdict "insufficient", missing ["justification", "ruleBroken"]
 * ```
 * @remarks
 * Never throws. A finding with no record gets the verdict `"unmatched"`.
 */
export function evaluateFindingVerdict(options: {
  readonly record: unknown
  readonly classifications: readonly [ExceptionClassification, ...ExceptionClassification[]]
  readonly config: ExceptionPolicyConfig
  readonly globalDefault: ExceptionPolicy
}): {
  readonly verdict: "forbidden" | "insufficient" | "permitted" | "unmatched"
  readonly missing: readonly string[]
} {
  const { record, classifications, config, globalDefault } = options
  if (record === undefined) return { verdict: "unmatched", missing: [] }
  const { verdict, missing } = evaluateExceptionRecord({
    record,
    classifications,
    config,
    globalDefault,
    getFieldValue: getRecordFieldValue,
  })
  return { verdict, missing }
}
