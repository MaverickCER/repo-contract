import { createExceptionRegistryStandardSchema } from "../helpers/exception-record.js"
import { exitsWith, reportOf, requiringExit } from "./shared/tool-run.js"
import { loadAndReconcileExceptionRegistry } from "../helpers/persist-exception-registry.js"
import { inCheckDirectory } from "./shared/check-files.js"
import type { CheckDefinitionConfig, PolicyResult } from "../types.js"
import {
  auditReportProblem,
  createSecurityDepsStub,
  judgeAuditFindings,
  normalizeAuditFindings,
  remediationFrames,
  SECURITY_DEPS_EXCEPTION_SCHEMA,
} from "./rules/security-deps-registry.js"
import type { RemediationSeverity } from "./rules/security-deps-registry.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { ownOptions } from "./rules/option-checks.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { ownFields } from "../parsing/own-fields.js"

interface NpmAuditVulnerabilityCounts {
  readonly info: number
  readonly low: number
  readonly moderate: number
  readonly high: number
  readonly critical: number
}

/**
 * Reads npm audit's severity counts. Every count comes from untrusted parsed JSON: a proxy registry, a future npm
 * format or a truncated report can leave one out, and `undefined + n` is `NaN`, which would turn reported
 * vulnerabilities into a "0 of everything" pass. So each must be a finite number before the summary is trusted.
 * @param summary - the report's `metadata.vulnerabilities`.
 * @returns the counts, or the first severity whose count is missing or not a finite number.
 */
function readCounts(
  summary: Readonly<Record<PropertyKey, unknown>>,
): NpmAuditVulnerabilityCounts | keyof NpmAuditVulnerabilityCounts {
  const count = (severity: string): number | undefined => {
    const value = summary[severity]
    return typeof value === "number" && Number.isFinite(value) ? value : undefined
  }
  const info = count("info")
  if (info === undefined) return "info"
  const low = count("low")
  if (low === undefined) return "low"
  const moderate = count("moderate")
  if (moderate === undefined) return "moderate"
  const high = count("high")
  if (high === undefined) return "high"
  const critical = count("critical")
  if (critical === undefined) return "critical"
  return { info, low, moderate, high, critical }
}

/**
 * @param name - the vulnerable package.
 * @param entry - its entry in the report's `vulnerabilities`, read as untrusted data.
 * @returns one line naming its severity, whether it is direct, its range and whether a fix is available.
 */
function advisoryLine(name: string, entry: unknown): string {
  const advisory: Readonly<Record<PropertyKey, unknown>> = getIsObject(entry) ? entry : {}
  const severity = typeof advisory.severity === "string" ? advisory.severity : "unknown"
  const dependencyType = advisory.isDirect === true ? "direct" : "transitive"
  const range =
    typeof advisory.range === "string" && advisory.range !== "" ? ` range=${advisory.range}` : ""
  const fix =
    advisory.fixAvailable === true
      ? " fix available"
      : advisory.fixAvailable
        ? " remediation available"
        : " no automatic fix available"
  return `${name}: ${severity} (${dependencyType})${range};${fix}`
}

/**
 * @param report - a parsed `npm audit --json` report.
 * @returns whether it lists a vulnerable package or counts one.
 */
function getHasAdvisories(report: Record<string, unknown>): boolean {
  const metadata = report.metadata
  const counts = getIsObject(metadata) ? metadata.vulnerabilities : undefined
  const advisories = report.vulnerabilities
  return (
    (getIsObject(advisories) && Object.keys(advisories).length > 0) ||
    (getIsObject(counts) &&
      Object.values(counts).some((count) => typeof count === "number" && count > 0))
  )
}

// --omit=dev evaluates only the dependency graph shipped to consumers.
// Development dependency vulnerabilities remain evidence but do not block
// this runtime security contract. The blocking threshold is repository
// policy rather than an opinion imposed by repo-contract.
//
// No missing-dependency check here (see shared/missing-dependency.ts's
// doc comment). This preset shells out to `npm` itself, which cannot be
// "missing" in any environment capable of running `npm run <script>` at
// all. The exception is intentional, not an oversight.
/** Options accepted by {@link createSecurityDepsCheck}. */
export interface SecurityDepsOptions {
  /**
   * The exception registry, such as `".repo-contract/exceptions/security-deps.json"`. With one, a
   * `critical` advisory still fails, and a lower one passes only while a complete record accepts
   * it. The check writes a blank record for each new advisory and fails on a record whose advisory
   * is gone. An `info` finding warns and gets no record. A relative path is relative to the
   * check's `cwd`, where `npm audit` runs. Defaults to `false`: no registry, so any low,
   * moderate, high or critical advisory fails.
   * @defaultValue `false`
   */
  readonly registry?: string | false
  /**
   * Days after an advisory's publication that a record may accept it, by severity, in place of
   * the defaults: `high` 14, `moderate` 30, `low` 90, `unknown` 14. Whole numbers from 0 to 365.
   * Needs a `registry`: a record names its advisory's `published` day, and from the day after its
   * frame ends the check fails until the package is upgraded, replaced or removed.
   * @defaultValue `REMEDIATION_DAYS`: `high` 14, `moderate` 30, `low` 90, `unknown` 14
   */
  readonly remediationDays?: Readonly<
    Partial<Record<"high" | "moderate" | "low" | "unknown", number>>
  >
}

