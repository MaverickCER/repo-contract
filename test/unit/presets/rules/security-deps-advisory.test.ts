import { describe, expect, it } from "vitest"
import { createEmptyV2Fields, validateExceptionRegistry } from "../../../../src/helpers/index.js"
import {
  createSecurityDepsStub,
  judgeAuditFindings,
  normalizeAuditFindings,
  SECURITY_DEPS_EXCEPTION_SCHEMA,
} from "../../../../src/presets/rules/security-deps-registry.js"
import type { SecurityDepsExceptionRecord } from "../../../../src/presets/rules/security-deps-registry.js"

/** One record names one advisory, and a record past its date accepts nothing. */
const report = (...ids: readonly string[]) => ({
  vulnerabilities: {
    tar: {
      severity: "high",
      range: "<6.2.1",
      via: ids.map((id) => ({ url: `https://github.com/advisories/${id}`, severity: "high" })),
    },
  },
})

const accepted = (ids: readonly string[], expires = ""): SecurityDepsExceptionRecord[] =>
  normalizeAuditFindings(report(...ids)).map((finding) => ({
    ...createSecurityDepsStub(finding, finding.id),
    ...createEmptyV2Fields(),
    justification: "j",
    alternatives: "a",
    remediation: "r",
    method: "independent-human-review",
    exceptionType: "scheduled-remediation",
    ruleBroken: "x",
    attempted: "x",
    constraint: "x",
    whyPreferable: "x",
    residualRisk: "x",
    revisitWhen: "x",
    expires,
    published: new Date().toISOString().slice(0, 10),
  }))

const judge = (ids: readonly string[], records: SecurityDepsExceptionRecord[]) =>
  judgeAuditFindings(normalizeAuditFindings(report(...ids)), {
    activeRecords: records,
    staleRecords: [],
    newStubIds: [],
  })

describe("createSecurityDepsCheck records name one advisory", () => {
  it("gives two advisories on one range two ids", () => {
    expect(normalizeAuditFindings(report("GHSA-a", "GHSA-b")).map((f) => f.id)).toEqual([
      "security-deps:tar@<6.2.1#GHSA-a",
      "security-deps:tar@<6.2.1#GHSA-b",
    ])
  })

  it("fails on a second advisory that one record does not name", () => {
    const records = accepted(["GHSA-a"])
    expect(judge(["GHSA-a"], records).outcome).toBe("pass")
    const result = judge(["GHSA-a", "GHSA-b"], records)
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain(
      "security-deps:tar@<6.2.1#GHSA-b [high]: no exception record.",
    )
  })

  it("names packages an advisory reaches through another package", () => {
    const through = { vulnerabilities: { glob: { severity: "low", range: "<9", via: ["tar"] } } }
    expect(normalizeAuditFindings(through).map((f) => f.id)).toEqual([
      "security-deps:glob@<9#via:tar",
    ])
  })

  it("refuses a record written without the advisory, and says how to rewrite it", () => {
    const [record] = accepted(["GHSA-a"])
    const { advisory, detected, ...old } = record!
    const result = validateExceptionRegistry(
      [{ ...old, id: "security-deps:tar@<6.2.1" }],
      SECURITY_DEPS_EXCEPTION_SCHEMA,
    )
    expect(result.ok ? "" : result.errors.join(" ")).toContain("Delete it and run the check again")
    expect([advisory, detected]).not.toContain(undefined)
  })

  it("fails a record whose expires date has passed", () => {
    const result = judge(["GHSA-a"], accepted(["GHSA-a"], "2020-01-01"))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("it expired on 2020-01-01")
  })
})
