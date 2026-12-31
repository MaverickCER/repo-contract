import { statCheckFile } from "./shared/check-files.js"
import { exitsWith, reportOf, requiringExit } from "./shared/tool-run.js"
import type { CheckDefinitionConfig, PolicyResult } from "../types.js"
import {
  type BrokenLinksStart,
  type CheckedLink,
  crawlArguments,
  judgeLinks,
  linksToProbe,
} from "./rules/link-results.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { ownOptions, shownValue } from "./rules/option-checks.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { getIsOneOf } from "../parsing/get-is-one-of.js"
import { ownFields } from "../parsing/own-fields.js"

/** linkinator's `--format json` contract: not published as a TypeScript type by the tool. */
const LINK_STATES: readonly CheckedLink["state"][] = ["OK", "BROKEN", "SKIPPED"]

/**
 * @param value - one link from linkinator's report, untrusted.
 * @returns whether it has a text url, a state linkinator reports, and, when present, a numeric
 *   status and a text parent.
 */
function getIsCheckedLink(value: unknown): value is CheckedLink {
  return (
    getIsObject(value) &&
    typeof value.url === "string" &&
    getIsOneOf(LINK_STATES, value.state) &&
    (value.status === undefined || typeof value.status === "number") &&
    (value.parent === undefined || typeof value.parent === "string")
  )
}

// Declared beside the rule that reads it, so the rule never imports this file back.
export type { BrokenLinksStart }

/** Options accepted by {@link createBrokenLinksCheck}. */
export interface BrokenLinksOptions {
  /**
   * Where the crawl starts. A string is one HTML start point. Defaults to `"."`. A list runs one
   * crawl over every start point, served from the working directory. linkinator's Markdown mode
   * is all or nothing, so one `"markdown"` start turns it on for the whole crawl.
   * @defaultValue `"."`
   */
  readonly start?: string | readonly BrokenLinksStart[]
  /**
   * The most links that may stay unverified because they answered HTTP 429 (a rate limit) before
   * the check fails. Setting it also turns on linkinator's `--retry-errors --retry-errors-count 3`,
   * which retries a 429 or a 5xx answer up to three times with a backoff of 2, 4 and 8 seconds
   * plus jitter, so a limit or a server error that clears does not fail the check. linkinator
   * 8.1.0 retries a 429 there in its code (build/src/index.js:420-422), though its README names
   * only 5xx. `--retry` is not used: it waits as long as the host's `retry-after` asks, with no cap.
   * Left unset, a 429 link warns and is never counted as verified. The `strict` tier sets `0`.
   * @defaultValue `undefined` (rate-limited links warn, and nothing is retried)
   */
  readonly maxRateLimited?: number
}

/** How often linkinator retries a 429 or 5xx answer once `maxRateLimited` is set. */
const RETRIES = "3"

/**
 * @param report - a parsed linkinator report.
 * @returns whether it lists a broken link.
 */
function getHasBroken(report: Record<string, unknown>): boolean {
  const { links } = report
  return Array.isArray(links) && links.some((link) => getIsObject(link) && link.state === "BROKEN")
}

/**
 * Broken-link detection via linkinator, recursing through local files and following both local
 * and remote links. `--skip node_modules` avoids wasting the crawl on vendored files that were
 * never authored content. A link that answered HTTP 429 is never verified, since a rate limit
 * says nothing about whether the page exists: it warns, and fails once more links answered 429
 * than `maxRateLimited` allows. `counts` in the result holds `checked`, `verified`,
 * `rateLimited`, `broken`, `onDisk` and `skipped`. A local link linkinator could not serve passes when it exists
 * on disk, resolved from where linkinator ran: linkinator reports a bare directory link as
 * broken, though every git host renders it.
 * @param options - configuration for this check; see {@link BrokenLinksOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when `start` is an empty list, or `maxRateLimited` is not a whole number
 * from 0.
 * @example
 * ```ts
 * import { createBrokenLinksCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   "broken-links": createBrokenLinksCheck({ start: [{ path: "docs", mode: "markdown" }] }),
 * }
 * ```
 * @beta
 */
export function createBrokenLinksCheck(options: BrokenLinksOptions = {}): CheckDefinitionConfig {
  options = ownOptions("createBrokenLinksCheck", options)
  const { start = ".", maxRateLimited } = options
  if (
    maxRateLimited !== undefined &&
    (!Number.isSafeInteger(maxRateLimited) || maxRateLimited < 0)
  ) {
    throw new RangeError(
      `createBrokenLinksCheck: maxRateLimited must be a whole number from 0, got ${shownValue(maxRateLimited)}.`,
    )
  }
  const retries =
    maxRateLimited === undefined ? [] : ["--retry-errors", "--retry-errors-count", RETRIES]

  return withFixOnFail(
    {
      run: [
        "linkinator",
        ...crawlArguments(start),
        "--format",
        "json",
        "--skip",
        "node_modules",
        ...retries,
      ],
      output: { format: "json" },
      policy: requiringExit(
        "linkinator",
        ({ result }) => exitsWith(getHasBroken(reportOf(result))),
        async ({ result }): Promise<PolicyResult> => {
          const missing = checkDependencyInstalled(result, "linkinator")
          if (missing) return missing

          const terminated = checkTerminatedAbnormally(result, "linkinator")
          if (terminated) return terminated

          if (!result.output?.success) {
            return { outcome: "fail", rationale: "linkinator output could not be parsed as JSON." }
          }

          // Valid JSON of an unexpected shape must produce a clean fail, not a
          // TypeError that escapes the policy and crashes the whole run. A future
          // linkinator reporter change can cause it, as can `null`, a primitive, or a
          // leading non-JSON line that parses to something without `.links`.
          // `dead-code.ts` and `duplication.ts` guard their reports the same way.
          const value: unknown = ownFields(result.output.value)

          if (!getIsObject(value)) {
            return { outcome: "fail", rationale: "linkinator produced invalid JSON report data." }
          }

          const listed: unknown = value.links
          const links: CheckedLink[] = []
          if (!Array.isArray(listed)) {
            return { outcome: "fail", rationale: "linkinator produced invalid JSON report data." }
          }
          const entries: readonly unknown[] = listed
          for (const link of entries) {
            if (!getIsCheckedLink(link)) {
              return { outcome: "fail", rationale: "linkinator produced invalid JSON report data." }
            }
            links.push(link)
          }

          // Probed up front because the judgement is synchronous. Each path is relative and has no
          // `..` segment, so it resolves inside the directory linkinator ran in.
          const onDisk = new Set<string>()
          await Promise.all(
            linksToProbe(links).map(async (local) => {
              const found = await statCheckFile(result, local).then(
                () => true,
                () => false,
              )
              if (found) onDisk.add(local)
            }),
          )

          return judgeLinks({
            links,
            existsLocally: (local) => onDisk.has(local),
            maxRateLimited,
          })
        },
      ),
    },
    guideFix("presets"),
  )
}
