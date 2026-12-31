import type { PolicyContext, PolicyFix, PolicyResult } from "../../types.js"
import { combinedOutput } from "./exit-code-fail-rationale.js"
import { requiringExit } from "./tool-run.js"
import { checkTerminatedAbnormally } from "./terminal-status.js"
import { checkUnreadableFile } from "./unreadable-file.js"
import { ownFields } from "../../parsing/own-fields.js"
import { getIsObject } from "../../parsing/get-is-object.js"
import { getIsStringList } from "../../parsing/get-is-string-list.js"

/** What a preset's own `node -e` script prints: its findings and the sentence that explains a pass. */
export interface ScriptReport {
  /** One line per problem the script found; empty when the repository is fine. */
  readonly findings: readonly string[]
  /** The sentence a passing run reports. */
  readonly summary: string
}

const MAX_LISTED = 20

/**
 * @param value - the parsed script output, untrusted.
 * @returns whether it has the shape the preset scripts print.
 */
function getIsScriptReport(value: unknown): value is ScriptReport {
  return getIsObject(value) && typeof value.summary === "string" && getIsStringList(value.findings)
}

/**
 * Builds the policy of a preset that runs its own `node -e` script and reads the JSON report it prints.
 * Every failure carries `fix`, and a long finding list is cut to 20 lines with a count of the rest.
 * @param tool - the check's display name, for rationales.
 * @param headline - the first line of a failure, given the number of findings.
 * @param fix - the next step shown with every failure.
 * @returns the policy.
 */
export function scriptFindingsPolicy(
  tool: string,
  headline: (count: number) => string,
  fix: PolicyFix,
): (context: PolicyContext) => PolicyResult {
  const fail = (rationale: string): PolicyResult => ({ outcome: "fail", rationale })
  const judged = requiringExit(tool, [0], ({ result }: PolicyContext): PolicyResult => {
    const terminated = checkTerminatedAbnormally(result, tool)
    if (terminated) return terminated

    const value: unknown =
      result.output?.success === true ? ownFields(result.output.value) : undefined
    if (!getIsScriptReport(value)) {
      const printed = combinedOutput(result)
      return fail(
        printed.length > 0
          ? `${tool} script printed no valid JSON report. It printed:\n${printed}`
          : `${tool} script printed no valid JSON report.`,
      )
    }
    if (value.findings.length === 0) return { outcome: "pass", rationale: value.summary }

    const listed = value.findings.slice(0, MAX_LISTED).map((finding) => `- ${finding}`)
    const more =
      value.findings.length > MAX_LISTED
        ? [`- ...and ${String(value.findings.length - MAX_LISTED)} more`]
        : []
    return fail([headline(value.findings.length), ...listed, ...more].join("\n"))
  })
  // The exit-code guard builds its own failure, so the fix is attached once, here.
  return (context) => {
    // A file the script could not read is named with its code, never judged by the exit-code guard as a failed run.
    const unreadable = checkUnreadableFile(context.result)
    if (unreadable) return unreadable
    const verdict = judged(context)
    return verdict.outcome === "fail" ? { ...verdict, fix } : verdict
  }
}
