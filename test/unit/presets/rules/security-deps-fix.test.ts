// createSecurityDepsCheck() points a failing run at `repo-contract except <id>` for the first record a
// person can fill in.
import { describe, expect, it } from "vitest"
import type { PersistedExceptionRegistry } from "../../../../src/helpers/index.js"
import {
  createSecurityDepsStub,
  judgeAuditFindings,
  securityDepsExceptionId,
} from "../../../../src/presets/rules/security-deps-registry.js"
import type {
  AuditFinding,
  AuditSeverity,
  SecurityDepsExceptionRecord,
} from "../../../../src/presets/rules/security-deps-registry.js"

const TODAY = new Date("2026-06-15T12:00:00Z")

function finding(severity: AuditSeverity, pkg = "tar"): AuditFinding {
  const base = { package: pkg, range: "<1.0.0", advisory: "GHSA-test" }
  return { id: securityDepsExceptionId(base), ...base, severity }
}

function registryOf(
  records: readonly SecurityDepsExceptionRecord[],
): PersistedExceptionRegistry<SecurityDepsExceptionRecord> {
  return { activeRecords: records, staleRecords: [], newStubIds: records.map((r) => r.id) }
}

describe("createSecurityDepsCheck fix", () => {
  it("names the first blank stub to fill in", () => {
    const high = finding("high")
    const result = judgeAuditFindings(
      [high],
      registryOf([createSecurityDepsStub(high, high.id)]),
      undefined,
      TODAY,
    )
    expect(result.outcome).toBe("fail")
    expect(result.fix).toEqual({ command: `npx repo-contract except '${high.id}'` })
  })

  it("adds --dir when the registry is outside the default folder", () => {
    const high = finding("high")
    const result = judgeAuditFindings(
      [high],
      registryOf([createSecurityDepsStub(high, high.id)]),
      undefined,
      TODAY,
      "security/exceptions/deps.json",
    )
    expect(result.fix).toEqual({
      command: `npx repo-contract except '${high.id}' --dir security/exceptions`,
    })
  })

  it("skips a critical advisory, which no record can accept, and names the next fillable one", () => {
    const critical = finding("critical", "a")
    const low = finding("low", "b")
    const result = judgeAuditFindings(
      [critical, low],
      registryOf([
        createSecurityDepsStub(critical, critical.id),
        createSecurityDepsStub(low, low.id),
      ]),
      undefined,
      TODAY,
    )
    expect(result.fix).toEqual({ command: `npx repo-contract except '${low.id}'` })
  })

  it("gives no fix when only a critical advisory fails: the fix is an upgrade", () => {
    const critical = finding("critical")
    const result = judgeAuditFindings(
      [critical],
      registryOf([createSecurityDepsStub(critical, critical.id)]),
      undefined,
      TODAY,
    )
    expect(result.outcome).toBe("fail")
    expect(result.fix).toBeUndefined()
  })

  it("gives no fix on a pass", () => {
    const result = judgeAuditFindings([], registryOf([]), undefined, TODAY)
    expect(result.outcome).toBe("pass")
    expect(result.fix).toBeUndefined()
  })
})
