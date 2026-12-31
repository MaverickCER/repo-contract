import type { CheckDefinitionConfig } from "../types.js"
import { exitsWith, listsAny, reportOf, requiringExit } from "./shared/tool-run.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { ownOptions } from "./rules/option-checks.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { getIsStringList } from "../parsing/get-is-string-list.js"
import { ownFields, parseOwnJson } from "../parsing/own-fields.js"

/**
 * Knip does not expose the serialized JSON reporter result as a public
 * TypeScript type, so the local evidence type below intentionally models
 * that JSON contract. This targets knip's `json` reporter as of knip 6:
 * `{ issues: [...] }`, one entry per file. Each entry carries an array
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

/** The issue categories the verdict lists, in order, with the label each finding gets. */
const CATEGORIES: readonly (readonly [category: string, label: string])[] = [
  ["dependencies", "unused dependency"],
  ["devDependencies", "unused devDependency"],
  ["optionalPeerDependencies", "unused optional peer dependency"],
  ["unlisted", "unlisted dependency"],
  ["unresolved", "unresolved import"],
  ["exports", "unused export"],
  ["nsExports", "unused export (namespace)"],
  ["types", "unused type"],
  ["nsTypes", "unused type (namespace)"],
  ["namespaceMembers", "unused namespace member"],
  ["enumMembers", "unused enum member"],
  ["binaries", "unlisted binary"],
  ["duplicates", "duplicate export"],
  ["cycles", "circular dependency"],
  ["files", "unused file"],
]

const INVALID = "Knip produced invalid JSON report data."

/**
 * @param value - one entry of a category, untrusted.
 * @returns whether it has a text name and, when present, a numeric line, column and position.
 */
function getIsKnipEntry(value: unknown): value is KnipIssueEntry {
  return (
    getIsObject(value) &&
    typeof value.name === "string" &&
    (value.line === undefined || typeof value.line === "number") &&
    (value.col === undefined || typeof value.col === "number") &&
    (value.pos === undefined || typeof value.pos === "number")
  )
}

/**
 * Reads one category of an issue. knip writes a list of entries, and for `duplicates` and
 * `cycles` a list of groups of entries.
 * @param value - the category's value, untrusted; `undefined` when knip did not report it.
 * @returns its entries, or `undefined` when it is not well formed.
 */
function readCategory(value: unknown): KnipCategory | undefined {
  if (value === undefined) return []
  if (!Array.isArray(value)) return undefined
  const listed: readonly unknown[] = value
  const entries: (KnipIssueEntry | readonly KnipIssueEntry[])[] = []
  for (const entry of listed) {
    if (getIsKnipEntry(entry)) {
      entries.push(entry)
      continue
    }
    if (!Array.isArray(entry)) return undefined
    const members: readonly unknown[] = entry
    const group: KnipIssueEntry[] = []
    for (const member of members) {
      if (!getIsKnipEntry(member)) return undefined
      group.push(member)
    }
    entries.push(group)
  }
  return entries
}

/** Options accepted by {@link createDeadCodeCheck}. */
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
 * Recovers the exempt list knip's `--reporter-options` flag was invoked with. This is how
 * `createDeadCodeCheck()`'s exempt list gets from `run` back into the policy purely via
 * `result.args`: see {@link DeadCodeOptions}.
 * @param args - the exact argv the check's command was spawned with (`CheckEvidence.args`).
 * @returns the exempt devDependency names, or none when the flag is absent or its value is not a
 *   JSON object with a list of names.
 */
function readExemptDevDependencies(args: readonly string[]): readonly string[] {
  const flagIndex = args.indexOf("--reporter-options")
  const raw = flagIndex === -1 ? undefined : args[flagIndex + 1]
  if (raw === undefined) return []
  let parsed: unknown
  try {
    parsed = parseOwnJson(raw)
  } catch {
    return []
  }
  const exempt = getIsObject(parsed) ? parsed.exemptUnusedDevDependencies : undefined
  return getIsStringList(exempt) ? exempt : []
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
  if (!("name" in entry)) {
    return { name: entry.map((member) => member.name).join(", "), location: "" }
  }
  const location =
    typeof entry.line === "number" ? `:${String(entry.line)}:${String(entry.col ?? 1)}` : ""
  return { name: entry.name, location }
}

/**
 * Dead/unused-code detection via knip.
 * @param options - configuration for this check; see {@link DeadCodeOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @example
 * ```ts
 * import { createDeadCodeCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   "dead-code": createDeadCodeCheck(),
 * }
 * ```
 * @beta
 */
export function createDeadCodeCheck(options: DeadCodeOptions = {}): CheckDefinitionConfig {
  options = ownOptions("createDeadCodeCheck", options)
  const { exemptUnusedDevDependencies = [] } = options

  return withFixOnFail(
    {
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

          // `output.success` only means `JSON.parse` didn't throw: every issue, category and entry
          // is checked as it is read, so a policy TypeError never escapes into the run.
          const value: unknown = ownFields(result.output.value)
          const issues = getIsObject(value) ? value.issues : undefined
          if (!Array.isArray(issues)) return { outcome: "fail", rationale: INVALID }
          const listed: readonly unknown[] = issues
          const exempt = new Set(readExemptDevDependencies(result.args))
          const details: string[] = []
          for (const issue of listed) {
            if (!getIsObject(issue) || typeof issue.file !== "string") {
              return { outcome: "fail", rationale: INVALID }
            }
            for (const [category, label] of CATEGORIES) {
              const entries = readCategory(issue[category])
              if (entries === undefined) return { outcome: "fail", rationale: INVALID }
              for (const entry of entries) {
                const { name, location } = formatEntry(entry)
                if (category === "devDependencies" && exempt.has(name)) continue
                details.push(`${issue.file}${location}: ${label}: ${name}`)
              }
            }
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
    },
    guideFix("presets"),
  )
}
