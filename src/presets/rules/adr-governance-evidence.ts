import type { PolicyResult } from "../../types.js"
import { getIsObject } from "../../parsing/get-is-object.js"
import { getIsStringList } from "../../parsing/get-is-string-list.js"

/** What the scanning step prints. `satisfied` is the one fact the verdict gates on. */
export interface AdrGovernanceReport {
  readonly baseRef: string
  /** Changed files under a governed path, including a file moved out of one. */
  readonly governedFilesTouched: readonly string[]
  /** Changed files under the ADR folder, in any way. */
  readonly adrFilesTouched: readonly string[]
  /** How many commit messages were scanned for `ADR NNNN`. */
  readonly commitsScanned: number
  /** Every `ADR NNNN` found, whether or not the number names a file. */
  readonly referencedAdrNumbers: readonly string[]
  /** The referenced numbers that name a file in the ADR folder. */
  readonly resolvedAdrNumbers: readonly string[]
  readonly satisfied: boolean
}

/**
 * @param report - the value the scanner printed, untrusted.
 * @returns whether it has every field the verdict reads.
 */
export function isAdrReport(report: unknown): report is AdrGovernanceReport {
  return (
    getIsObject(report) &&
    typeof report.baseRef === "string" &&
    getIsStringList(report.governedFilesTouched) &&
    getIsStringList(report.adrFilesTouched) &&
    typeof report.commitsScanned === "number" &&
    getIsStringList(report.resolvedAdrNumbers) &&
    typeof report.satisfied === "boolean"
  )
}

/**
 * @param items - path prefixes.
 * @returns them as a phrase: `a`, `a or b`, `a, b or c`.
 */
function phrase(items: readonly string[]): string {
  const allButLast = items.slice(0, -1).join(", ")
  return [allButLast, ...items.slice(-1)].filter((part) => part !== "").join(" or ")
}

/**
 * Judges the scan: a change under a governed path must touch the ADR folder or cite an ADR that
 * exists in a commit message of the branch.
 * @param report - what the scanner printed.
 * @param governed - the governed path prefixes, for the message.
 * @param adrDir - the ADR folder, for the message.
 * @returns the verdict.
 */
export function evaluateAdrReport(
  report: AdrGovernanceReport,
  governed: readonly string[],
  adrDir: string,
): PolicyResult {
  if (report.governedFilesTouched.length === 0) {
    return {
      outcome: "pass",
      rationale: `No files under ${phrase(governed)} changed relative to ${report.baseRef}. Nothing is governed by this check.`,
    }
  }
  if (report.adrFilesTouched.length > 0) {
    return {
      outcome: "pass",
      rationale: [
        `${String(report.adrFilesTouched.length)} file(s) under ${adrDir}/ were touched in this diff:`,
        ...report.adrFilesTouched.map((file) => `- ${file}`),
      ].join("\n"),
    }
  }
  if (report.satisfied) {
    return {
      outcome: "pass",
      rationale: `Governed files changed, but a commit message references existing ADR(s): ${report.resolvedAdrNumbers.join(", ")}.`,
    }
  }
  return {
    outcome: "fail",
    rationale: [
      `${String(report.governedFilesTouched.length)} file(s) under ${phrase(governed)} changed relative to ${report.baseRef}, but no ${adrDir}/ file was touched and none of the ${String(report.commitsScanned)} commit message(s) on this branch references an existing ADR:`,
      ...report.governedFilesTouched.map((file) => `- ${file}`),
      `Add or amend an ADR under ${adrDir}/, or reference one (for example "ADR 0002") in a commit message on this branch.`,
    ].join("\n"),
    fix: { docs: "https://adr.github.io/" },
  }
}
