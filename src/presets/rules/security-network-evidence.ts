import { getIsObject } from "../../parsing/get-is-object.js"
import {
  evaluateExceptionRecord,
  type ExceptionClassification,
  type ExceptionPolicy,
  type ExceptionPolicyConfig,
} from "../../helpers/exception-policy.js"
import { getRecordFieldValue, validateExceptionRegistry } from "../../helpers/exception-record.js"
import { NETWORK_EXCEPTION_SCHEMA } from "../../helpers/security-network-scan.js"
import type {
  NetworkCapabilityFinding,
  NetworkExceptionRecord,
  NetworkScanEvidence,
} from "../../helpers/security-network-scan.js"
import type { PolicyResult } from "../../types.js"

/** The record fields a waived network capability must fill in. */
export const VALID_SECURITY_NETWORK_REQUIREMENTS = [
  "justification",
  "alternatives",
  "remediation",
  "method",
  "exceptionType",
] as const

const WAIVABLE: ExceptionPolicy = {
  mode: "exception",
  requirements: [...VALID_SECURITY_NETWORK_REQUIREMENTS],
}

/**
 * The network policy. A capability kind the policy does not name is forbidden. Each kind it names
 * is permitted once its record has every field in {@link VALID_SECURITY_NETWORK_REQUIREMENTS}.
 */
export const securityNetworkPolicy: ExceptionPolicyConfig = {
  "security-network": {
    default: { mode: "forbidden" },
    rules: {
      "restricted-module-import": WAIVABLE,
      "restricted-named-import": WAIVABLE,
      "restricted-global-usage": WAIVABLE,
      "dynamic-import-non-literal-specifier": WAIVABLE,
    },
  },
}

/** Used only for a group other than `"security-network"`. It stays forbidden so a wrong wiring fails closed. */
const SECURITY_NETWORK_GLOBAL_DEFAULT_POLICY: ExceptionPolicy = { mode: "forbidden" }

/**
 * @param value - the value the scan printed, untrusted.
 * @returns whether it has the fields the verdict reads.
 */
export function isNetworkScanEvidence(value: unknown): value is NetworkScanEvidence {
  return (
    getIsObject(value) &&
    typeof value.registryPath === "string" &&
    typeof value.filesScanned === "number" &&
    Array.isArray(value.findings) &&
    getIsObject(value.activeExceptions) &&
    Array.isArray(value.staleExceptions) &&
    Array.isArray(value.scaffoldedIds)
  )
}

/**
 * @param finding - a finding.
 * @param record - its reconciled record, already validated, so each field is the record's own text.
 * @returns the verdict and the fields the record still lacks.
 */
function evaluateFinding(
  finding: NetworkCapabilityFinding,
  record: NetworkExceptionRecord,
): {
  readonly verdict: "forbidden" | "insufficient" | "permitted"
  readonly missing: readonly string[]
} {
  const classifications: readonly [ExceptionClassification, ...ExceptionClassification[]] = [
    { group: "security-network", category: finding.capability },
  ]
  const determinant = evaluateExceptionRecord({
    record,
    classifications,
    config: securityNetworkPolicy,
    globalDefault: SECURITY_NETWORK_GLOBAL_DEFAULT_POLICY,
    getFieldValue: getRecordFieldValue,
  })
  return { verdict: determinant.verdict, missing: determinant.missing }
}

/**
 * @param finding - a finding.
 * @returns `file:line:column [capability] detail`.
 */
function renderFinding(finding: NetworkCapabilityFinding): string {
  return `${finding.file}:${String(finding.line)}:${String(finding.column)} [${finding.capability}] ${finding.detail}`
}

/**
 * Judges the network scan's evidence. Every finding needs a complete exception record, a record
 * whose finding is gone is stale, and a scan that read no file never passes.
 * @param evidence - what the scan printed.
 * @param sources - the scanned folders, for the messages.
 * @returns the verdict.
 */
