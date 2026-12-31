import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { REMEDIATION_DAYS } from "../../../src/presets/rules/security-deps-registry.js"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")

/**
 * OWASP ASVS 5.0 15.1.1: SECURITY.md states remediation time frames by severity for a third-party component with a
 * vulnerability, and for updating libraries in general. They are the frames the `createSecurityDepsCheck()` preset enforces by
 * default (ASVS 15.2.1): a critical advisory is never waived, and any other is accepted only until its frame ends.
 */
const text = readFileSync(path.join(ROOT, "SECURITY.md"), "utf8")
const section =
  text.split(/^## /m).find((part) => part.startsWith("Dependency remediation time frames")) ?? ""

/** The `| Severity | Time to remediate |` table of the section, as lower-cased severity to its cell. */
function frames(): Map<string, string> {
  const rows = new Map<string, string>()
  for (const line of section.split("\n")) {
    const cells = line.split("|").map((cell) => cell.trim())
    if (cells.length < 4 || cells[1] === "Severity" || /^-+$/.test(cells[1] ?? "")) continue
    rows.set((cells[1] ?? "").toLowerCase(), cells[2] ?? "")
  }
  return rows
}

describe("ASVS 15.1.1: SECURITY.md documents remediation time frames", () => {
  it("states the frame for each severity, with no waiver for a critical advisory", () => {
    expect(Object.fromEntries(frames())).toEqual({
      critical: "Before the next merge; no waiver",
      high: "14 days",
      moderate: "30 days",
      low: "90 days",
      info: "90 days",
    })
  })

  it("states the frames the createSecurityDepsCheck() preset enforces by default", () => {
    const table = frames()
    for (const severity of ["high", "moderate", "low"] as const) {
      expect(table.get(severity)).toBe(`${String(REMEDIATION_DAYS[severity])} days`)
    }
    expect(REMEDIATION_DAYS.unknown).toBe(REMEDIATION_DAYS.high)
  })

  it("holds an advisory with no severity to the high frame", () => {
    expect(section).toContain(
      "An advisory whose severity is not given is held to the high time frame.",
    )
  })

  it("states the time frame for updating libraries that have no advisory", () => {
    expect(section).toMatch(/Libraries with no advisory are reviewed at least every \d+ days\./)
  })
})
