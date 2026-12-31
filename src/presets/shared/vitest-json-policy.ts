import type { ParsedOutput, PolicyResult } from "../../types.js"
import { ownFields } from "../../parsing/own-fields.js"
import { getIsObject } from "../../parsing/get-is-object.js"
import { getIsStringList } from "../../parsing/get-is-string-list.js"

// The parts of Vitest's `--reporter=json` output this evaluator reads, declared here rather than
// imported from Vitest. The output is untrusted parsed JSON. The types Vitest exports for it moved
// between major versions: `vitest/reporters` up to 4, `vitest/node` from 5. Importing them would
// tie this published package to one Vitest major.
interface VitestJsonAssertion {
  readonly status: string
  readonly fullName: string
  readonly failureMessages?: readonly string[] | null
  readonly location?: { readonly line: number; readonly column: number } | null
}

interface VitestJsonTestSuite {
  readonly name: string
  readonly assertionResults?: readonly VitestJsonAssertion[]
}

interface VitestJsonReport {
  readonly numFailedTests: number
  readonly numFailedTestSuites: number
  readonly numPassedTests: number
  readonly numTotalTests: number
  readonly numTotalTestSuites: number
  readonly testResults: readonly VitestJsonTestSuite[]
}

const COUNTERS = [
  "numFailedTests",
  "numFailedTestSuites",
  "numPassedTests",
  "numTotalTests",
  "numTotalTestSuites",
] as const

/**
 * @param value - one assertion, untrusted.
 * @returns whether it has a status and full name, and its failure messages and location, when
 *   present, have Vitest's types.
 */
function getIsAssertion(value: unknown): value is VitestJsonAssertion {
  if (!getIsObject(value)) return false
  const { failureMessages, location } = value
  return (
    typeof value.status === "string" &&
    typeof value.fullName === "string" &&
    (failureMessages === undefined ||
      failureMessages === null ||
      getIsStringList(failureMessages)) &&
    (location === undefined ||
      location === null ||
      (getIsObject(location) &&
        typeof location.line === "number" &&
        typeof location.column === "number"))
  )
}

/**
 * @param value - one suite, untrusted.
 * @returns whether it has a name and its assertions, when present, are well formed.
 */
function getIsSuite(value: unknown): value is VitestJsonTestSuite {
  if (!getIsObject(value) || typeof value.name !== "string") return false
  const { assertionResults } = value
  if (assertionResults === undefined) return true
  if (!Array.isArray(assertionResults)) return false
  const listed: readonly unknown[] = assertionResults
  return listed.every(getIsAssertion)
}

/**
 * @param value - the parsed report, untrusted.
 * @returns the report, or `undefined` when a counter, suite or assertion is not of Vitest's shape.
 */
function readReport(value: unknown): VitestJsonReport | undefined {
  if (!getIsObject(value) || !Array.isArray(value.testResults)) return undefined
  const suites: readonly unknown[] = value.testResults
  const [failed, failedSuites, passed, total, totalSuites] = COUNTERS.map((key) => value[key])
  if (
    typeof failed !== "number" ||
    typeof failedSuites !== "number" ||
    typeof passed !== "number" ||
    typeof total !== "number" ||
    typeof totalSuites !== "number" ||
    !suites.every(getIsSuite)
  ) {
    return undefined
  }
  return {
    numFailedTests: failed,
    numFailedTestSuites: failedSuites,
    numPassedTests: passed,
    numTotalTests: total,
    numTotalTestSuites: totalSuites,
    testResults: suites,
  }
}

/**
 * Interprets Vitest's `--reporter=json` output shape, and nothing else. The
 * `createTestCheck()` preset uses it for a single, un-categorized `vitest run
 * --reporter=json`. This repository's `test-unit`, `test-integration`,
 * `test-property` and `test-e2e` checks use it too. Their `run` splits tests
 * into four mutually exclusive categories via scripts/run-test-category.mjs,
 * a repository-specific concern this function knows nothing about. Each of
 * those checks owns its category-specific semantics on top of this
 * evaluator. This function stays scoped to "parse Vitest's JSON reporter
 * shape" and never grows into a general "testing policy" abstraction.
 * `output.success === false` (vitest crashed or produced unparseable output)
 * stays distinct from a substantive test failure, as in every other preset
 * in this package via `ParsedOutput.success`.
 * @param output - the vitest check's parsed `--reporter=json` output to evaluate.
 * @returns the pass/fail outcome and its rationale.
 */
export function evaluateVitestJsonPolicy(output: ParsedOutput<unknown> | undefined): PolicyResult {
  if (!output?.success) {
    return { outcome: "fail", rationale: "Vitest output could not be parsed as JSON." }
  }

  // `output.value` is `unknown`. Valid JSON that isn't Vitest's reporter shape (`null`, a
  // primitive, a wrapper that printed `{}`, a config dump, a future schema change, a suite or
  // assertion of the wrong type) must produce a fail verdict, not a TypeError out of the policy.
  const report = readReport(ownFields(output.value))
  if (report === undefined) {
    return { outcome: "fail", rationale: "Vitest produced invalid JSON report data." }
  }

  if (report.numFailedTests === 0 && report.numFailedTestSuites === 0) {
    // With nothing failed, the passed count is the number of tests that ran.
    // A run that executed nothing (no test file matched, a filter that
    // selected nothing, every test skipped) has 0 failures by construction.
    // That is no evidence the suite passes, so it must not read as a pass.
    if (report.numPassedTests === 0) {
      return {
        outcome: "fail",
        rationale: `Vitest ran 0 tests (${String(report.numTotalTests)} skipped or todo). Check that the include/exclude config, file filters and -t pattern select the intended tests.`,
      }
    }

    return {
      outcome: "pass",
      rationale: `Vitest completed ${String(report.numTotalTests)} test(s) with 0 failures across ${String(report.numTotalTestSuites)} suite(s).`,
    }
  }

  // A suite without `assertionResults` (a partial or older reporter shape) only contributes no
  // failure detail lines.
  const failures = report.testResults.flatMap((suite): string[] =>
    (suite.assertionResults ?? [])
      .filter((test) => test.status === "failed")
      .map((test) => {
        const location = test.location
          ? `:${String(test.location.line)}:${String(test.location.column)}`
          : ""

        const messages = (test.failureMessages ?? [])
          .map((message) => message.trim())
          .filter(Boolean)
          .join(" | ")

        return [`${suite.name}${location}`, test.fullName, messages].filter(Boolean).join(": ")
      }),
  )

  return {
    outcome: "fail",
    rationale: [
      `Vitest reported ${String(report.numFailedTests)} failing test(s) across ${String(report.numFailedTestSuites)} failing suite(s):`,
      ...failures.map((failure: string) => `- ${failure}`),
    ].join("\n"),
  }
}
