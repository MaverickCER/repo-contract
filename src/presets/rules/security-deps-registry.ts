import path from "node:path"
/**
 * The `createSecurityDepsCheck()` registry policy: no known vulnerability ships in what users install, unless
 * a complete record in the registry accepts it. A record accepts its own severity and every lower
 * one. A `critical` advisory fails whatever its record
 * says. A record whose advisory is gone is stale and fails. An `info` finding never blocks.
 *
 * Each record names one advisory, so a new advisory on the same range needs its own record. A
 * record also names the day its advisory was `published`, and accepts the finding only until that
 * day plus its severity's remediation frame ({@link REMEDIATION_DAYS}).
 */
import {
  EXCEPTION_TYPES,
  EXCEPTION_V2_FIELD_KEYS,
  createEmptyV2Fields,
  evaluateFindingVerdict,
  isCalendarDate,
  getIsExpired,
  getIsValidNonEmptyStringField,
  SECURITY_EXCEPTION_FIELD_KEYS,
  validateSecurityExceptionFields,
} from "../../helpers/exception-record.js"
import type {
  ExceptionRegistrySchema,
  ExceptionV2Fields,
  SecurityExceptionFields,
} from "../../helpers/exception-record.js"
import type { ExceptionPolicy, ExceptionPolicyConfig } from "../../helpers/exception-policy.js"
import type { PersistedExceptionRegistry } from "../../helpers/persist-exception-registry.js"
import type { PolicyFix, PolicyResult } from "../../types.js"
import { getIsOneOf } from "../../parsing/get-is-one-of.js"
import { fixCommand } from "../shared/fix-command.js"

/** An `npm audit` severity, or `"unknown"` for a value npm did not document. */
export type AuditSeverity = "info" | "low" | "moderate" | "high" | "critical" | "unknown"

/** One advisory against one vulnerable package. */
export interface AuditFinding {
  /** `security-deps:<package>@<range>#<advisory>`. */
  readonly id: string
  readonly package: string
  readonly range: string
  /** The advisory's GHSA id or npm number; `via:<names>` when the report names only packages. */
  readonly advisory: string
  readonly severity: AuditSeverity
}

/** One `security-deps.json` record. */
export interface SecurityDepsExceptionRecord
  extends SecurityExceptionFields, Partial<ExceptionV2Fields> {
  readonly id: string
  readonly version: 1 | 2
  readonly justification: string
  readonly package: string
  readonly range: string
  readonly advisory: string
  readonly severity: AuditSeverity
  /** The date the record was first written, `YYYY-MM-DD`. */
  readonly detected: string
  /**
   * The day the advisory was published, `YYYY-MM-DD`; `""` in a new stub. The record accepts its
   * finding until this day plus the severity's frame in {@link REMEDIATION_DAYS}.
   */
  readonly published: string
}

/** A severity a record can accept: every one but `critical`, which never passes, and `info`, which never blocks. */
export type RemediationSeverity = "low" | "moderate" | "high" | "unknown"

/**
 * The days after an advisory's publication within which a finding is remediated, by severity: the
 * table in SECURITY.md. An `unknown` severity is held to the `high` frame.
 */
export const REMEDIATION_DAYS: Readonly<Record<RemediationSeverity, number>> = Object.freeze({
  high: 14,
  moderate: 30,
  low: 90,
  unknown: 14,
})

/** The severities a remediation frame may be given for: every one but `info` and `critical`. */
const REMEDIATION_SEVERITIES: readonly RemediationSeverity[] = [
  "high",
  "moderate",
  "low",
  "unknown",
]

/**
 * @param given - the `remediationDays` option, untrusted.
 * @returns the frames of `REMEDIATION_DAYS`, with each given frame in place of its default.
 * @throws {TypeError} when a frame names another severity or is not a whole number of days from 0 to 365.
 */
