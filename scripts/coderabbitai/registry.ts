import { createHash } from "node:crypto"
import type { CoderabbitExceptionRecord, NormalizedFinding } from "./evidence-types.js"
import {
  EXCEPTION_TYPES,
  SECURITY_EXCEPTION_FIELD_KEYS,
  validateSecurityExceptionFields,
} from "../../src/helpers/index.js"
import type { ExceptionRegistrySchema, ExceptionType } from "../../src/helpers/index.js"

export type { CoderabbitExceptionRecord } from "./evidence-types.js"

const SEVERITY_VALUES = new Set(["critical", "major", "minor", "unknown"])

/**
 * `"validated-false-positive"` is excluded from a CodeRabbit exception's allowed set. Unlike with
 * a deterministic scanner, there is no more-authoritative tool to mechanically re-run. Nothing can
 * confirm that an AI-generated finding "doesn't apply". A CodeRabbit finding judged
 * incorrect is still only ever dismissed via `"accepted-risk"` / `"tooling-limitation"` / etc.,
 * backed by `method: "independent-human-review"`.
 */
export const CODERABBIT_EXCEPTION_TYPES: readonly ExceptionType[] = EXCEPTION_TYPES.filter(
  (type) => type !== "validated-false-positive",
)

/**
 * The check-namespaced semantic identity of one CodeRabbit finding:
 * `coderabbit:<file>:<severity>:<64-hex sha256 of the trimmed summary>`. Injective over a run
 * (two findings with identical file+severity+summary are true duplicates); churns across a
 * re-review whose summary prose changed.
 * @param finding - The finding's (or record's) identity fields.
 * @param finding.file - The finding's file path, verbatim from CodeRabbit.
 * @param finding.severity - The normalized severity tier.
 * @param finding.summary - The finding's descriptive text (hashed into the id).
 * @returns The semantic id.
 */
export function deriveCoderabbitExceptionId(finding: {
  readonly file: string
  readonly severity: string
  readonly summary: string
}): string {
  const hash = createHash("sha256").update(finding.summary.trim()).digest("hex")
  return `coderabbit:${finding.file}:${finding.severity}:${hash}`
}

/** The hash a record written before full-length ids carries: the first 12 hex digits. */
const LEGACY_HASH = /^[0-9a-f]{12}$/

/**
 * Whether a record's id names the finding `derived` identifies: the same full id, or a legacy id
 * whose 12-hex hash starts the full one, with the same file and severity.
 * @param id - the record's id as written in coderabbit.json.
 * @param derived - the full id derived from the record's own file, severity and summary.
 * @returns `true` when the record matches.
 */
function getIsCoderabbitIdMatch(id: string, derived: string): boolean {
  if (id === derived) return true
  const stem = derived.slice(0, derived.lastIndexOf(":") + 1)
  return id.startsWith(stem) && LEGACY_HASH.test(id.slice(stem.length)) && derived.startsWith(id)
}

/**
 * Builds a fresh, blank exception record for a finding with no matching record yet.
 * @param finding - The unmatched finding.
 * @param id - The canonical id `reconcileExceptions` computed (equals `finding.id`).
 * @returns The blank stub record.
 */
export function createCoderabbitStub(
  finding: NormalizedFinding,
  id: string,
): CoderabbitExceptionRecord {
  return {
    id,
    version: 1,
    justification: "",
    alternatives: "",
    remediation: "",
    method: "",
    exceptionType: "",
    file: finding.file,
    severity: finding.severity,
    summary: finding.summary,
  }
}

/** The per-registry schema for coderabbit.json. */
export const CODERABBIT_EXCEPTION_SCHEMA: ExceptionRegistrySchema<CoderabbitExceptionRecord> = {
  namespace: "coderabbit:",
  metadataKeys: [...SECURITY_EXCEPTION_FIELD_KEYS, "file", "severity", "summary"],
  validateRecord({ core, raw, index, errors }) {
    const at = `exceptions[${String(index)}]`
    const { file, severity, summary } = raw

    const fileValid = typeof file === "string" && file.length > 0
    if (!fileValid) errors.push(`${at}.file must be a non-empty string.`)
    const severityValid = typeof severity === "string" && SEVERITY_VALUES.has(severity)
    if (!severityValid) {
      errors.push(
        `${at}.severity must be one of ${[...SEVERITY_VALUES].map((s) => JSON.stringify(s)).join(", ")} (got ${JSON.stringify(severity)}).`,
      )
    }
    const summaryValid = typeof summary === "string" && summary.length > 0
    if (!summaryValid) errors.push(`${at}.summary must be a non-empty string.`)

    const security = validateSecurityExceptionFields({
      raw,
      index,
      allowedExceptionTypes: CODERABBIT_EXCEPTION_TYPES,
      errors,
    })
    if (security?.method === "mechanical-reverification") {
      errors.push(
        `${at}.method must be "independent-human-review" for a CodeRabbit waiver. No tool this check can re-run substantiates dismissing an AI-generated finding (specs/exceptions.md).`,
      )
      return undefined
    }

    if (!fileValid || !severityValid || !summaryValid || security === undefined) return undefined

    const identity = { file: file, severity: severity, summary: summary }
    const derived = deriveCoderabbitExceptionId(identity)
    if (!getIsCoderabbitIdMatch(core.id, derived)) {
      errors.push(
        `${at}.id ${JSON.stringify(core.id)} does not match the id derived from its own file/severity/summary (${JSON.stringify(derived)}).`,
      )
      return undefined
    }

    // A legacy 12-hex id loads as the full id, so the next write stores the full form.
    return {
      id: derived,
      version: 1,
      justification: core.justification,
      ...security,
      file: file,
      severity: severity as CoderabbitExceptionRecord["severity"],
      summary: summary,
    }
  },
}
