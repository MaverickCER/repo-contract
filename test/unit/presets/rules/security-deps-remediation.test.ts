import { describe, expect, it } from "vitest"
import { validateExceptionRegistry } from "../../../../src/helpers/index.js"
import type { PersistedExceptionRegistry } from "../../../../src/helpers/index.js"
import { createSecurityDepsCheck } from "../../../../src/presets/security-deps.js"
import {
  createSecurityDepsStub,
  judgeAuditFindings,
  REMEDIATION_DAYS,
  SECURITY_DEPS_EXCEPTION_SCHEMA,
  securityDepsExceptionId,
} from "../../../../src/presets/rules/security-deps-registry.js"
import type {
  AuditFinding,
  AuditSeverity,
  SecurityDepsExceptionRecord,
} from "../../../../src/presets/rules/security-deps-registry.js"

const TODAY = new Date("2026-06-15T12:00:00Z")

function finding(severity: AuditSeverity): AuditFinding {
  const base = { package: "tar", range: "<1.0.0", advisory: "GHSA-test" }
  return { id: securityDepsExceptionId(base), ...base, severity }
}

function record(f: AuditFinding, published: string): SecurityDepsExceptionRecord {
  return {
    ...createSecurityDepsStub(f, f.id),
    justification: "Reached only through tooling.",
    alternatives: "Replace the parent dependency.",
    remediation: "Upgrade when a patch ships.",
    method: "independent-human-review",
    exceptionType: "scheduled-remediation",
    ruleBroken: "No known vulnerability ships.",
    attempted: "An overrides entry.",
    constraint: "No patched release.",
    whyPreferable: "A dated record beats dropping the feature.",
    residualRisk: "The advisory itself.",
    revisitWhen: "A patch ships.",
    expires: "2027-01-31",
    published,
  }
}

function judged(
  f: AuditFinding,
  published: string,
  frames?: Parameters<typeof judgeAuditFindings>[2],
): ReturnType<typeof judgeAuditFindings> {
  const persisted: PersistedExceptionRegistry<SecurityDepsExceptionRecord> = {
    activeRecords: [record(f, published)],
    staleRecords: [],
    newStubIds: [],
  }
  return judgeAuditFindings([f], persisted, frames, TODAY)
}

/** `TODAY` minus `days`, as `YYYY-MM-DD`. */
function daysBefore(days: number): string {
  return new Date(TODAY.getTime() - days * 86_400_000).toISOString().slice(0, 10)
}

describe("REMEDIATION_DAYS", () => {
  it("holds SECURITY.md's table, with an unknown severity held to the high frame", () => {
    expect(REMEDIATION_DAYS).toEqual({ high: 14, moderate: 30, low: 90, unknown: 14 })
    expect(Object.isFrozen(REMEDIATION_DAYS)).toBe(true)
  })
})

describe("a record's published day", () => {
  it("is blank in a new stub, so the record is incomplete until a person fills it in", () => {
    const f = finding("high")
    expect(createSecurityDepsStub(f, f.id).published).toBe("")
    expect(judged(f, "")).toEqual({
      outcome: "fail",
      rationale: [
        "1 npm audit finding(s) or stale record(s) need attention:",
        `- ${f.id} [high]: the record is incomplete (missing: published). Set published to the day the advisory was published, YYYY-MM-DD, as GHSA-test's page in the GitHub Advisory Database gives it; \`npm audit\` prints the link.`,
      ].join("\n"),
      fix: { command: `npx repo-contract except '${f.id}'` },
    })
  })

  it.each([undefined, "2026-1-05", "2026-02-30", "soon", 20260105])(
    "is rejected by the schema when it is neither blank nor a calendar date: %j",
    (published) => {
      const f = finding("high")
      const result = validateExceptionRegistry(
        [{ ...record(f, "2026-06-01"), published }],
        SECURITY_DEPS_EXCEPTION_SCHEMA,
      )
      expect(result.ok ? [] : result.errors).toEqual([
        `exceptions[0].published must be the advisory's publication date written YYYY-MM-DD, or "" until it is known (got ${JSON.stringify(published)}).`,
      ])
    },
  )

  it("is accepted by the schema when blank or a calendar date", () => {
    const f = finding("high")
    for (const published of ["", "2026-06-01"]) {
      expect(
        validateExceptionRegistry([record(f, published)], SECURITY_DEPS_EXCEPTION_SCHEMA).ok,
      ).toBe(true)
    }
  })

  it("says where to find the day when the advisory is not a GHSA id", () => {
    const base = { package: "tar", range: "<1.0.0", advisory: "1096410" }
    const f: AuditFinding = { id: securityDepsExceptionId(base), ...base, severity: "low" }
    const persisted: PersistedExceptionRegistry<SecurityDepsExceptionRecord> = {
      activeRecords: [record(f, "")],
      staleRecords: [],
      newStubIds: [],
    }
    expect(judgeAuditFindings([f], persisted, undefined, TODAY).rationale).toContain(
      "(missing: published). Set published to the day the advisory was published, YYYY-MM-DD, as its advisory page gives it.",
    )
  })
})