export function remediationFrames(given: unknown): Readonly<Record<RemediationSeverity, number>> {
  if (given === undefined) return REMEDIATION_DAYS
  if (!getIsPlainObject(given)) {
    throw new TypeError(
      `createSecurityDepsCheck: remediationDays must be an object, got ${JSON.stringify(given)}.`,
    )
  }
  const frames: Record<RemediationSeverity, number> = { ...REMEDIATION_DAYS }
  for (const [severity, days] of Object.entries(given)) {
    if (!getIsOneOf(REMEDIATION_SEVERITIES, severity)) {
      throw new TypeError(
        `createSecurityDepsCheck: remediationDays has no frame for ${JSON.stringify(severity)}; give high, moderate, low or unknown. A critical advisory is never accepted.`,
      )
    }
    // A fraction, NaN and Infinity all leave a remainder.
    if (typeof days !== "number" || days % 1 !== 0 || days < 0 || days > 365) {
      throw new TypeError(
        `createSecurityDepsCheck: remediationDays.${severity} must be a whole number of days from 0 to 365, got ${JSON.stringify(days)}.`,
      )
    }
    frames[severity] = days
  }
  return Object.freeze(frames)
}

const SEVERITIES: readonly AuditSeverity[] = [
  "info",
  "low",
  "moderate",
  "high",
  "critical",
  "unknown",
]

/** Every field a record must fill before it accepts an advisory. */
export const SECURITY_DEPS_REQUIREMENTS = [
  "justification",
  ...SECURITY_EXCEPTION_FIELD_KEYS,
  ...EXCEPTION_V2_FIELD_KEYS,
] as const

/** A `critical` advisory is fixed or removed, never excused; every lower one needs a full record. */
export const SECURITY_DEPS_POLICY: ExceptionPolicyConfig = {
  "security-deps": {
    default: { mode: "exception", requirements: [...SECURITY_DEPS_REQUIREMENTS] },
    rules: { critical: { mode: "forbidden" } },
  },
}

const FALLBACK_POLICY: ExceptionPolicy = {
  mode: "exception",
  requirements: [...SECURITY_DEPS_REQUIREMENTS],
}

/**
 * @param value - a candidate value.
 * @returns whether it is a non-`null`, non-array object.
 */
function getIsPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * Validates `security-deps:` records: the security fields, the v2 fields and `package`, `range`
 * and `severity`. Every exception type is accepted.
 */
export const SECURITY_DEPS_EXCEPTION_SCHEMA: ExceptionRegistrySchema<SecurityDepsExceptionRecord> =
  {
    namespace: "security-deps:",
    metadataKeys: [
      ...SECURITY_EXCEPTION_FIELD_KEYS,
      "package",
      "range",
      "advisory",
      "severity",
      "detected",
      "published",
    ],
    validateRecord: ({ core, raw, index, errors }) => {
      const at = `exceptions[${String(index)}]`
      const security = validateSecurityExceptionFields({
        raw,
        index,
        allowedExceptionTypes: EXCEPTION_TYPES,
        errors,
      })
      const { package: pkg, range, advisory, severity, detected, published } = raw
      if (advisory === undefined) {
        errors.push(
          `${at} names no advisory. A record now covers one advisory, as security-deps:<package>@<range>#<advisory>. Delete it and run the check again, then fill in the new record.`,
        )
        return undefined
      }
      const pkgValid = getIsValidNonEmptyStringField(pkg, `${at}.package`, errors)
      const rangeValid = getIsValidNonEmptyStringField(range, `${at}.range`, errors)
      const advisoryValid = getIsValidNonEmptyStringField(advisory, `${at}.advisory`, errors)
      const detectedValid = isCalendarDate(detected)
      if (!detectedValid) {
        errors.push(
          `${at}.detected must be a date written YYYY-MM-DD (got ${JSON.stringify(detected)}).`,
        )
      }
      const publishedValid = published === "" || isCalendarDate(published)
      if (!publishedValid) {
        errors.push(
          `${at}.published must be the advisory's publication date written YYYY-MM-DD, or "" until it is known (got ${JSON.stringify(published)}).`,
        )
      }
      const knownSeverity = getIsOneOf(SEVERITIES, severity) ? severity : undefined
      if (knownSeverity === undefined) {
        errors.push(
          `${at}.severity must be one of ${SEVERITIES.map((s) => JSON.stringify(s)).join(", ")} (got ${JSON.stringify(severity)}).`,
        )
      }
      if (security === undefined || !pkgValid || !rangeValid || knownSeverity === undefined) {
        return undefined
      }

      if (!advisoryValid || !detectedValid || !publishedValid) return undefined

      const derived = securityDepsExceptionId({ package: pkg, range, advisory })
      if (derived !== core.id) {
        errors.push(
          `${at}.id ${JSON.stringify(core.id)} does not match the id derived from its own package, range and advisory (${JSON.stringify(derived)}).`,
        )
        return undefined
      }
      return {
        id: core.id,
        version: 1,
        justification: core.justification,
        ...security,
        package: pkg,
        range,
        advisory,
        severity: knownSeverity,
        detected,
        published,
      }
    },
  }

