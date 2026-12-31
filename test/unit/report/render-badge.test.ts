import { describe, expect, it } from "vitest"
import { renderBadge } from "../../../src/report/render-badge.js"
import type { Verdict } from "../../../src/types.js"

const make = (...outcomes: ("pass" | "warn" | "fail")[]): Verdict => ({
  version: 2,
  passed: !outcomes.includes("fail"),
  checks: Object.fromEntries(outcomes.map((outcome, i) => [`c${i}`, { outcome, rationale: "r" }])),
})
const badge = (v: Verdict) => JSON.parse(renderBadge(v)) as unknown

describe("renderBadge", () => {
  it("says passing in green", () => {
    expect(badge(make("pass", "pass"))).toEqual({
      schemaVersion: 1,
      label: "contract",
      message: "passing",
      color: "green",
    })
  })

  it("says failing in red, even with warnings", () => {
    expect(badge(make("fail", "warn", "pass"))).toEqual({
      schemaVersion: 1,
      label: "contract",
      message: "failing",
      color: "red",
    })
  })

  it("counts warnings in yellow", () => {
    expect(badge(make("warn", "warn", "pass"))).toMatchObject({
      message: "2 warnings",
      color: "yellow",
    })
    expect(badge(make("warn"))).toMatchObject({ message: "1 warning", color: "yellow" })
  })

  it("ends with a newline", () => {
    expect(renderBadge(make("pass")).endsWith("}\n")).toBe(true)
  })
})
