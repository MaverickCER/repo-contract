import type { CheckDefinitionConfig } from "../types.js"
import { exitsWith, hasFlaky, reportOf, requiringExit } from "./shared/tool-run.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"

/**
 * Playwright's `--reporter=json` contract: not published as a
 * TypeScript type by the tool. Suites nest (a project, then a file, then
 * `describe` blocks), so failing specs are collected recursively.
 */
interface PlaywrightTestResult {
  readonly status?: string
  readonly error?: { readonly message?: string }
}

interface PlaywrightTest {
  readonly results?: readonly PlaywrightTestResult[]
}

interface PlaywrightSpec {
  readonly title: string
  readonly file?: string
  readonly line?: number
  readonly ok: boolean
  readonly tests?: readonly PlaywrightTest[]
}

interface PlaywrightSuite {
  readonly title: string
  readonly specs?: readonly PlaywrightSpec[]
  readonly suites?: readonly PlaywrightSuite[]
}

interface PlaywrightStats {
  readonly expected: number
  readonly unexpected: number
  readonly flaky: number
  readonly skipped: number
}

interface PlaywrightReport {
  readonly suites?: readonly PlaywrightSuite[]
  readonly stats?: PlaywrightStats
}

/**
 * Recursively collects one human-readable line per failing spec across a (possibly nested) suite tree.
 * @param suites - the suite tree to walk, as `PlaywrightReport.suites` or a suite's nested `suites`.
 * @returns one line per failing spec, depth-first: its `file:line`, its title, and its last error message when there is one.
 */
function collectFailingSpecs(suites: readonly PlaywrightSuite[]): string[] {
  const details: string[] = []

  for (const suite of suites) {
    for (const spec of suite.specs ?? []) {
      if (spec.ok) continue

      const location = spec.line !== undefined ? `:${String(spec.line)}` : ""
      // Provably equivalent, not a coverage gap. A mutated `?? []` fallback
      // may substitute non-array/non-test garbage here. Every field access on
      // it below (`.results`, `.error`, `.message`) still resolves safely to
      // `undefined` via its optional chaining (confirmed by hand-tracing
      // both fallback sites). That converges on the same `message: undefined`
      // this line already produces for an empty
      // `spec.tests`/`t.results`. No test can observe a difference.
      const lastResult = (spec.tests ?? []).flatMap((t) => t.results ?? []).at(-1)
      const message = lastResult?.error?.message?.trim()

      details.push(
        `${spec.file ?? suite.title}${location} ${spec.title}${message ? `: ${message}` : ""}`,
      )
    }

    if (suite.suites) details.push(...collectFailingSpecs(suite.suites))
  }

  return details
}

/**
 * End-to-end test execution via Playwright, reading its JSON reporter output.
 * @beta
 */
export const e2e: CheckDefinitionConfig = {
  run: ["playwright", "test", "--reporter=json"],
  output: { format: "json" },
  policy: requiringExit(
    "Playwright",
    ({ result }) => exitsWith(hasFlaky(reportOf(result))),
    ({ result }) => {
      const missing = checkDependencyInstalled(result, "@playwright/test")
      if (missing) return missing

      const terminated = checkTerminatedAbnormally(result, "Playwright")
      if (terminated) return terminated

      if (!result.output?.success) {
        return { outcome: "fail", rationale: "Playwright output could not be parsed as JSON." }
      }

      // `output.success` only means `JSON.parse` didn't throw: `value` is `unknown` at
      // runtime. Guard it is an object before trusting the cast, matching how
      // dead-code.ts / duplication.ts guard theirs, so `.stats` never throws out of the policy.
      const value: unknown = result.output.value

      if (typeof value !== "object" || value === null) {
        return { outcome: "fail", rationale: "Playwright produced invalid JSON report data." }
      }

      const report = value as PlaywrightReport
      const stats = report.stats

      if (
        !stats ||
        typeof stats.expected !== "number" ||
        typeof stats.unexpected !== "number" ||
        typeof stats.flaky !== "number"
      ) {
        // The outcome checks below compare these counters numerically: a
        // missing or non-numeric counter must fail cleanly, not slip through every
        // comparison as `false`.
        return { outcome: "fail", rationale: "Playwright produced invalid JSON report data." }
      }

      // A run that executed nothing (no test files matched, a `--grep` or
      // project filter that selected nothing, every test skipped) has 0
      // unexpected failures by construction. That is no evidence the suite
      // passes, so it must not read as a pass.
      if (stats.expected + stats.unexpected + stats.flaky === 0) {
        const skipped = typeof stats.skipped === "number" ? stats.skipped : 0
        return {
          outcome: "fail",
          rationale: `Playwright ran 0 tests (${String(skipped)} skipped). Check that testDir/testMatch, --grep and --project select the intended tests.`,
        }
      }

      if (stats.unexpected === 0 && stats.flaky === 0) {
        return {
          outcome: "pass",
          rationale: `Playwright completed ${String(stats.expected)} test(s) with 0 unexpected failures.`,
        }
      }

      if (stats.unexpected > 0) {
        // Provably equivalent, not a coverage gap. collectFailingSpecs itself
        // only ever reads `.specs`/`.suites` off each element via safe
        // optional chaining (see its comment). So substituting non-suite
        // garbage for an absent `report.suites` still yields zero
        // collected detail lines either way.
        const details = collectFailingSpecs(report.suites ?? [])

        return {
          outcome: "fail",
          rationale: [
            `Playwright reported ${String(stats.unexpected)} unexpected failure(s):`,
            ...details.map((detail) => `- ${detail}`),
          ].join("\n"),
        }
      }

      return {
        outcome: "warn",
        rationale: `Playwright completed with ${String(stats.flaky)} flaky test(s) that eventually passed on retry.`,
      }
    },
  ),
}