/**
 * @param finding - the vulnerable package and advisory.
 * @param finding.package - its name.
 * @param finding.range - the vulnerable range npm reports.
 * @param finding.advisory - the advisory's id.
 * @returns `security-deps:<package>@<range>#<advisory>`, stable while both are reported.
 */
export function securityDepsExceptionId(finding: {
  readonly package: string
  readonly range: string
  readonly advisory: string
}): string {
  return `security-deps:${finding.package}@${finding.range}#${finding.advisory}`
}

/**
 * A report npm could not finish (a registry or network error) has an `error` and no
 * `vulnerabilities`. Reading it as zero findings would turn a failed scan into a pass.
 * @param report - the parsed `npm audit --json` output.
 * @returns why the report cannot be judged, or `undefined` for a completed report.
 */
export function auditReportProblem(report: unknown): string | undefined {
  if (!getIsPlainObject(report)) return "npm audit produced invalid JSON report data."
  const { error, vulnerabilities } = report
  if (error !== undefined && error !== null) {
    const detail = getIsPlainObject(error)
      ? [error.code, error.summary].filter((part) => typeof part === "string").join(": ")
      : ""
    return `npm audit could not complete the scan${detail === "" ? "" : `: ${detail}`}.`
  }
  if (!getIsPlainObject(vulnerabilities)) {
    return 'npm audit\'s report has no "vulnerabilities" object, so the scan may not have completed.'
  }
  return undefined
}

/**
 * @param value - a severity as npm wrote it.
 * @param fallback - what to read when it is not a documented one.
 * @returns the severity.
 */
function severityOf(value: unknown, fallback: AuditSeverity): AuditSeverity {
  return getIsOneOf(SEVERITIES, value) ? value : fallback
}

/**
 * @param entry - one `via` entry that is an advisory.
 * @returns its GHSA id (the last part of its URL), else npm's number, else `"unknown"`.
 */
function advisoryId(entry: Readonly<Record<string, unknown>>): string {
  const { url, source } = entry
  const fromUrl = typeof url === "string" ? url.slice(url.lastIndexOf("/") + 1) : ""
  if (fromUrl !== "") return fromUrl
  return typeof source === "number" || typeof source === "string" ? String(source) : "unknown"
}

/**
 * @param vulnerability - one package's entry in the report.
 * @returns each advisory it names with its severity. A package vulnerable through another one
 * also gets a `via:<names>` entry, so that path is recorded too.
 */
function advisoriesOf(
  vulnerability: Readonly<Record<string, unknown>>,
): readonly (readonly [string, AuditSeverity])[] {
  const severity = severityOf(vulnerability.severity, "unknown")
  const via: readonly unknown[] = Array.isArray(vulnerability.via) ? vulnerability.via : []
  const named = via
    .filter(getIsPlainObject)
    .map((entry) => [advisoryId(entry), severityOf(entry.severity, severity)] as const)
  const packages = via.filter((entry): entry is string => typeof entry === "string").sort()
  if (named.length > 0 && packages.length === 0) return [...new Map(named)]
  const through = packages.length > 0 ? `via:${packages.join(",")}` : "unknown"
  return [...new Map([...named, [through, severity] as const])]
}

/**
 * @param report - the parsed `npm audit --json` output.
 * @returns one finding per advisory of each vulnerable package, `info` included.
 */
export function normalizeAuditFindings(report: unknown): readonly AuditFinding[] {
  const vulnerabilities = getIsPlainObject(report) ? report.vulnerabilities : undefined
  if (!getIsPlainObject(vulnerabilities)) return []
  return Object.entries(vulnerabilities).flatMap(([name, vulnerability]) => {
    const entry = getIsPlainObject(vulnerability) ? vulnerability : {}
    const range = typeof entry.range === "string" && entry.range !== "" ? entry.range : "unknown"
    return advisoriesOf(entry).map(([advisory, severity]) => ({
      id: securityDepsExceptionId({ package: name, range, advisory }),
      package: name,
      range,
      advisory,
      severity,
    }))
  })
}

