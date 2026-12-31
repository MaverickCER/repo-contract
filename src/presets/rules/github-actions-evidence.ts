import { globMatch } from "../../helpers/glob-match.js"
import type { PolicyResult } from "../../types.js"

/** One workflow finding, from the built-in rules or from a tool the check ran. */
export interface WorkflowFinding {
  /** What is wrong, in one sentence. */
  readonly message: string
  /** The workflow file, relative to the working directory, with `/` separators. */
  readonly file: string
  /** The 1-based line, or 0 when the finding has no line. */
  readonly line: number
  /** The 1-based column, or 0 when the finding has no column. */
  readonly column: number
  /** The rule or tool category, such as `unpinned-action` or an actionlint kind. */
  readonly kind: string
  /** For `unpinned-action`: the `uses` value, which an allow entry matches. */
  readonly uses?: string
}

/** What the scanning step prints: `ok: false` means a tool could not run, never that it found something. */
export type WorkflowEvidence =
  | {
      readonly ok: true
      readonly filesScanned: number
      readonly findings: readonly WorkflowFinding[]
      /** Tools that were not installed and so did not run. Absent in older evidence. */
      readonly skipped?: readonly string[]
    }
  | { readonly ok: false; readonly error: string }

/** A `uses` value allowed to stay unpinned, with the reason. */
export interface UnpinnedAllowEntry {
  /** The `uses` value or a glob over it, such as `"./.github/actions/*"`. */
  readonly uses: string
  /** Why it may stay unpinned. Required and non-empty. */
  readonly reason: string
}

export const HARDENING_DOCS =
  "https://docs.github.com/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions"
const ACTIONLINT_INSTALL = "https://github.com/rhysd/actionlint/blob/main/docs/install.md"
const MAX_LISTED = 25

/**
 * Judges the scanning step's evidence.
 * @param evidence - what the scanning step printed.
 * @param allow - `uses` values allowed to stay unpinned.
 * @param dirs - the workflow directories scanned, for the empty-scan message.
 * @returns a pass, or a fail that lists each finding and carries a next step.
 */
export function evaluateWorkflowEvidence(
  evidence: WorkflowEvidence,
  allow: readonly UnpinnedAllowEntry[],
  dirs: readonly string[],
): PolicyResult {
  if (!evidence.ok) {
    return {
      outcome: "fail",
      rationale: `github-actions could not be evaluated: ${evidence.error}`,
      fix: { docs: ACTIONLINT_INSTALL },
    }
  }
  if (evidence.filesScanned === 0) {
    return { outcome: "pass", rationale: `No ${dirs.join(", ")} files to check.` }
  }

  const findings = evidence.findings.filter(
    ({ kind, uses }) =>
      kind !== "unpinned-action" ||
      uses === undefined ||
      !allow.some((entry) => globMatch(uses, entry.uses)),
  )
  const skipped =
    evidence.skipped !== undefined && evidence.skipped.length > 0
      ? ` Skipped, not installed: ${evidence.skipped.join(", ")}.`
      : ""

  if (findings.length === 0) {
    return {
      outcome: "pass",
      rationale: `github-actions found 0 issue(s) across ${String(evidence.filesScanned)} workflow file(s).${skipped}`,
    }
  }

  const listed = findings
    .slice(0, MAX_LISTED)
    .map(
      (finding) =>
        `- ${finding.file}:${String(finding.line)}:${String(finding.column)} [${finding.kind}] ${finding.message}`,
    )
  const more =
    findings.length > MAX_LISTED ? [`- ...and ${String(findings.length - MAX_LISTED)} more`] : []
  return {
    outcome: "fail",
    rationale: [
      `github-actions found ${String(findings.length)} issue(s) across ${String(evidence.filesScanned)} workflow file(s):`,
      ...listed,
      ...more,
    ].join("\n"),
    fix: { docs: HARDENING_DOCS },
  }
}
