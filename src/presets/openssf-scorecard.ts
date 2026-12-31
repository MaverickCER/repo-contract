import type { CheckDefinitionConfig } from "../types.js"
import { ownOptions, checkPaths, shownValue } from "./rules/option-checks.js"
import { evaluateScorecard, isScorecardResult } from "./rules/scorecard-report.js"
import { requiringExit } from "./shared/tool-run.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { ownFields } from "../parsing/own-fields.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { READ_IF_PRESENT_SOURCE, checkUnreadableFile } from "./shared/unreadable-file.js"

/** Options accepted by {@link createOpenssfScorecardCheck}. */
export interface OpenssfScorecardOptions {
  /**
   * Where the Scorecard JSON result is, relative to the working directory. Write it with
   * `scorecard --format json --output <path>` before this check runs.
   * @defaultValue `"reports/scorecard.json"`
   */
  readonly report?: string
  /**
   * The lowest overall score, from 0 to 10.
   * @defaultValue `7`
   */
  readonly minScore?: number
  /**
   * The lowest score for named checks, such as `{ "Token-Permissions": 10 }`. Each value is from 0 to 10.
   * @defaultValue `{}`
   */
  readonly checkMinimums?: Readonly<Record<string, number>>
}

const READER_SOURCE = String.raw`
${READ_IF_PRESENT_SOURCE}
const file = process.argv[1]
const text = readIfPresent(file)
if (text === undefined) {
  process.stdout.write(JSON.stringify({ error: "missing", file }))
  process.exit(1)
}
try {
  process.stdout.write(JSON.stringify({ result: JSON.parse(text) }))
} catch {
  process.stdout.write(JSON.stringify({ error: "invalid", file }))
  process.exit(1)
}
`

/**
 * @param option - the option's name.
 * @param value - the number to check.
 * @throws {RangeError} when it is not a number from 0 to 10.
 */
function checkScore(option: string, value: unknown): void {
  if (typeof value !== "number" || !(value >= 0 && value <= 10)) {
    throw new RangeError(
      `createOpenssfScorecardCheck: ${option} must be a number from 0 to 10, got ${shownValue(value)}.`,
    )
  }
}

/**
 * Reads an OpenSSF Scorecard JSON result and fails when the overall score, or a named check, is
 * under its floor. The check never calls the network: it reads a file that `scorecard --format
 * json` wrote. A check Scorecard could not decide (score -1) does not meet a floor named for it.
 * @param options - configuration for this check; see {@link OpenssfScorecardOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when an option is malformed.
 * @example
 * ```ts
 * import { createOpenssfScorecardCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   scorecard: createOpenssfScorecardCheck({ minScore: 7, checkMinimums: { "Token-Permissions": 10 } }),
 * }
 * ```
 * @beta
 */
export function createOpenssfScorecardCheck(
  options: OpenssfScorecardOptions = {},
): CheckDefinitionConfig {
  options = ownOptions("createOpenssfScorecardCheck", options)
  const { report = "reports/scorecard.json", minScore = 7, checkMinimums: given = {} } = options

  checkPaths("createOpenssfScorecardCheck", { report })
  checkScore("minScore", minScore)
  const checkMinimums = ownOptions("createOpenssfScorecardCheck checkMinimums", given)
  for (const [name, minimum] of Object.entries(checkMinimums))
    checkScore(`checkMinimums[${JSON.stringify(name)}]`, minimum)

  const produce = {
    command: `scorecard --local . --format json --output ${report}`,
    docs: "https://github.com/ossf/scorecard#usage",
  }

  return {
    run: ["node", "-e", READER_SOURCE, report],
    output: { format: "json" },
    policy: requiringExit("The Scorecard reader", [0], ({ result }) => {
      const terminated = checkTerminatedAbnormally(result, "The Scorecard reader")
      if (terminated) return terminated
      const unreadable = checkUnreadableFile(result)
      if (unreadable) return unreadable

      const value: unknown =
        result.output?.success === true ? ownFields(result.output.value) : undefined
      const printed = getIsObject(value) ? value : undefined
      if (!isScorecardResult(printed?.result)) {
        const why =
          printed?.error === "missing"
            ? `${report} does not exist. Run Scorecard and write its JSON there first.`
            : `${report} is not a Scorecard JSON result with a score and a list of checks.`
        return { outcome: "fail", rationale: `OpenSSF Scorecard: ${why}`, fix: produce }
      }
      return evaluateScorecard(printed.result, { minScore, checkMinimums }, report)
    }),
  }
}