/**
 * @param finding - a finding with no record yet.
 * @param id - its id.
 * @returns a blank `version: 2` record.
 */
export function createSecurityDepsStub(
  finding: AuditFinding,
  id: string,
): SecurityDepsExceptionRecord {
  return {
    id,
    version: 2,
    justification: "",
    alternatives: "",
    remediation: "",
    method: "",
    exceptionType: "",
    ...createEmptyV2Fields(),
    package: finding.package,
    range: finding.range,
    advisory: finding.advisory,
    severity: finding.severity,
    detected: new Date().toISOString().slice(0, 10),
    published: "",
  }
}

/**
 * Whether a record was written for a milder advisory than npm reports now. The id names the advisory, not
 * its severity, so an escalated advisory keeps its old record.
 * @param recorded - the severity the record accepted.
 * @param reported - the severity npm reports now.
 * @returns `true` when the record no longer covers the advisory.
 */
function recordedBelow(recorded: AuditSeverity, reported: AuditSeverity): boolean {
  // `unknown` sorts last in SEVERITIES, so a known severity never outranks it. A record of it
  // still covers only itself, since nobody knew what it accepted.
  return (
    SEVERITIES.indexOf(recorded) < SEVERITIES.indexOf(reported) ||
    (recorded === "unknown" && reported !== "unknown")
  )
}

/**
 * @param finding - one blocking finding.
 * @param record - its record, if the registry holds one.
 * @param frames - remediation days by severity.
 * @param today - the date to judge on, `YYYY-MM-DD` in UTC.
 * @returns why the finding fails, and whether filling in its record could fix that, or
 * `undefined` when its record accepts it.
 */
function findingProblem(
  finding: AuditFinding,
  record: SecurityDepsExceptionRecord | undefined,
  frames: Readonly<Record<RemediationSeverity, number>>,
  today: string,
): { readonly detail: string; readonly fillable: boolean } | undefined {
  const fillable = (detail: string) => ({ detail, fillable: true })
  const upgrade = (detail: string) => ({ detail, fillable: false })
  if (record === undefined) return fillable("no exception record.")
  if (getIsExpired(record.expires)) {
    return fillable(
      `the record is incomplete: it expired on ${String(record.expires)}. Review it and set a later date.`,
    )
  }
  const { verdict, missing } = evaluateFindingVerdict({
    record,
    classifications: [{ group: "security-deps", category: finding.severity }],
    config: SECURITY_DEPS_POLICY,
    globalDefault: FALLBACK_POLICY,
  })
  if (verdict === "forbidden") {
    return upgrade("a critical advisory is never waivable; upgrade or remove the package.")
  }
  const gaps = [...missing, ...(record.published === "" ? ["published"] : [])]
  if (gaps.length > 0) {
    return fillable(
      `the record is incomplete (missing: ${gaps.join(", ")}).${record.published === "" ? publishedHint(finding.advisory) : ""}`,
    )
  }
  if (recordedBelow(record.severity, finding.severity)) {
    return fillable(
      `the record is incomplete: it accepts a ${record.severity} advisory, and npm audit now reports ${finding.severity}. Review it, then set its severity to ${finding.severity}.`,
    )
  }
  // A blocking finding is never `info`, and `critical` returned above.
  const days = frames[finding.severity as RemediationSeverity]
  const due = lastDay(record.published, days)
  return today > due
    ? upgrade(
        `the record is past its remediation time frame. A ${finding.severity} advisory is remediated within ${String(days)} days; this one was published on ${record.published}, so the last day was ${due}. Upgrade, replace or remove the package.`,
      )
    : undefined
}

/**
 * @param advisory - a finding's advisory id.
 * @returns how to fill in a blank `published`, naming where a GHSA id's page is.
 */
function publishedHint(advisory: string): string {
  const where = advisory.startsWith("GHSA-")
    ? `, as ${advisory}'s page in the GitHub Advisory Database gives it; \`npm audit\` prints the link.`
    : ", as its advisory page gives it."
  return ` Set published to the day the advisory was published, YYYY-MM-DD${where}`
}

