// A check that judged nothing (turned off, or not applicable) is a pass that every report shows as skipped.
import { describe, expect, it } from "vitest"
import { runPolicies } from "../../../src/policy/run-policies.js"
import { getShownOutcome } from "../../../src/report/format-common.js"
import { renderTestResultAttestation } from "../../../src/report/render-attestation.js"
import { renderCtrf } from "../../../src/report/render-ctrf.js"
import { renderJunit } from "../../../src/report/render-junit.js"
import { renderSarif } from "../../../src/report/render-sarif.js"
import { renderMarkdownSummary } from "../../../src/report/render-summary.js"
import { recordRunTrace } from "../../../src/report/trace-run.js"
import type { CheckEvidence, Evidence, PolicyResult, Verdict } from "../../../src/types.js"

const OFF = 'Commits is off: the overrides set "Commits": false.'
const LINT: PolicyResult = { outcome: "pass", rationale: "0 errors." }
const verdict: Verdict = {
  version: 2,
  passed: true,
  checks: { Commits: { outcome: "pass", skipped: true, rationale: OFF }, Lint: LINT },
}
const ran: CheckEvidence = {
  command: "node",
  args: [],
  startedAt: "2026-01-01T00:00:00.000Z",
  completedAt: "2026-01-01T00:00:01.000Z",
  durationMs: 1000,
  exitCode: 0,
  signal: null,
  stdout: "",
  stderr: "",
  status: "completed",
}
const evidence: Evidence = {
  version: 1,
  startedAt: "2026-01-01T00:00:00.000Z",
  completedAt: "2026-01-01T00:00:01.000Z",
  durationMs: 1000,
  checks: { Commits: ran, Lint: ran },
}

/** Runs one policy that returns `result`. */
const judge = (result: unknown) =>
  runPolicies([["Commits", { run: "node", policy: () => result as PolicyResult }, ran]], evidence)

describe("a skipped result", () => {
  it("is kept in the verdict and never fails the run", async () => {
    const skipped = { outcome: "pass", skipped: true, rationale: OFF }
    expect(await judge(skipped)).toEqual({ version: 2, passed: true, checks: { Commits: skipped } })
  })

  it.each([
    { outcome: "fail", skipped: true },
    { outcome: "warn", skipped: true },
    { outcome: "pass", skipped: false },
    { outcome: "pass", skipped: "yes" },
  ])("is refused as %j, so a skip cannot hide a warning or a failure", async (result) => {
    await expect(judge({ ...result, rationale: OFF })).rejects.toMatchObject({
      cause: {
        message:
          'Policy for check "Commits" returned an invalid PolicyResult: "skipped" must be true, and only beside the outcome "pass".',
      },
    })
  })

  it("shows as skip, and any other result as its outcome", () => {
    expect(Object.values(verdict.checks).map(getShownOutcome)).toEqual(["skip", "pass"])
    expect(getShownOutcome({ outcome: "fail", rationale: "x" })).toBe("fail")
  })
})

describe("the reports of a run with a skipped check", () => {
  it("counts and lists it apart from the passed checks in the Markdown summary", () => {
    const text = renderMarkdownSummary(verdict)
    expect(text).toContain("| Passed | 1 |\n| Skipped | 1 |\n")
    expect(text).toContain(`### Skipped\n\n- **Commits**: \`${OFF}\`\n`)
    expect(renderMarkdownSummary({ ...verdict, checks: { Lint: LINT } })).not.toContain("Skipped")
  })

  it("is skipped in JUnit, with the reason", () => {
    const xml = renderJunit(verdict)
    expect(xml).toContain('tests="2" failures="0" skipped="1"')
    expect(xml).toContain(
      '>\n      <skipped message="Commits is off: the overrides set &quot;Commits&quot;: false."/>\n    </testcase>',
    )
    expect(xml.match(/<skipped/g)).toHaveLength(1)
  })

  it("is skipped in CTRF", () => {
    const { results } = JSON.parse(renderCtrf(verdict)) as {
      results: { summary: unknown; tests: { name: string; status: string }[] }
    }
    expect(results.summary).toMatchObject({ tests: 2, passed: 1, skipped: 1, failed: 0, other: 0 })
    expect(results.tests.map(({ name, status }) => [name, status])).toEqual([
      ["Commits", "skipped"],
      ["Lint", "passed"],
    ])
  })

  it("is not applicable in SARIF, which lists it only with includePassed", () => {
    const getKinds = (includePassed: boolean) => {
      const sarif = JSON.parse(
        renderSarif(verdict, { location: "repo-contract.config.ts", includePassed }),
      ) as { runs: { results: { kind: string; level: string }[] }[] }
      return sarif.runs[0]?.results.map(({ kind, level }) => [kind, level])
    }
    expect(getKinds(true)).toEqual([
      ["notApplicable", "none"],
      ["pass", "none"],
    ])
    expect(getKinds(false)).toEqual([])
  })

  it("is not attested as passed", () => {
    const statement = JSON.parse(
      renderTestResultAttestation(verdict, {
        subject: [{ name: "_", digest: { gitCommit: "a".repeat(40) } }],
        configuration: [{ uri: "https://example.com/config" }],
      }),
    ) as { predicate: unknown }
    expect(statement.predicate).toMatchObject({
      result: "PASSED",
      passedTests: ["Lint"],
      warnedTests: [],
      failedTests: [],
    })
  })

  it("is a skip in a trace, not an error", () => {
    const ended: Record<string, unknown>[] = []
    const startSpan = () => {
      const seen: Record<string, unknown> = {}
      return {
        setAttribute: (key: string, value: unknown) => {
          seen[key] = value
        },
        setStatus: () => {
          seen.error = true
        },
        end: () => ended.push(seen),
      }
    }
    // Attributes given when a span starts are read here too.
    const tracer = {
      startSpan: (_name: string, options?: { attributes?: object }) => {
        const span = startSpan()
        for (const [key, value] of Object.entries(options?.attributes ?? {}))
          span.setAttribute(key, value)
        return span
      },
    }
    recordRunTrace({ evidence, verdict }, { tracer })
    const results = ended.map((span) => span["cicd.pipeline.task.run.result"])
    const reported = results.filter((result) => result !== undefined).map(String)
    expect(reported.sort((a, b) => a.localeCompare(b))).toEqual(["skip", "success"])
    expect(ended.some((span) => span.error === true)).toBe(false)
  })
})