/**
 * Dependency vulnerability scanning via `npm audit`.
 * @param options - configuration for this check; see {@link SecurityDepsOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @example
 * ```ts
 * import { createSecurityDepsCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   "security-deps": createSecurityDepsCheck({
 *     registry: ".repo-contract/exceptions/security-deps.json",
 *     remediationDays: { high: 7 },
 *   }),
 * }
 * ```
 * @beta
 */
export function createSecurityDepsCheck(options: SecurityDepsOptions = {}): CheckDefinitionConfig {
  options = ownOptions("createSecurityDepsCheck", options)
  const { registry = false, remediationDays } = options
  if (remediationDays !== undefined && registry === false) {
    throw new TypeError(
      "createSecurityDepsCheck: remediationDays needs a registry; without one every low, moderate, high or critical advisory fails at once.",
    )
  }
  const frames = remediationFrames(remediationDays)
  if (registry !== false) return securityDepsWithRegistry(registry, frames)
  return withFixOnFail(
    {
      run: ["npm", "audit", "--omit=dev", "--offline=false", "--json"],
      output: { format: "json" },
      policy: requiringExit(
        "npm audit",
        ({ result }) => exitsWith(getHasAdvisories(reportOf(result))),
        ({ result }) => {
          const terminated = checkTerminatedAbnormally(result, "npm audit")
          if (terminated) return terminated

          if (!result.output?.success) {
            return { outcome: "fail", rationale: "npm audit output could not be parsed as JSON." }
          }

          // `output.success` only means `JSON.parse` didn't throw: valid JSON of an
          // unexpected shape (`null`, a primitive) must fail cleanly, not throw
          // `.metadata` out of the policy.
          const value: unknown = ownFields(result.output.value)
          if (!getIsObject(value)) {
            return { outcome: "fail", rationale: "npm audit produced invalid JSON report data." }
          }

          const metadata = value.metadata
          const summary = getIsObject(metadata) ? metadata.vulnerabilities : undefined

          if (!getIsObject(summary)) {
            return {
              outcome: "fail",
              rationale: "npm audit produced no vulnerability summary.",
            }
          }

          const vulnerabilities = readCounts(summary)
          if (typeof vulnerabilities === "string") {
            return {
              outcome: "fail",
              rationale: `npm audit's vulnerability summary is missing a numeric "${vulnerabilities}" count, so the report could not be evaluated.`,
            }
          }

          const blocking =
            vulnerabilities.low +
            vulnerabilities.moderate +
            vulnerabilities.high +
            vulnerabilities.critical

          if (blocking > 0) {
            const advisories = value.vulnerabilities
            const details = Object.entries(getIsObject(advisories) ? advisories : {})
              .map(([name, entry]) => advisoryLine(name, entry))
              .sort()

            return {
              outcome: "fail",
              rationale: [
                `npm audit found ${String(blocking)} runtime vulnerability(ies):`,
                ...details.map((detail: string) => `- ${detail}`),
              ].join("\n"),
            }
          }

          // `info`-severity findings are excluded from the blocking count above
          // (they were never part of this policy's pass/fail contract). But a pass
          // built on top of unresolved info-level findings is still worth
          // surfacing explicitly, rather than silently folding into an unqualified
          // pass.
          if (vulnerabilities.info > 0) {
            return {
              outcome: "warn",
              rationale: `Runtime dependency policy passed. 0 critical, 0 high, 0 moderate, and 0 low vulnerabilities were found. ${String(vulnerabilities.info)} info-severity finding(s) remain and are non-blocking under repository policy.`,
            }
          }

          return {
            outcome: "pass",
            rationale:
              "Runtime dependency policy passed. 0 critical, 0 high, 0 moderate, and 0 low vulnerabilities were found.",
          }
        },
      ),
    },
    guideFix("presets"),
  )
}

const REGISTRY_SCHEMA = createExceptionRegistryStandardSchema(SECURITY_DEPS_EXCEPTION_SCHEMA)

/**
 * @param registry - the registry path, relative to the check's `cwd` or absolute.
 * @param frames - remediation days by severity.
 * @returns the check that judges advisories against the registry and writes it back.
 */
function securityDepsWithRegistry(
  registry: string,
  frames: Readonly<Record<RemediationSeverity, number>>,
): CheckDefinitionConfig {
  return {
    run: ["npm", "audit", "--omit=dev", "--offline=false", "--json"],
    output: { format: "json" },
    policy: requiringExit(
      "npm audit",
      ({ result }) => exitsWith(getHasAdvisories(reportOf(result))),
      async ({ result }): Promise<PolicyResult> => {
        const terminated = checkTerminatedAbnormally(result, "npm audit")
        if (terminated) return terminated
        // npm audit exits non-zero whenever it finds anything, so only the parse result matters here.
        if (!result.output?.success) {
          return { outcome: "fail", rationale: "npm audit output could not be parsed as JSON." }
        }
        const report: unknown = ownFields(result.output.value)
        const problem = auditReportProblem(report)
        if (problem !== undefined) return { outcome: "fail", rationale: problem }

        const findings = normalizeAuditFindings(report)
        // An info finding never blocks, so it gets no record to fill in.
        const blocking = findings.filter((finding) => finding.severity !== "info")
        // Relative to where `npm audit` ran, as every path a check's config names is.
        const persisted = await loadAndReconcileExceptionRegistry({
          registryPath: inCheckDirectory(result, registry),
          registryRelativePath: registry,
          schema: REGISTRY_SCHEMA,
          findings: blocking,
          createStub: createSecurityDepsStub,
        })
        if (!persisted.ok) return { outcome: "fail", rationale: persisted.rationale }
        return judgeAuditFindings(findings, persisted.registry, frames, undefined, registry)
      },
    ),
  }
}