/**
 * @param published - a calendar date, `YYYY-MM-DD`.
 * @param days - the frame.
 * @returns the last day, `YYYY-MM-DD`, a record published then accepts its finding.
 */
function lastDay(published: string, days: number): string {
  return new Date(Date.parse(`${published}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10)
}

/** Where `repo-contract except` looks for a record unless it is told `--dir`. */
const EXCEPT_DIRECTORY = ".repo-contract/exceptions"
const DEFAULT_REGISTRY_PATH = `${EXCEPT_DIRECTORY}/security-deps.json`

/**
 * @param id - the record to fill in.
 * @param registryPath - the registry it lives in, repository-relative.
 * @returns the `repo-contract except` command for it, with `--dir` when the registry is elsewhere.
 */
function exceptFix(id: string, registryPath: string): PolicyFix | undefined {
  const directory = path.posix.dirname(registryPath.replaceAll("\\", "/"))
  const dir = directory === EXCEPT_DIRECTORY ? [] : ["--dir", directory]
  return fixCommand(["npx", "repo-contract", "except", id, ...dir])
}

const NOTHING_FOUND =
  "Runtime dependency policy passed. 0 critical, 0 high, 0 moderate, and 0 low vulnerabilities were found."

/**
 * Judges the findings against the reconciled registry. A `critical` advisory fails whatever its
 * record says. A lower one passes only with a complete record of the same or a higher severity. A
 * stale record fails. A record past its remediation time frame fails. `info` is reported and never
 * blocks.
 * @param findings - this run's findings.
 * @param registry - the registry after reconciliation.
 * @param frames - remediation days by severity, over {@link REMEDIATION_DAYS}.
 * @param now - the clock; days are counted in UTC.
 * @param registryPath - the registry's repository-relative path, for the `except` command in `fix`.
 * @returns the verdict. A failure's `fix` runs `repo-contract except` on the first record that
 * filling in could settle; it is absent when every problem needs an upgrade.
 */
export function judgeAuditFindings(
  findings: readonly AuditFinding[],
  registry: PersistedExceptionRegistry<SecurityDepsExceptionRecord>,
  frames: Readonly<Partial<Record<RemediationSeverity, number>>> = REMEDIATION_DAYS,
  now: Date = new Date(),
  registryPath: string = DEFAULT_REGISTRY_PATH,
): PolicyResult {
  const days = { ...REMEDIATION_DAYS, ...frames }
  const today = now.toISOString().slice(0, 10)
  const recordsById = new Map(registry.activeRecords.map((record) => [record.id, record]))
  const blocking = findings.filter((finding) => finding.severity !== "info")
  const problems: string[] = []
  let firstFillable: string | undefined
  for (const finding of blocking) {
    const problem = findingProblem(finding, recordsById.get(finding.id), days, today)
    if (problem === undefined) continue
    problems.push(`- ${finding.id} [${finding.severity}]: ${problem.detail}`)
    if (problem.fillable) firstFillable ??= finding.id
  }
  for (const record of registry.staleRecords) {
    problems.push(
      `- ${JSON.stringify(record.id)} is stale: npm audit no longer reports it; delete this record.`,
    )
  }

  if (problems.length > 0) {
    const fix = firstFillable === undefined ? undefined : exceptFix(firstFillable, registryPath)
    return {
      outcome: "fail",
      rationale: [
        `${String(problems.length)} npm audit finding(s) or stale record(s) need attention:`,
        ...problems,
      ].join("\n"),
      ...(fix === undefined ? {} : { fix }),
    }
  }

  const info = findings.length - blocking.length
  if (info > 0) {
    const accepted =
      blocking.length > 0
        ? `${String(blocking.length)} npm audit finding(s), each accepted by a complete exception record.`
        : "0 blocking npm audit finding(s) remain."
    return {
      outcome: "warn",
      rationale: `${accepted} ${String(info)} info-severity finding(s) remain and never block.`,
    }
  }
  if (blocking.length === 0) return { outcome: "pass", rationale: NOTHING_FOUND }
  return {
    outcome: "pass",
    rationale: `${String(blocking.length)} npm audit finding(s), each accepted by a complete exception record.`,
  }
}
