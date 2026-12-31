import type { PolicyResult } from "../../types.js"

/** One gzip budget: a built file, the most it may weigh, and the name the report shows. */
export interface SizeBudget {
  /** The file to measure, relative to the working directory, with `/` separators. */
  readonly file: string
  /** The most gzipped bytes the file and every chunk it imports may weigh together. */
  readonly maxGzipBytes: number
  /**
   * The name a report line shows. Defaults to `file`.
   * @defaultValue the `file` value
   */
  readonly label?: string
}

/** One measured file as the measuring script prints it. `gzipBytes` is `null` for a missing file. */
export interface SizeMeasurement {
  readonly file: string
  readonly gzipBytes: number | null
}

/**
 * Judges measurements against budgets. A budget is met at exactly its limit. Each budget is matched
 * to its measurement by file, never by anything the script echoes back.
 * @param budgets - the budgets to enforce.
 * @param measurements - what the script measured.
 * @param buildCommand - the command that rebuilds the files, offered as the next step.
 * @returns the verdict: a pass naming every figure, or a fail listing every problem.
 */
export function evaluateSizeBudgets(
  budgets: readonly SizeBudget[],
  measurements: readonly SizeMeasurement[],
  buildCommand: string,
): PolicyResult {
  const details: string[] = []
  const summary: string[] = []

  for (const budget of budgets) {
    const label = budget.label ?? budget.file
    const measured = measurements.find((candidate) => candidate.file === budget.file)

    if (measured === undefined) {
      details.push(`${label} (${budget.file}): the measurement has no entry for this file`)
    } else if (measured.gzipBytes === null) {
      details.push(`${label} (${budget.file}): missing, run \`${buildCommand}\` first`)
    } else if (measured.gzipBytes > budget.maxGzipBytes) {
      details.push(
        `${label} (${budget.file}): ${String(measured.gzipBytes)}B gzip exceeds ${String(budget.maxGzipBytes)}B budget`,
      )
    } else {
      summary.push(`${label}: ${String(measured.gzipBytes)}B / ${String(budget.maxGzipBytes)}B`)
    }
  }

  if (details.length > 0) {
    return {
      outcome: "fail",
      rationale: [
        `size found ${String(details.length)} issue(s). Trim the code or raise the budget with a reason:`,
        ...details.map((detail) => `- ${detail}`),
      ].join("\n"),
      fix: { command: buildCommand },
    }
  }

  return {
    outcome: "pass",
    rationale: `All gzip size budgets were met (${summary.join(", ")}).`,
  }
}
