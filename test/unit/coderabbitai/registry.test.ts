import { describe, expect, it } from "vitest"
import {
  CODERABBIT_EXCEPTION_SCHEMA,
  CODERABBIT_EXCEPTION_TYPES,
  createCoderabbitStub,
  deriveCoderabbitExceptionId,
} from "../../../scripts/coderabbitai/registry.js"
import { validateExceptionRegistry } from "../../../src/helpers/index.js"

const SUMMARY = "Treat finding text as untrusted. The loop bound may be unbounded."

function validRecord(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const base = {
    file: (overrides.file as string | undefined) ?? "src/example.ts",
    severity: (overrides.severity as string | undefined) ?? "major",
    summary: (overrides.summary as string | undefined) ?? SUMMARY,
  }
  return {
    id: deriveCoderabbitExceptionId(base),
    version: 1,
    file: base.file,
    severity: base.severity,
    summary: base.summary,
    justification: "Because.",
    alternatives: "",
    remediation: "Tracked.",
    method: "independent-human-review",
    exceptionType: "accepted-risk",
    ...overrides,
  }
}

const validate = (records: readonly unknown[]) =>
  validateExceptionRegistry(records, CODERABBIT_EXCEPTION_SCHEMA)

describe("CODERABBIT_EXCEPTION_TYPES", () => {
  it("excludes validated-false-positive: no tool exists to mechanically re-verify an AI finding", () => {
    expect(CODERABBIT_EXCEPTION_TYPES).not.toContain("validated-false-positive")
    expect(CODERABBIT_EXCEPTION_TYPES).toContain("accepted-risk")
  })
})

describe("deriveCoderabbitExceptionId", () => {
  it("is coderabbit:<file>:<severity>:<64-hex sha256>, stable for identical summary text", () => {
    const a = deriveCoderabbitExceptionId({ file: "src/a.ts", severity: "minor", summary: "  x  " })
    const b = deriveCoderabbitExceptionId({ file: "src/a.ts", severity: "minor", summary: "x" })
    expect(a).toBe(b)
    expect(a).toMatch(/^coderabbit:src\/a\.ts:minor:[0-9a-f]{64}$/)
  })

  it("changes when the summary prose changes", () => {
    const a = deriveCoderabbitExceptionId({ file: "src/a.ts", severity: "minor", summary: "one" })
    const b = deriveCoderabbitExceptionId({ file: "src/a.ts", severity: "minor", summary: "two" })
    expect(a).not.toBe(b)
  })
})

describe("createCoderabbitStub", () => {
  it("returns a blank record carrying the canonical id, file, severity, and summary", () => {
    const finding = {
      id: deriveCoderabbitExceptionId({ file: "src/a.ts", severity: "minor", summary: "s" }),
      file: "src/a.ts",
      severity: "minor" as const,
      summary: "s",
    }
    expect(createCoderabbitStub(finding, finding.id)).toEqual({
      id: finding.id,
      version: 1,
      justification: "",
      alternatives: "",
      remediation: "",
      method: "",
      exceptionType: "",
      file: "src/a.ts",
      severity: "minor",
      summary: "s",
    })
  })
})

describe("CODERABBIT_EXCEPTION_SCHEMA", () => {
  it("accepts a well-formed record", () => {
    const result = validate([validRecord()])
    expect(result.ok, result.ok ? "" : result.errors.join("\n")).toBe(true)
  })

  it("rejects a non-array value", () => {
    expect(validateExceptionRegistry({ not: "array" }, CODERABBIT_EXCEPTION_SCHEMA).ok).toBe(false)
  })

  it("rejects exceptionType: validated-false-positive outright", () => {
    const result = validate([validRecord({ exceptionType: "validated-false-positive" })])
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.join("\n")).toContain("exceptionType must be")
  })

  it("rejects method: mechanical-reverification outright (no oracle for an AI finding)", () => {
    const result = validate([validRecord({ method: "mechanical-reverification" })])
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.join("\n")).toContain("independent-human-review")
  })

  it.each([
    ["a bad severity", { severity: "spicy" }],
    ["a bad method", { method: "vibes" }],
    ["an empty summary", { summary: "" }],
    ["version !== 1", { version: 2 }],
  ])("rejects %s", (_desc, override) => {
    expect(validate([validRecord(override)]).ok).toBe(false)
  })

  it("rejects a record whose id disagrees with its own file/severity/summary", () => {
    const result = validate([validRecord({ id: "coderabbit:src/example.ts:major:000000000000" })])
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.join("\n")).toContain("does not match the id derived")
  })

  it("accepts a legacy 12-hex id that starts the full hash and loads it as the full id", () => {
    const full = deriveCoderabbitExceptionId({
      file: "src/example.ts",
      severity: "major",
      summary: SUMMARY,
    })
    const result = validate([validRecord({ id: full.slice(0, full.length - 52) })])
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.records.map((record) => record.id)).toEqual([full])
  })

  it("rejects a 12-hex id that does not start the full hash", () => {
    const full = deriveCoderabbitExceptionId({
      file: "src/example.ts",
      severity: "major",
      summary: SUMMARY,
    })
    const wrong = full.at(-64) === "0" ? "1" : "0"
    const id = `${full.slice(0, full.length - 64)}${wrong}${full.slice(full.length - 63, full.length - 52)}`
    const result = validate([validRecord({ id })])
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.join("\n")).toContain("does not match the id derived")
  })

  it.each([
    ["a 10-hex prefix", (stem: string, hash: string) => `${stem}${hash.slice(0, 10)}`],
    ["a 13-hex prefix", (stem: string, hash: string) => `${stem}${hash.slice(0, 13)}`],
    [
      "an uppercase 12-hex prefix",
      (stem: string, hash: string) => `${stem}${hash.slice(0, 12).toUpperCase()}`,
    ],
    [
      "a 12-hex prefix under another severity",
      (stem: string, hash: string) => `${stem.replace(":major:", ":minor:")}${hash.slice(0, 12)}`,
    ],
  ])("rejects %s of the full hash", (_desc, build) => {
    const full = deriveCoderabbitExceptionId({
      file: "src/example.ts",
      severity: "major",
      summary: SUMMARY,
    })
    const id = build(full.slice(0, full.length - 64), full.slice(-64))
    expect(validate([validRecord({ id })]).ok).toBe(false)
  })

  it("treats a legacy id and its full form as the same record", () => {
    const full = deriveCoderabbitExceptionId({
      file: "src/example.ts",
      severity: "major",
      summary: SUMMARY,
    })
    const result = validate([validRecord(), validRecord({ id: full.slice(0, full.length - 52) })])
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.join("\n")).toContain("reuses the id")
  })

  it("rejects a duplicate id across two records", () => {
    expect(validate([validRecord(), validRecord()]).ok).toBe(false)
  })
})
