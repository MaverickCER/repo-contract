import type { CheckSchema, Evidence, Verdict } from "../types.js"
import { messageOf, sortedChecks } from "./format-common.js"

/**
 * Options for {@link renderJunit}.
 * @public
 */
export interface RenderJunitOptions {
  /**
   * The suite name, also used as every test case's `classname`. Test tabs group cases by it.
   * @defaultValue `"repo-contract"`
   */
  readonly suiteName?: string
}

/**
 * @param code - A Unicode code point.
 * @returns Whether XML 1.0 allows it. Lone surrogates, most control characters, U+FFFE and U+FFFF are not allowed. A code
 * point is never above U+10FFFF, so the last range needs no upper bound.
 */
function allowed(code: number): boolean {
  return (
    code === 0x9 ||
    code === 0xa ||
    code === 0xd ||
    (code >= 0x20 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    code >= 0x10000
  )
}

/**
 * @param text - Any text.
 * @returns The text with forbidden characters removed and the five XML specials written as entities.
 */
function escapeXml(text: string): string {
  return text
    .replace(/[\s\S]/gu, (char) => (allowed(char.codePointAt(0) ?? 0) ? char : ""))
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

/**
 * @param ms - A duration in milliseconds.
 * @returns Seconds with three decimals, the unit JUnit readers expect.
 */
function seconds(ms: number): string {
  return (ms / 1000).toFixed(3)
}

/**
 * Turns a run's verdict into JUnit XML, the de-facto test report schema that CI systems show in their test
 * tabs. There is one `testcase` per check, sorted by id. A `fail` carries a `failure`
 * whose message is the first line of the rationale and whose body is the rationale plus the fix command and
 * docs link. JUnit has no warning, so a `warn` passes and keeps its rationale in `system-out`. A skipped check carries a `skipped` with its rationale. Times come from
 * the evidence and are `0.000` without it. The function writes no file.
 * @example
 * ```ts
 * import { writeFileSync } from "node:fs"
 * import { renderJunit, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * const run = await runRepoContract(config)
 * writeFileSync("reports/contract.junit.xml", renderJunit(run.verdict, run.evidence))
 * ```
 * @param verdict - The run's verdict.
 * @param evidence - The run's evidence. Absent by default, and then every time is zero.
 * @param options - The suite name.
 * @returns The XML document as text.
 * @throws {TypeError} When `suiteName` is empty.
 * @public
 */
export function renderJunit<TChecks extends CheckSchema>(
  verdict: Verdict<TChecks>,
  evidence?: Evidence<TChecks>,
  options: RenderJunitOptions = {},
): string {
  const suite = options.suiteName ?? "repo-contract"
  if (suite === "") {
    throw new TypeError("renderJunit: suiteName must be a non-empty string, got an empty one.")
  }
  const checks = sortedChecks(verdict)
  const durations: Readonly<Record<string, { readonly durationMs: number } | undefined>> =
    evidence?.checks ?? {}
  const failures = checks.filter(([, r]) => r.outcome === "fail").length
  const skipped = checks.filter(([, r]) => r.skipped === true).length
  const total = seconds(evidence?.durationMs ?? 0)
  const counts = `tests="${checks.length}" failures="${failures}" skipped="${skipped}" time="${total}"`
  const stamp = evidence === undefined ? "" : ` timestamp="${escapeXml(evidence.startedAt)}"`
  const cases = checks.map(([id, result]) => {
    const head = `    <testcase classname="${escapeXml(suite)}" name="${escapeXml(id)}" time="${seconds(durations[id]?.durationMs ?? 0)}"`
    if (result.outcome === "fail") {
      const first = result.rationale.replace(/\n.*/s, "")
      return `${head}>\n      <failure message="${escapeXml(first)}" type="fail">${escapeXml(messageOf(result))}</failure>\n    </testcase>`
    }
    if (result.outcome === "warn") {
      return `${head}>\n      <system-out>${escapeXml(messageOf(result))}</system-out>\n    </testcase>`
    }
    if (result.skipped === true) {
      return `${head}>\n      <skipped message="${escapeXml(result.rationale)}"/>\n    </testcase>`
    }
    return `${head}/>`
  })
  return `${[
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<testsuites name="${escapeXml(suite)}" ${counts}>`,
    `  <testsuite name="${escapeXml(suite)}" ${counts}${stamp}>`,
    ...cases,
    `  </testsuite>`,
    `</testsuites>`,
  ].join("\n")}\n`
}
