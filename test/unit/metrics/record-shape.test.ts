import { describe, expect, it } from "vitest"
import { createRunRecord, parseRunLog } from "../../../src/metrics/index.js"

// parseRunLog hands each parsed line to the same validation createRunRecord runs. A line is JSON
// from a file, so every field's type is checked, not assumed from RunRecordInput.
const good = {
  schemaVersion: 1,
  startedAt: "2026-12-28T10:00:00Z",
  durationMs: 10,
  scope: "full",
  checks: [{ id: "lint", durationMs: 1, verdict: "pass" }],
}

/**
 * @param patch - Fields to change in a good record.
 * @returns The one error message parseRunLog gives for that line.
 */
function errorFor(patch: Readonly<Record<string, unknown>>): string {
  const { records, errors } = parseRunLog(`${JSON.stringify({ ...good, ...patch })}\n`)
  expect(records).toEqual([])
  expect(errors).toHaveLength(1)
  return errors[0]?.message ?? ""
}

describe("parseRunLog checks the type of every field", () => {
  it.each([
    [{ startedAt: ["2026-12-28T10:00:00Z"] }, "Line 1: startedAt must be an ISO 8601 timestamp."],
    [{ startedAt: 20261228 }, "Line 1: startedAt must be an ISO 8601 timestamp."],
    [{ checks: undefined }, "Line 1: checks must be a list of check records."],
    [{ checks: { id: "lint" } }, "Line 1: checks must be a list of check records."],
    [{ checks: [null] }, "Line 1: checks[0] must be an object."],
    [{ checks: ["lint"] }, "Line 1: checks[0] must be an object."],
    [
      { checks: [{ id: "lint", durationMs: 1, verdict: "pass", shard: 0 }] },
      "Line 1: checks[0].shard must be a whole number of at least 1.",
    ],
    [
      { checks: [{ id: "lint", durationMs: 1, verdict: "pass", shard: "2" }] },
      "Line 1: checks[0].shard must be a whole number of at least 1.",
    ],
    [
      { checks: [{ id: "lint", durationMs: 1, verdict: "pass", shard: 1.5 }] },
      "Line 1: checks[0].shard must be a whole number of at least 1.",
    ],
    [{ base: 7 }, "Line 1: base must be a string."],
    [{ change: ["pr-7"] }, "Line 1: change must be a string."],
    [{ widenings: "config changed" }, "Line 1: widenings must be a list of strings."],
    [{ widenings: [1] }, "Line 1: widenings must be a list of strings."],
    [{ scope: ["full"] }, "Line 1: scope must be affected or full."],
    [{ actor: ["human"] }, "Line 1: actor must be human or agent."],
  ])("refuses %j", (patch, message) => {
    expect(errorFor(patch)).toBe(message)
  })

  it.each([null, "run", 7, undefined])(
    "createRunRecord refuses %j, which is no object",
    (input) => {
      expect(() => createRunRecord(input as never)).toThrow("A run record must be an object.")
    },
  )

  it.each(["10", [10], true, null])(
    "refuses a duration of %j, which is no number",
    (durationMs) => {
      expect(errorFor({ durationMs })).toMatch(/^Line 1: durationMs /)
    },
  )

  it("refuses a line that is JSON but not an object", () => {
    expect(parseRunLog("[1]\n").errors).toEqual([
      { line: 1, message: "Line 1: schemaVersion must be 1." },
    ])
    expect(parseRunLog("null\n").errors).toEqual([
      { line: 1, message: "Line 1: schemaVersion must be 1." },
    ])
  })

  it("keeps a whole record with every optional field", () => {
    const line = {
      ...good,
      base: "main",
      change: "pr-7",
      actor: "agent",
      widenings: ["config changed"],
      checks: [{ id: "lint", durationMs: 1, verdict: "fail", shard: 1, nextStep: true }],
    }
    expect(parseRunLog(`${JSON.stringify(line)}\n`)).toEqual({ records: [line], errors: [] })
  })

  it("checks an object from plain JavaScript the same way", () => {
    // A plain object passed to createRunRecord by JavaScript is checked the same way.
    expect(() => createRunRecord({ ...good, checks: "x" } as never)).toThrow(
      new TypeError("checks must be a list of check records."),
    )
  })
})
