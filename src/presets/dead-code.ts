import type { CheckDefinitionConfig } from "../types.js"
import { exitsWith, listsAny, reportOf, requiringExit } from "./shared/tool-run.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { checkOptionsObject } from "./rules/option-checks.js"

/**
 * Knip does not expose the serialized JSON reporter result as a public
 * TypeScript type, so the local evidence type below intentionally models
 * that JSON contract. This targets knip's `json` reporter as of knip 6:
 * `{ issues: KnipIssue[] }`, one entry per file. Each entry carries an array
 * per issue category, and knip 6 reports unused files in `issues[].files`.
 * The policy reports each issue's category and name instead of only a
 * count.
 */
interface KnipIssueEntry {
  readonly name: string
  readonly line?: number
  readonly col?: number
  readonly pos?: number
}

/** `duplicates`/`cycles` group several symbols together; every other category is a flat entry. */
type KnipCategory = readonly (KnipIssueEntry | readonly KnipIssueEntry[])[]

interface KnipIssue {
  readonly file: string
  readonly dependencies?: KnipCategory
  readonly devDependencies?: KnipCategory
  readonly optionalPeerDependencies?: KnipCategory
  readonly unlisted?: KnipCategory
  readonly unresolved?: KnipCategory
  readonly exports?: KnipCategory
  readonly types?: KnipCategory
  readonly nsExports?: KnipCategory
  readonly nsTypes?: KnipCategory
  readonly namespaceMembers?: KnipCategory
  readonly enumMembers?: KnipCategory
  readonly binaries?: KnipCategory
  readonly duplicates?: KnipCategory
  readonly cycles?: KnipCategory
  readonly files?: KnipCategory
}

interface KnipReport {
  readonly issues: readonly KnipIssue[]
}

/** Options accepted by {@link deadCode}. */
interface DeadCodeOptions {
  /**
   * devDependency names to exclude from the "unused devDependency" issue
   * category: e.g. CLI tools knip has no way to see are used, because
   * nothing `import`s them. The list travels through knip's
   * `--reporter-options` flag (see `readReporterOptions`), not a closure. So
   * the exempt list this check ran with is visible on the recorded command
   * line and in persisted evidence, not only in this file's source. Defaults
   * to an empty list: repo-contract ships no built-in exemptions; add your
   * repository's here.
   */
  readonly exemptUnusedDevDependencies?: readonly string[]
}

/**
 * Recovers the JSON payload knip's `--reporter-options` flag was invoked
 * with, if any. This is how `deadCode`'s exempt list gets from `run` back
 * into the policy purely via `result.args`: see {@link DeadCodeOptions}.
 * @param args - the exact argv the check's command was spawned with (`CheckEvidence.args`).
 * @returns the parsed `--reporter-options` payload, or `undefined` if the flag is absent or its value isn't valid JSON.
 */
function readReporterOptions(args: readonly string[]): DeadCodeOptions | undefined {
  const flagIndex = args.indexOf("--reporter-options")
  const raw = flagIndex === -1 ? undefined : args[flagIndex + 1]

  // Provably equivalent, not a coverage gap. `JSON.parse(undefined)` (what
  // happens if this guard is removed or forced false) always throws
  // ("undefined" is not valid JSON, confirmed empirically). The catch block
  // below already converts that back to `undefined`: the exact same
  // observable result this early return produces. Kept for clarity (avoids
  // relying on that throw-and-catch as the mechanism), not for behavior no
  // test can otherwise reach.
  if (raw === undefined) {
    return undefined
  }

  // Provably equivalent, not a coverage gap. The catch block below is the
  // last statement in the function. An empty block there falls off the
  // end and implicitly returns `undefined` anyway, identical to its
  // explicit `return undefined`. Kept for clarity, not for behavior no
  // test can otherwise reach.
  try {
    return JSON.parse(raw) as DeadCodeOptions
  } catch {
    return undefined
  }
}

/**
 * Renders one category entry as `{ name, location }`. `duplicates`/`cycles` entries are a
 * group of symbols (knip pushes `symbols.map(...)`); every other category is a flat entry.
 * @param entry - a single `KnipIssueEntry`, or a `duplicates`/`cycles` group of them.
 * @returns the joined symbol name(s) and a `:line:col` suffix (empty for a group or a
 *   location-less entry).
 */
