import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { FULL_TEXT_AT, writeContractSummary } from "../../../scripts/contract-summary.mjs"
import {
  DEFAULT_SUMMARY_MAX_BYTES,
  renderMarkdownSummary,
} from "../../../src/report/render-summary.js"
import type { Verdict } from "../../../src/types.js"

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})
const scratch = (): string => {
  const folder = mkdtempSync(path.join(os.tmpdir(), "rc-summary-"))
  folders.push(folder)
  return folder
}

const oversized: Verdict = {
  version: 2,
  passed: false,
  checks: { tests: { outcome: "fail", rationale: `3 failing\n${"x".repeat(3_000_000)}` } },
}

describe("writeContractSummary", () => {
  it("caps the step summary with a pointer to the artifact, and writes the full summary uncapped", async () => {
    const root = scratch()
    const stepSummary = path.join(root, "step-summary.md")
    writeFileSync(stepSummary, "earlier step\n")
    const problems: string[] = []
    await writeContractSummary({
      evidence: undefined,
      verdict: oversized,
      root,
      stepSummary,
      render: renderMarkdownSummary,
      onProblem: (message) => problems.push(message),
    })
    const step = readFileSync(stepSummary, "utf8")
    const full = readFileSync(path.join(root, "reports/contract-summary.md"), "utf8")
    expect(problems).toEqual([])
    expect(step.startsWith("earlier step\n## Contract: FAILED\n")).toBe(true)
    expect(Buffer.byteLength(step) - "earlier step\n".length).toBeLessThanOrEqual(
      DEFAULT_SUMMARY_MAX_BYTES,
    )
    expect(step).toContain(`The whole summary is in ${FULL_TEXT_AT}.`)
    expect(full).toContain("x".repeat(3_000_000))
    expect(full).not.toContain("shortened")
  })

  it("writes only the full summary when no step summary is named", async () => {
    const root = scratch()
    await writeContractSummary({
      evidence: undefined,
      verdict: oversized,
      root,
      stepSummary: undefined,
      render: renderMarkdownSummary,
      onProblem: () => undefined,
    })
    expect(readFileSync(path.join(root, "reports/contract-summary.md"), "utf8")).toContain(
      "3 failing",
    )
  })

  it("reports a failed write through onProblem instead of throwing", async () => {
    const root = scratch()
    writeFileSync(path.join(root, "reports"), "a file where the folder should be")
    const problems: string[] = []
    await writeContractSummary({
      evidence: undefined,
      verdict: oversized,
      root,
      stepSummary: undefined,
      render: renderMarkdownSummary,
      onProblem: (message) => problems.push(message),
    })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(/^Could not write the contract summary: Error: EEXIST/)
  })
})