describe("judgeAuditFindings() and the remediation time frames", () => {
  it.each([
    ["high", 14],
    ["moderate", 30],
    ["low", 90],
    ["unknown", 14],
  ] as const)(
    "accepts a %s record through its last day, %i days after publication",
    (severity, days) => {
      expect(judged(finding(severity), daysBefore(days)).outcome).toBe("pass")
    },
  )

  it.each([
    ["high", 14],
    ["moderate", 30],
    ["low", 90],
    ["unknown", 14],
  ] as const)("fails a %s record the day after its frame of %i days ends", (severity, days) => {
    const f = finding(severity)
    const published = daysBefore(days + 1)
    expect(judged(f, published)).toEqual({
      outcome: "fail",
      rationale: [
        "1 npm audit finding(s) or stale record(s) need attention:",
        `- ${f.id} [${severity}]: the record is past its remediation time frame. A ${severity} advisory is remediated within ${String(days)} days; this one was published on ${published}, so the last day was ${daysBefore(1)}. Upgrade, replace or remove the package.`,
      ].join("\n"),
    })
  })

  it("accepts a record published in the future, since its frame has not started", () => {
    expect(judged(finding("high"), "2026-12-31").outcome).toBe("pass")
  })

  it("uses the frames it is given over the defaults, per severity", () => {
    const f = finding("high")
    expect(judged(f, daysBefore(3), { high: 2 }).outcome).toBe("fail")
    expect(judged(f, daysBefore(3), { high: 3 }).outcome).toBe("pass")
    expect(judged(finding("moderate"), daysBefore(30), { high: 2 }).outcome).toBe("pass")
  })

  it("counts calendar days in UTC, whatever the hour", () => {
    const f = finding("high")
    const persisted: PersistedExceptionRegistry<SecurityDepsExceptionRecord> = {
      activeRecords: [record(f, "2026-06-01")],
      staleRecords: [],
      newStubIds: [],
    }
    expect(
      judgeAuditFindings([f], persisted, undefined, new Date("2026-06-15T23:59:59Z")).outcome,
    ).toBe("pass")
    expect(
      judgeAuditFindings([f], persisted, undefined, new Date("2026-06-16T00:00:00Z")).outcome,
    ).toBe("fail")
  })
})

describe("createSecurityDepsCheck({ remediationDays })", () => {
  it.each([-1, 1.5, 366, Number.NaN, Number.POSITIVE_INFINITY, "14", null])(
    "throws a TypeError for a frame that is not a whole number of days from 0 to 365: %j",
    (days) => {
      expect(() =>
        createSecurityDepsCheck({
          registry: "r.json",
          remediationDays: { high: days as number },
        }),
      ).toThrow(
        new TypeError(
          `createSecurityDepsCheck: remediationDays.high must be a whole number of days from 0 to 365, got ${JSON.stringify(days)}.`,
        ),
      )
    },
  )

  it("throws a TypeError for a severity that has no frame", () => {
    expect(() =>
      createSecurityDepsCheck({
        registry: "r.json",
        remediationDays: { critical: 1 } as unknown as { high: number },
      }),
    ).toThrow(
      new TypeError(
        'createSecurityDepsCheck: remediationDays has no frame for "critical"; give high, moderate, low or unknown. A critical advisory is never accepted.',
      ),
    )
  })

  it("accepts a frame for each severity a record can cover", () => {
    const remediationDays = { high: 7, moderate: 8, low: 9, unknown: 10 }
    expect(() => createSecurityDepsCheck({ registry: "r.json", remediationDays })).not.toThrow()
  })

  it("throws a TypeError when remediationDays is given without a registry", () => {
    expect(() => createSecurityDepsCheck({ remediationDays: { high: 7 } })).toThrow(
      new TypeError(
        "createSecurityDepsCheck: remediationDays needs a registry; without one every low, moderate, high or critical advisory fails at once.",
      ),
    )
  })

  it("accepts whole days at both ends of the range", () => {
    expect(() =>
      createSecurityDepsCheck({ registry: "r.json", remediationDays: { high: 0, low: 365 } }),
    ).not.toThrow()
  })
})
