import { spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { defineRepoContract, runRepoContract } from "../../src/index.js"
import { createSecurityDepsCheck } from "../../src/presets/security-deps.js"

/**
 * A policy judges what its tool printed, so nothing may rewrite it on the way. These run through
 * the real spawn path.
 */
const dir = mkdtempSync(path.join(tmpdir(), "rc-policy-input-"))
afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

const printing = (text: string, code = 0): string[] => [
  "node",
  "-e",
  `process.stdout.write(${JSON.stringify(text)}); process.exitCode = ${String(code)}`,
]

describe("what a policy receives", () => {
  it("is exactly what the tool printed: names, addresses, control characters and all", async () => {
    const printed = [
      '{"jsonwebtoken":"9.0.0","cookie":"0.7.0"}',
      "https://unpkg.com/react@18.2.0/umd/react.js",
      "password=x Authorization: y \u001b[31mred\u001b[0m\rover\u0000end",
    ].join("\n")
    let received = ""
    const result = await runRepoContract(
      defineRepoContract({
        spawn,
        env: { PATH: process.env.PATH },
        checks: {
          echo: {
            run: printing(printed),
            policy: ({ result: evidence }) => {
              received = evidence.stdout
              return { outcome: "pass", rationale: "read" }
            },
          },
        },
      }),
    )
    expect(received).toBe(printed)
    expect(result.evidence.checks.echo.stdout).toBe(printed)
  })

  it.each([false, true])(
    "fails the run on a critical advisory for a package named like a secret (registry: %s)",
    async (registry) => {
      const report = JSON.stringify({
        vulnerabilities: {
          jsonwebtoken: {
            severity: "critical",
            range: "<=8.5.1",
            via: [{ url: "https://github.com/advisories/GHSA-a", severity: "critical" }],
          },
        },
        metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 1 } },
      })
      const file = path.join(dir, `security-deps-${String(registry)}.json`)
      const preset = createSecurityDepsCheck(registry ? { registry: file } : {})
      const result = await runRepoContract(
        defineRepoContract({
          spawn,
          env: { PATH: process.env.PATH },
          checks: { deps: { ...preset, run: printing(report, 1) } },
        }),
      )
      expect(result.verdict.passed).toBe(false)
      expect(result.verdict.checks.deps.rationale).toContain("jsonwebtoken")
      expect(result.verdict.checks.deps.rationale).toContain("critical")
    },
  )

  it("fails when npm printed an error in place of a report", async () => {
    const report = JSON.stringify({ message: "request failed", error: { code: "ENOTFOUND" } })
    const result = await runRepoContract(
      defineRepoContract({
        spawn,
        env: { PATH: process.env.PATH },
        checks: { deps: { ...createSecurityDepsCheck(), run: printing(report, 1) } },
      }),
    )
    expect(result.verdict.passed).toBe(false)
  })
})
