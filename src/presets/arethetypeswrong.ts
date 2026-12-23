import type { CheckDefinitionConfig, PolicyResult } from "../types.js"
import { exitsWith, reportOf, requiringExit } from "./shared/tool-run.js"
import {
  type AttwResolutionKind,
  checkResolutionKinds,
  dropResolutionProblems,
} from "./rules/attw-resolutions.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { checkOptionsObject } from "./rules/option-checks.js"

/**
 * attw's `--format json` contract: not published as a TypeScript type
 * by the tool. `problems` is a flat record keyed by problem kind (e.g.
 * "FalseCJS", "NoResolution"), each entry carrying whichever context fields
 * that kind of problem produces.
 */
export interface AttwReport {
  readonly problems?: Record<string, readonly AttwProblem[]>
}

export interface AttwProblem {
  readonly kind: string
  readonly entrypoint?: string
  readonly resolutionKind?: string
  readonly typesFileName?: string
  readonly implementationFileName?: string
}

/**
 * Renders one attw problem as a single human-readable line, appending whichever context fields (entrypoint, resolution kind, types/impl file names) that problem kind happens to carry.
 * @param problem - the attw problem to render.
 * @returns the rendered `kind: context...` line, or just the kind if it carries no context fields.
 */
function formatProblem(problem: AttwProblem): string {
  const context = [
    problem.entrypoint ? `entrypoint=${problem.entrypoint}` : undefined,
    problem.resolutionKind ? `resolution=${problem.resolutionKind}` : undefined,
    problem.typesFileName ? `types=${problem.typesFileName}` : undefined,
    problem.implementationFileName ? `impl=${problem.implementationFileName}` : undefined,
  ].filter((value): value is string => value !== undefined)

  return context.length > 0 ? `${problem.kind}: ${context.join(" ")}` : problem.kind
}

/**
 * Interprets an already-parsed attw JSON report. It is exported (unlike this
 * package's other internal evaluators) because of a reproducible upstream
 * bug. A package with enough entrypoints makes attw's `--format json` output
 * exceed ~64KB. Then attw truncates its stdout when it is a pipe rather than
 * a TTY or regular file. Plain shell piping reproduces this without
 * repo-contract. Redirecting attw's output to a file sidesteps the bug, and
 * a consumer doing so needs this interpretation logic. This repository's
 * `repo-contract.config.ts` does that, since the package has more than one
 * entrypoint (see that file's `arethetypeswrong` override).
 * Accepts `unknown` and validates the shape itself. Its inputs are always
 * untrusted parsed JSON (a tool's stdout, a report file). Valid JSON of an
 * unexpected shape must produce a clean fail verdict here rather than a
 * `TypeError` in the caller.
 * @param report - the parsed attw JSON report to evaluate.
 * @returns the pass/fail outcome and its rationale.
 */
export function evaluateAttwReport(report: unknown): PolicyResult {
  if (typeof report !== "object" || report === null) {
    return {
      outcome: "fail",
      rationale: "@arethetypeswrong/cli produced invalid JSON report data.",
    }
  }

  const rawProblems = (report as { problems?: unknown }).problems
  const problemGroups =
    typeof rawProblems === "object" && rawProblems !== null ? Object.values(rawProblems) : []
  const problems = problemGroups
    .flat()
    .filter((problem): problem is AttwProblem => typeof problem === "object" && problem !== null)

  // A report attw finished has its problem list, or at least its analysis when there is none.
  if (rawProblems === undefined && !("analysis" in report)) {
    return {
      outcome: "fail",
      rationale: "@arethetypeswrong/cli produced invalid JSON report data.",
    }
  }

  if (problems.length === 0) {
    return {
      outcome: "pass",
      rationale: "@arethetypeswrong/cli found 0 packaged type-resolution problem(s).",
    }
  }

  return {
    outcome: "fail",
    rationale: [
      `@arethetypeswrong/cli found ${String(problems.length)} packaged type-resolution problem(s):`,
      ...problems.map((problem) => `- ${formatProblem(problem)}`),
    ].join("\n"),
  }
}

// `--pack` runs `npm pack` against the current directory, so this preset
// evaluates what `files`/`exports` in package.json would ship, not the
// working tree. It is relevant only to repositories that publish an npm
// package. Unlike repo-contract's internal `arethetypeswrong` check, this
// preset excludes no entrypoint. `--exclude-entrypoints` depends on which of
// a consumer's `exports` subpaths are non-code (e.g. a bare JSON schema
// export). So it is left as a `run` override for the consumer to add.
// Declared beside the filter that reads it, so the rule never imports this file back.
export type { AttwResolutionKind }

/** Options accepted by {@link arethetypeswrong}. */
export interface ArethetypeswrongOptions {
  /**
   * Resolutions whose problems are dropped before judging. `["node10"]` suits a package that supports only `exports`-aware resolution. Defaults to none.
   * @defaultValue `[]`
   */
  readonly ignoreResolutions?: readonly AttwResolutionKind[]
}

/**
 * @param report - a parsed attw report.
 * @returns whether it lists any problem.
 */
function hasProblems(report: Record<string, unknown>): boolean {
  const problems = report.problems
  return (
    typeof problems === "object" &&
    problems !== null &&
    Object.values(problems).some((group) => Array.isArray(group) && group.length > 0)
  )
}

/**
 * Published-package type-resolution correctness via `@arethetypeswrong/cli`.
 * @param options - configuration for this check; see {@link ArethetypeswrongOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when `ignoreResolutions` names a resolution attw does not use.
 * @example
 * ```ts
 * import { arethetypeswrong } from "repo-contract/presets"
 *
 * export const checks = {
 *   "types-resolution": arethetypeswrong({ ignoreResolutions: ["node10"] }),
 * }
 * ```
 * @beta
 */
export function arethetypeswrong(options: ArethetypeswrongOptions = {}): CheckDefinitionConfig {
  checkOptionsObject("arethetypeswrong", options)
  const ignoreResolutions = checkResolutionKinds(options.ignoreResolutions ?? [])
  return {
    run: ["attw", "--pack", ".", "--format", "json"],
    output: { format: "json" },
    policy: requiringExit(
      "attw",
      ({ result }) => exitsWith(hasProblems(reportOf(result))),
      ({ result }) => {
        const missing = checkDependencyInstalled(result, "@arethetypeswrong/cli")
        if (missing) return missing

        const terminated = checkTerminatedAbnormally(result, "@arethetypeswrong/cli")
        if (terminated) return terminated

        if (!result.output?.success) {
          return {
            outcome: "fail",
            rationale: "@arethetypeswrong/cli output could not be parsed as JSON.",
          }
        }

        return evaluateAttwReport(dropResolutionProblems(result.output.value, ignoreResolutions))
      },
    ),
  }
}
