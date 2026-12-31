import type { CheckDefinitionConfig } from "../types.js"
import { exitsWith, hasFlaky, reportOf, requiringExit } from "./shared/tool-run.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"
import { ownFields } from "../parsing/own-fields.js"
import { getIsObject } from "../parsing/get-is-object.js"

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

/**
 * @param value - a candidate field.
 * @param check - what each item must be.
 * @returns whether the field is absent or a list of such items.
 */
function getIsOptionalList(value: unknown, check: (item: unknown) => boolean): boolean {
  if (value === undefined) return true
  if (!Array.isArray(value)) return false
  const listed: readonly unknown[] = value
  return listed.every(check)
}

/**
 * @param value - one test result, untrusted.
 * @returns whether its error, when present, is an object whose message, when present, is text.
 */
function getIsTestResult(value: unknown): value is PlaywrightTestResult {
  if (!getIsObject(value)) return false
  const { error, status } = value
  if (status !== undefined && typeof status !== "string") return false
  if (error === undefined) return true
  return getIsObject(error) && (error.message === undefined || typeof error.message === "string")
}

/**
 * @param value - one test, untrusted.
 * @returns whether its results, when present, are a list of well-formed results.
 */
function getIsTest(value: unknown): value is PlaywrightTest {
  return getIsObject(value) && getIsOptionalList(value.results, getIsTestResult)
}

/**
 * @param value - one spec, untrusted.
 * @returns whether it has a title and an `ok` flag, and its optional fields have their types.
 */
function getIsSpec(value: unknown): value is PlaywrightSpec {
  return (
    getIsObject(value) &&
    typeof value.title === "string" &&
    typeof value.ok === "boolean" &&
    (value.file === undefined || typeof value.file === "string") &&
    (value.line === undefined || typeof value.line === "number") &&
    getIsOptionalList(value.tests, getIsTest)
  )
}

/**
 * Checks a suite and, recursively, the suites inside it, as Playwright's `JSONReportSuite`.
 * @param value - one suite, untrusted.
 * @returns whether it has a title and every spec and nested suite is well formed.
 */
function getIsSuite(value: unknown): value is PlaywrightSuite {
  return (
    getIsObject(value) &&
    typeof value.title === "string" &&
    getIsOptionalList(value.specs, getIsSpec) &&
    getIsOptionalList(value.suites, getIsSuite)
  )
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
 * @returns a new check definition on every call, so a config can spread it and override any field.
 * @beta
 * @example
 * ```ts
 * import { spawn } from "node:child_process"
 * import { defineRepoContract } from "repo-contract"
 * import { createE2eCheck } from "repo-contract/presets"
 *
 * export default defineRepoContract({ spawn, env: process.env, checks: { e2e: createE2eCheck() } })
 * ```
 */
export function createE2eCheck(): CheckDefinitionConfig {
  return withFixOnFail(
    {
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

          // `output.success` only means `JSON.parse` didn't throw: the stats and every suite, spec,
          // test and result are checked before the verdict reads them.
          const value: unknown = ownFields(result.output.value)
          if (!getIsObject(value) || !getIsOptionalList(value.suites, getIsSuite)) {
            return { outcome: "fail", rationale: "Playwright produced invalid JSON report data." }
          }
          const suites: readonly PlaywrightSuite[] = Array.isArray(value.suites) ? value.suites : []
          const { stats } = value

          if (
            !getIsObject(stats) ||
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
            const details = collectFailingSpecs(suites)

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
    },
    guideFix("presets"),
  )
}
