import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  SUPPRESSION_EXCEPTION_SCHEMA,
  deriveSuppressionId,
  validateExceptionRegistry,
} from "../../../scripts/suppression-governance/evidence-types.js"

/**
 * `validateExceptionRegistry` (src/helpers/exception-record.ts) + `SUPPRESSION_EXCEPTION_SCHEMA`
 * are the sole runtime gate on `.repo-contract/exceptions/disable-comments.json`. These cases pin
 * the core rules (id namespace, `version === 1`, unknown-field rejection, id uniqueness) and the
 * suppression-specific rules (typed metadata, id self-consistency), and prove the real committed
 * registry validates.
 */

function valid(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const identity = {
    domain: (overrides.domain as string | undefined) ?? "eslint",
    rule: (overrides.rule as string[] | undefined) ?? ["no-console"],
    file: (overrides.file as string | undefined) ?? "src/example.ts",
    line: (overrides.line as number | undefined) ?? 10,
  }
  return {
    id: deriveSuppressionId(identity),
    version: 1,
    justification: "",
    category: "",
    domain: identity.domain,
    file: identity.file,
    line: identity.line,
    rule: identity.rule,
    verificationMethod: "",
    ...overrides,
  }
}

describe("validateExceptionRegistry + SUPPRESSION_EXCEPTION_SCHEMA", () => {
  it("accepts a well-formed blank stub", () => {
    const result = validateExceptionRegistry([valid()], SUPPRESSION_EXCEPTION_SCHEMA)
    expect(result.ok).toBe(true)
  })

  it("rejects a non-array top level", () => {
    const result = validateExceptionRegistry({ nope: true }, SUPPRESSION_EXCEPTION_SCHEMA)
    expect(result.ok).toBe(false)
  })

  it.each<[string, Record<string, unknown>]>([
    ["a foreign id namespace", { id: "security-network:x:src/a.ts" }],
    ["version not 1", { version: 2 }],
    ["a non-string justification", { justification: 5 }],
    ["an unknown field", { extra: "nope" }],
    ["an empty rule array", { rule: [] }],
    ["a bad category", { category: "made-up" }],
    ["a bad verificationMethod", { verificationMethod: "guess" }],
    ["a '..' escaping file", { file: "../secrets.ts" }],
    ["a non-positive line", { line: 0 }],
  ])("rejects %s", (_desc, override) => {
    const result = validateExceptionRegistry([valid(override)], SUPPRESSION_EXCEPTION_SCHEMA)
    expect(result.ok).toBe(false)
  })

  // The id stays the one derived from the valid identity, so a validator that went on past a bad
  // field would add an id-mismatch error, or throw on a rule that is not a list.
  const withId = (override: Record<string, unknown>) => ({
    ...valid(),
    ...override,
  })

  it.each<[string, Record<string, unknown>, string]>([
    ["an empty domain", { domain: "" }, "exceptions[1].domain must be a non-empty string."],
    ["a non-string domain", { domain: 5 }, "exceptions[1].domain must be a non-empty string."],
    [
      "a domain that is a list, which has a length too",
      { domain: ["eslint"] },
      "exceptions[1].domain must be a non-empty string.",
    ],
    [
      "a rule that is a string, not a list",
      { rule: "no-console" },
      "exceptions[1].rule must be a non-empty array of non-empty strings.",
    ],
    [
      "a rule list holding an empty string",
      { rule: ["no-console", ""] },
      "exceptions[1].rule must be a non-empty array of non-empty strings.",
    ],
    [
      "a rule list holding a number",
      { rule: ["no-console", 5] },
      "exceptions[1].rule must be a non-empty array of non-empty strings.",
    ],
    [
      "a fractional line",
      { line: 1.5 },
      "exceptions[1].line must be a positive integer (got 1.5).",
    ],
    [
      "a file outside the repository",
      { file: "../x.ts" },
      'exceptions[1].file must be a non-empty, repository-relative POSIX path with no ".." segments (got "../x.ts").',
    ],
    [
      "a bad category",
      { category: "made-up" },
      'exceptions[1].category must be one of "", "equivalent-mutant", "unreachable-invariant", "platform-limitation", "tooling-limit", "rule-not-applicable", "intentional-deviation" (got "made-up").',
    ],
    [
      "a bad verificationMethod",
      { verificationMethod: "guess" },
      'exceptions[1].verificationMethod must be one of "", "mutation-run", "existing-test-suite", "differential-testing", "static-reasoning", "untestable" (got "guess").',
    ],
  ])("rejects %s with exactly one error naming the field", (_desc, override, message) => {
    const other = valid({ file: "src/other.ts" })
    const result = validateExceptionRegistry(
      [other, withId(override)],
      SUPPRESSION_EXCEPTION_SCHEMA,
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors).toEqual([message])
  })

  it("rejects a record whose stored id disagrees with its own domain/rule/file/line", () => {
    const record = valid()
    record.id = "suppression:eslint:no-console:src/example.ts:999"
    const result = validateExceptionRegistry([record], SUPPRESSION_EXCEPTION_SCHEMA)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.join("\n")).toContain("does not match the id derived")
  })

  it("rejects two records sharing an id", () => {
    const result = validateExceptionRegistry([valid(), valid()], SUPPRESSION_EXCEPTION_SCHEMA)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.join("\n")).toContain("reuses the id")
  })

  it("reports every problem found, not just the first", () => {
    const result = validateExceptionRegistry(
      [valid({ line: 0 }), valid({ category: "bogus", file: "src/other.ts" })],
      SUPPRESSION_EXCEPTION_SCHEMA,
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors.length).toBeGreaterThan(1)
  })

  it("the real, committed disable-comments.json validates", () => {
    const parsed = JSON.parse(
      readFileSync(
        new URL("../../../.repo-contract/exceptions/disable-comments.json", import.meta.url),
        "utf8",
      ),
    ) as { exceptions: unknown }
    const result = validateExceptionRegistry(parsed.exceptions, SUPPRESSION_EXCEPTION_SCHEMA)
    expect(result.ok, result.ok ? "" : result.errors.join("\n")).toBe(true)
  })
})