function formatEntry(entry: KnipIssueEntry | readonly KnipIssueEntry[]): {
  readonly name: string
  readonly location: string
} {
  if (Array.isArray(entry)) {
    const group = entry as readonly KnipIssueEntry[]
    return { name: group.map((member) => member.name).join(", "), location: "" }
  }

  const single = entry as KnipIssueEntry
  const location =
    typeof single.line === "number" ? `:${String(single.line)}:${String(single.col ?? 1)}` : ""
  return { name: single.name, location }
}

/**
 * Dead/unused-code detection via knip.
 * @param options - configuration for this check; see {@link DeadCodeOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @example
 * ```ts
 * import { deadCode } from "repo-contract/presets"
 *
 * export const checks = {
 *   "dead-code": deadCode(),
 * }
 * ```
 * @beta
 */
export function deadCode(options: DeadCodeOptions = {}): CheckDefinitionConfig {
  checkOptionsObject("deadCode", options)
  const { exemptUnusedDevDependencies = [] } = options

  return {
    run: [
      "knip",
      "--reporter",
      "json",
      "--reporter-options",
      JSON.stringify({ exemptUnusedDevDependencies } satisfies DeadCodeOptions),
    ],
    output: { format: "json" },
    policy: requiringExit(
      "Knip",
      ({ result }) => exitsWith(listsAny(reportOf(result).issues)),
      ({ result }) => {
        const missing = checkDependencyInstalled(result, "knip")
        if (missing) return missing

        const terminated = checkTerminatedAbnormally(result, "Knip")
        if (terminated) return terminated

        if (!result.output?.success) {
          return { outcome: "fail", rationale: "Knip output could not be parsed as JSON." }
        }

        // `output.success` only means `JSON.parse` didn't throw: `value` is `unknown` at
        // runtime. Guard that it is an object (not `null` or a primitive) before trusting the
        // `KnipReport` cast. A policy TypeError then never escapes into the run.
        const value: unknown = result.output.value

        if (typeof value !== "object" || value === null) {
          return { outcome: "fail", rationale: "Knip produced invalid JSON report data." }
        }

        const report = value as KnipReport

        if (!Array.isArray(report.issues)) {
          return { outcome: "fail", rationale: "Knip produced invalid JSON report data." }
        }

        // Re-annotated rather than used directly. `Array.isArray` narrows its
        // argument to `any[]` regardless of the checked value's declared type (a
        // long-standing TypeScript limitation). So `report.issues` would
        // otherwise silently lose its element type below.
        const issues: readonly KnipIssue[] = report.issues

        const exemptDevDependencies = new Set(
          readReporterOptions(result.args)?.exemptUnusedDevDependencies ?? [],
        )

        const details: string[] = []

        for (const issue of issues) {
          const addEntries = (
            label: string,
            entries: KnipCategory | undefined,
            ignored: ReadonlySet<string> = new Set(),
          ): void => {
            for (const entry of entries ?? []) {
              const { name, location } = formatEntry(entry)

              if (ignored.has(name)) {
                continue
              }

              details.push(`${issue.file}${location}: ${label}: ${name}`)
            }
          }

          addEntries("unused dependency", issue.dependencies)
          addEntries("unused devDependency", issue.devDependencies, exemptDevDependencies)
          addEntries("unused optional peer dependency", issue.optionalPeerDependencies)
          addEntries("unlisted dependency", issue.unlisted)
          addEntries("unresolved import", issue.unresolved)
          addEntries("unused export", issue.exports)
          addEntries("unused export (namespace)", issue.nsExports)
          addEntries("unused type", issue.types)
          addEntries("unused type (namespace)", issue.nsTypes)
          addEntries("unused namespace member", issue.namespaceMembers)
          addEntries("unused enum member", issue.enumMembers)
          addEntries("unlisted binary", issue.binaries)
          addEntries("duplicate export", issue.duplicates)
          addEntries("circular dependency", issue.cycles)
          addEntries("unused file", issue.files)
        }

        if (details.length === 0) {
          return { outcome: "pass", rationale: "Knip reported 0 issues." }
        }

        return {
          outcome: "fail",
          rationale: [
            `Knip reported ${String(details.length)} issue(s):`,
            ...details.map((detail: string) => `- ${detail}`),
          ].join("\n"),
        }
      },
    ),
  }
}