export function evaluateNetworkEvidence(
  evidence: NetworkScanEvidence,
  sources: readonly string[],
): PolicyResult {
  const where = sources.map((source) => `${source}/`).join(", ")

  if (evidence.registryError !== undefined) {
    return {
      outcome: "fail",
      rationale: [
        `${evidence.registryPath} failed to load or reconcile and was left unchanged:`,
        ...evidence.registryError.map((e) => `- ${e}`),
      ].join("\n"),
    }
  }

  const activeRecords = Object.values(evidence.activeExceptions)
  const revalidated = validateExceptionRegistry(
    [...activeRecords, ...evidence.staleExceptions],
    NETWORK_EXCEPTION_SCHEMA,
  )
  if (!revalidated.ok) {
    return {
      outcome: "fail",
      rationale: [
        "security-network evidence failed independent registry validation:",
        ...revalidated.errors.map((e) => `- ${e}`),
      ].join("\n"),
    }
  }

  if (evidence.filesScanned === 0) {
    return {
      outcome: "fail",
      rationale: `security-network scan reported zero files scanned under ${where}. A clean result from an empty scan is not evidence of a network-free surface. Check the scan's file discovery.`,
    }
  }

  const findingIds = evidence.findings.map((finding) => finding.id)
  const active = new Map(Object.entries(evidence.activeExceptions))
  const bijectionErrors: string[] = []
  if (new Set(findingIds).size !== findingIds.length) {
    bijectionErrors.push("evidence.findings contains duplicate ids.")
  }
  const determinants: ({
    readonly finding: (typeof evidence.findings)[number]
  } & ReturnType<typeof evaluateFinding>)[] = []
  for (const finding of evidence.findings) {
    const record = active.get(finding.id)
    if (record === undefined) {
      bijectionErrors.push(`finding ${JSON.stringify(finding.id)} has no active exception record.`)
    } else {
      determinants.push({ finding, ...evaluateFinding(finding, record) })
    }
  }
  for (const id of active.keys()) {
    if (!findingIds.includes(id)) {
      bijectionErrors.push(`active exception ${JSON.stringify(id)} matches no finding.`)
    }
  }
  if (bijectionErrors.length > 0) {
    return {
      outcome: "fail",
      rationale: [
        "security-network evidence broke the findings <-> activeExceptions bijection:",
        ...bijectionErrors.map((e) => `- ${e}`),
      ].join("\n"),
    }
  }

  const staleLines = evidence.staleExceptions.map(
    (record) =>
      `- Stale exception in ${evidence.registryPath}: ${JSON.stringify(record.id)}. Its finding is gone; delete this entry.`,
  )
  const scanned = `${String(evidence.filesScanned)} file(s) under ${where}`

  if (evidence.findings.length === 0) {
    if (staleLines.length === 0) {
      return {
        outcome: "pass",
        rationale: `No prohibited network capability found across ${scanned}.`,
      }
    }
    return {
      outcome: "fail",
      rationale: [
        `No prohibited network capability found across ${scanned}, but the registry has stale records:`,
        ...staleLines,
      ].join("\n"),
    }
  }

  const offenders = determinants.filter((d) => d.verdict !== "permitted")

  if (offenders.length === 0 && staleLines.length === 0) {
    return {
      outcome: "pass",
      rationale: `Every network capability finding across ${scanned} is backed by a complete exception record (${String(evidence.findings.length)} finding(s)).`,
    }
  }

  const offenderLines = offenders.map((d) => {
    const detail =
      d.verdict === "forbidden"
        ? "forbidden by policy (no waiver path for this capability kind)"
        : `exception incomplete (missing: ${d.missing.join(", ")})`
    return `- ${renderFinding(d.finding)}: ${detail}`
  })

  return {
    outcome: "fail",
    rationale: [
      `${String(offenders.length + evidence.staleExceptions.length)} prohibited/unverifiable network capability finding(s) or stale record(s) across ${String(evidence.filesScanned)} file(s) scanned under ${where}:`,
      ...offenderLines,
      ...staleLines,
      `${where} must never perform network I/O directly. A reviewed exception requires a complete record in ${evidence.registryPath} (justification, alternatives, remediation, method, exceptionType).`,
    ].join("\n"),
  }
}
