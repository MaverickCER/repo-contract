import type { CheckSchema, PolicyResult, Verdict } from "../types.js"
import { getShownOutcome, messageOf, sortedChecks } from "./format-common.js"
import { getPlacesIn, type SarifPlace } from "./read-places.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { ownEntry } from "../parsing/own-fields.js"

/**
 * Options for {@link renderSarif}.
 * @public
 */
export interface RenderSarifOptions {
  /**
   * The repository-relative file a result points at when its check names no place, written with `/`, such as your
   * config file. Code scanning shows the result there.
   */
  readonly location: string
  /**
   * Where each check's result points. By default it is each place the rationale names, as {@link getPlacesIn} reads
   * them, so code scanning shows a lint error on its line. A function gets each reported check's id and result and
   * returns its places. `false` points every result at `location`. Either way a place outside the repository, line
   * 0 or below, a column below 1 and a repeat are dropped, and a check left with no place points at `location`. A
   * check with several places becomes one result per place, because code scanning annotates only a result's first
   * location. Each message is the place's own `message`, or the rationale's first line, then `(place 2 of 5)` and
   * the fix.
   * @defaultValue the places the rationale names
   */
  readonly places?: false | ((check: string, result: PolicyResult) => readonly SarifPlace[])
  /**
   * The repository's root as an absolute path, so the default `places` puts an absolute path in a rationale, as
   * ESLint prints one, relative to it. Absent by default, and then only relative paths are placed.
   * @defaultValue `undefined`
   */
  readonly root?: string
  /**
   * The code scanning category of this log, written as the run's `automationDetails.id`. Give each upload of a
   * group from {@link groupSarifRuns} its group's category, and leave the upload action's own `category` input
   * unset, since a run that has an id keeps it. One line of text. Absent by default, and then the run has none.
   * @defaultValue `undefined`
   */
  readonly category?: string
  /**
   * The repo-contract version to record as the tool's version. Absent by default, and then left out of the log.
   * @defaultValue `undefined`
   */
  readonly toolVersion?: string
  /**
   * Whether passing checks appear too, as results of kind `pass`. Off by default, so the log lists only what needs
   * attention.
   * @defaultValue `false`
   */
  readonly includePassed?: boolean
  /**
   * Findings a governed exception waives. Each becomes a `warning` result with an accepted external suppression and
   * its justification, as SARIF 2.1.0 defines them, so a SARIF viewer can tell a waived finding from an open one.
   * GitHub code scanning does not list `suppressions` among the properties it reads, so it may show these as open
   * alerts: leave this out for a code-scanning upload. Map them from your exception registries, which name the
   * check each record belongs to. None by default.
   * @defaultValue `[]`
   */
  readonly waived?: readonly SarifWaivedFinding[]
  /**
   * CWE ids per check id, added to and replacing the defaults: `SecuritySecrets` is CWE-798 (hard-coded
   * credentials) and `SecurityDeps` is CWE-1395 (a vulnerable third-party component). Each id becomes a rule
   * relationship to the CWE taxonomy.
   * @defaultValue `{}`
   */
  readonly weaknesses?: Readonly<Record<string, readonly number[]>>
}

/**
 * One finding a governed exception waives, for {@link RenderSarifOptions.waived}.
 * @public
 */
export interface SarifWaivedFinding {
  /** The check whose finding is waived, such as `SecurityDeps`. */
  readonly check: string
  /** The exception record's id, such as an advisory id. */
  readonly id: string
  /** Why the finding is accepted: the record's justification. */
  readonly justification: string
  /**
   * The record's expiry, `YYYY-MM-DD`, kept in the result's properties. Absent by default.
   * @defaultValue `undefined`
   */
  readonly expires?: string
}

// CWE ids grounded in each check's purpose; a consumer adds or replaces them with `weaknesses`.
const DEFAULT_WEAKNESSES: Readonly<Record<string, readonly number[]>> = {
  SecuritySecrets: [798],
  SecurityDeps: [1395],
}

const LEVEL = { fail: "error", warn: "warning", pass: "none" } as const
const KIND = { fail: "fail", warn: "fail", pass: "pass", skip: "notApplicable" } as const

/**
 * The most results one SARIF run may hold: GitHub code scanning accepts at most 25,000 results in a run ("SARIF
 * support for code scanning", GitHub Docs). A file may not hold a second run of the same tool and category: code
 * scanning has refused such uploads since 2025-07-22 (GitHub Changelog, 2025-07-21). So a log that would hold more
 * is refused, never cut.
 * @public
 */
export const SARIF_RESULTS_PER_RUN = 25_000

/**
 * @param value - A place's line or column.
 * @returns Whether it is one a file can have.
 */
const getIsPosition = (value: unknown): value is number =>
  Number.isInteger(value) && Number(value) >= 1

/**
 * @param value - One place a check named, as its reader returned it.
 * @returns A copy of its own `uri`, `line` and `column` when they name a file inside the repository, written with
 * `/`, at a line and column that exist; otherwise `undefined`. Inherited fields are never read.
 */
function safePlaceOf(value: unknown): SarifPlace | undefined {
  if (!getIsObject(value)) return undefined
  const uri = Object.hasOwn(value, "uri") ? value.uri : undefined
  const line = Object.hasOwn(value, "line") ? value.line : undefined
  const column = Object.hasOwn(value, "column") ? value.column : undefined
  const message = Object.hasOwn(value, "message") ? value.message : undefined
  const said = typeof message === "string" && message.trim() !== "" ? { message } : {}
  if (
    typeof uri !== "string" ||
    uri === "" ||
    uri.startsWith("/") ||
    /[\\:]/.test(uri) ||
    uri.split("/").includes("..") ||
    !getIsPosition(line)
  ) {
    return undefined
  }
  if (column === undefined) return { uri, line, ...said }
  return getIsPosition(column) ? { uri, line, column, ...said } : undefined
}

/**
 * @param places - The places a check named.
 * @returns The safe ones, each with its message once, where it first appears.
 */
function keptPlaces(places: readonly unknown[]): SarifPlace[] {
  const seen = new Set<string>()
  const kept: SarifPlace[] = []
  for (const value of places) {
    const place = safePlaceOf(value)
    if (place === undefined) continue
    const key = JSON.stringify([place.uri, place.line, place.column, place.message])
    if (seen.has(key)) continue
    seen.add(key)
    kept.push(place)
  }
  return kept
}

/**
 * @param place - A kept place.
 * @returns Its SARIF location, relative to the source root.
 */
function locationOf(place: SarifPlace): object {
  return {
    physicalLocation: {
      artifactLocation: { uri: place.uri, uriBaseId: "%SRCROOT%" },
      // JSON.stringify leaves out a column that is undefined.
      region: { startLine: place.line, startColumn: place.column },
    },
  }
}

/**
 * @param result - One check's policy result.
 * @returns The fix command and docs link, each on a line of its own, after a blank line; or nothing.
 */
function fixTextOf(result: PolicyResult): string {
  const full = messageOf(result)
  return full.slice(result.rationale.length)
}

/**
 * @param caller - The public function asking, for its error message.
 * @param options - The places and root options.
 * @param id - The check's id.
 * @param result - The check's result.
 * @returns The check's safe places, each with its message once.
 * @throws {TypeError} When a `places` function returns something other than a list.
 */
function checkPlaces(
  caller: string,
  options: Pick<RenderSarifOptions, "places" | "root">,
  id: string,
  result: PolicyResult,
): SarifPlace[] {
  if (options.places === false) return []
  if (options.places === undefined) {
    return keptPlaces(getPlacesIn(result.rationale, { root: options.root }))
  }
  const places: unknown = options.places(id, result)
  if (!Array.isArray(places)) {
    throw new TypeError(
      `${caller}: places must return a list of places for check ${JSON.stringify(id)}, got ${JSON.stringify(places)}.`,
    )
  }
  return keptPlaces(places)
}

/**
 * @param category - The value given as `RenderSarifOptions.category`.
 * @throws {TypeError} When it is not one line of text.
 */
function assertCategory(category: string): void {
  if (typeof category !== "string" || category.trim() === "" || /[\r\n]/.test(category)) {
    throw new TypeError(
      `renderSarif: category must be one line of text, such as "repo-contract/lint", got ${JSON.stringify(category)}.`,
    )
  }
}

/**
 * @param location - The value given as `RenderSarifOptions.location`.
 * @throws {TypeError} When it is empty, absolute, holds a `..` segment, a backslash or a colon.
 */
function assertRelative(location: string): void {
  const segments = location.split("/")
  if (
    location === "" ||
    location.startsWith("/") ||
    /[\\:]/.test(location) ||
    segments.includes("..")
  ) {
    throw new TypeError(
      `renderSarif: location must be a relative path inside the repository, written with "/", got ${JSON.stringify(location)}.`,
    )
  }
}

/**
 * Turns a run's verdict into a SARIF 2.1.0 log (OASIS Static Analysis Results Interchange Format), the format
 * GitHub code scanning and other tools import. Each `fail` becomes an `error` result and each `warn` a `warning`,
 * one per check, sorted by check id. Each result points at the places its rationale names, such as a lint error's
 * file and line, or at `location` when it names none. The rationale is the message, followed by the fix command and docs link. A
 * docs link that starts with `https://` also becomes the rule's help link. The function writes no file.
 * @example
 * ```ts
 * import { writeFileSync } from "node:fs"
 * import { renderSarif, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * const run = await runRepoContract(config)
 * writeFileSync("reports/contract.sarif", renderSarif(run.verdict, { location: "repo-contract.config.mts" }))
 * ```
 * @param verdict - The run's verdict.
 * @param options - Where results point, and what else to include.
 * @returns The SARIF log as JSON text.
 * @throws {TypeError} When `location` is not a relative path inside the repository, a waived finding has an empty
 * check, id or justification, a CWE id is not a positive whole number, or a `places` function returns something
 * other than a list.
 * @public
 */
export function renderSarif<TChecks extends CheckSchema>(
  verdict: Verdict<TChecks>,
  options: RenderSarifOptions,
): string {
  assertRelative(options.location)
  if (options.category !== undefined) assertCategory(options.category)
  const waived = options.waived ?? []
  for (const finding of waived) {
    if (finding.check === "" || finding.id === "" || finding.justification === "") {
      throw new TypeError(
        `renderSarif: each waived finding needs a non-empty check, id and justification, got ${JSON.stringify(finding)}.`,
      )
    }
  }
  const weaknesses = { ...DEFAULT_WEAKNESSES, ...options.weaknesses }
  for (const [check, ids] of Object.entries(weaknesses)) {
    for (const id of ids) {
      if (!Number.isInteger(id) || id < 1) {
        throw new TypeError(
          `renderSarif: a CWE id is a positive whole number, such as 798, got ${String(id)} for check ${JSON.stringify(check)}.`,
        )
      }
    }
  }
  const reported = sortedChecks(verdict).filter(
    ([, result]) => options.includePassed === true || result.outcome !== "pass",
  )
  const ruleIds = [...new Set([...reported.map(([id]) => id), ...waived.map((w) => w.check)])]
  const cweOf = (id: string): readonly string[] => (ownEntry(weaknesses, id) ?? []).map(String)
  const docsOf = new Map(reported.map(([id, result]) => [id, result.fix?.docs]))
  const rules = ruleIds.map((id) => {
    const docs = docsOf.get(id)
    const cwe = cweOf(id)
    return {
      id,
      name: id,
      shortDescription: { text: `repo-contract check ${id}` },
      fullDescription: {
        text: `Results of the repo-contract check ${JSON.stringify(id)}. Each message holds the check's rationale, then its fix command and docs link when it has them.`,
      },
      ...(docs?.startsWith("https://") === true ? { helpUri: docs } : {}),
      ...(cwe.length === 0
        ? {}
        : {
            relationships: cwe.map((taxon) => ({
              target: { id: taxon, toolComponent: { name: "CWE" } },
              kinds: ["superset"],
            })),
          }),
    }
  })
  const at = [
    {
      physicalLocation: {
        artifactLocation: { uri: options.location },
        region: { startLine: 1 },
      },
    },
  ]
  const results = [
    ...reported.flatMap(([id, result]) => {
      const base = {
        ruleId: id,
        ruleIndex: ruleIds.indexOf(id),
        kind: KIND[getShownOutcome(result)],
        level: LEVEL[result.outcome],
      }
      const places = checkPlaces("renderSarif", options, id, result)
      const [only] = places
      if (only === undefined)
        return [{ ...base, message: { text: messageOf(result) }, locations: at }]
      if (places.length === 1) {
        return [{ ...base, message: { text: messageOf(result) }, locations: [locationOf(only)] }]
      }
      // Code scanning annotates only a result's first location, so each place is a result of its own.
      const firstLine = result.rationale.split("\n", 1).join()
      const fix = fixTextOf(result)
      const total = String(places.length)
      return places.map((place, index) => ({
        ...base,
        message: {
          text: `${place.message ?? firstLine} (place ${String(index + 1)} of ${total})${fix}`,
        },
        locations: [locationOf(place)],
      }))
    }),
    ...waived.map((finding) => ({
      ruleId: finding.check,
      ruleIndex: ruleIds.indexOf(finding.check),
      kind: "fail",
      level: "warning",
      message: { text: `Waived by exception ${finding.id}.` },
      locations: at,
      suppressions: [
        { kind: "external", status: "accepted", justification: finding.justification },
      ],
      // JSON.stringify leaves out an expiry that is undefined.
      properties: { exceptionId: finding.id, expires: finding.expires },
    })),
  ]
  if (results.length > SARIF_RESULTS_PER_RUN) {
    throw new RangeError(
      `renderSarif: the log would hold ${String(results.length)} results, and GitHub code scanning accepts at most ${String(SARIF_RESULTS_PER_RUN)} in a run. Nothing is dropped and a second run of the same tool is rejected, so render the checks in groups with groupSarifRuns(), each uploaded with its own category.`,
    )
  }
  const taxa = [...new Set(ruleIds.flatMap(cweOf))].sort().map((id) => ({ id }))
  const taxonomies =
    taxa.length === 0
      ? {}
      : {
          taxonomies: [
            { name: "CWE", organization: "MITRE", informationUri: "https://cwe.mitre.org/", taxa },
          ],
        }
  const driver = {
    name: "repo-contract",
    informationUri: "https://maverickcer.github.io/repo-contract/",
    // JSON.stringify leaves out a version that is undefined.
    version: options.toolVersion,
    rules,
  }
  return `${JSON.stringify(
    {
      $schema: "https://json.schemastore.org/sarif-2.1.0.json",
      version: "2.1.0",
      runs: [
        {
          tool: { driver },
          // The id ends in "/", so code scanning reads all of it as the category and no run id.
          ...(options.category === undefined
            ? {}
            : { automationDetails: { id: `${options.category}/` } }),
          ...taxonomies,
          results,
        },
      ],
    },
    undefined,
    2,
  )}\n`
}

/**
 * One group from {@link groupSarifRuns}: the part of a verdict to render as one SARIF log, and its category.
 * @public
 */
export interface SarifRunGroup {
  /** The group's code scanning category, `repo-contract/<check id>`. Pass it as `RenderSarifOptions.category`. */
  readonly category: string
  /** The verdict holding only this group's check, to pass to {@link renderSarif}. */
  readonly verdict: Verdict
  /** The waived findings of this group's check, to pass as `RenderSarifOptions.waived`. */
  readonly waived: readonly SarifWaivedFinding[]
}

/**
 * Splits a verdict into one SARIF log per check, for a run whose whole log would be over
 * {@link SARIF_RESULTS_PER_RUN}. Each group's category is `repo-contract/<check id>`, so it never depends on how many
 * results any check has: when one check's results grow, every other group keeps its category and its alerts. Upload
 * each group's log with its own category. Groups come in check id order, and only checks `renderSarif` would report
 * or that have a waived finding get one.
 * @example
 * ```ts
 * import { writeFileSync } from "node:fs"
 * import { groupSarifRuns, renderSarif, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * const run = await runRepoContract(config)
 * const options = { location: "repo-contract.config.mts" }
 * for (const group of groupSarifRuns(run.verdict, options)) {
 *   const log = renderSarif(group.verdict, { ...options, category: group.category, waived: group.waived })
 *   writeFileSync(`reports/${group.category.replaceAll("/", "-")}.sarif`, log)
 * }
 * ```
 * @param verdict - The run's verdict.
 * @param options - The options each group will be rendered with, without `category`.
 * @returns The groups.
 * @throws {RangeError} When one check alone holds more results than a run.
 * @throws {TypeError} When a `places` function returns something other than a list.
 * @public
 */
export function groupSarifRuns<TChecks extends CheckSchema>(
  verdict: Verdict<TChecks>,
  options: Omit<RenderSarifOptions, "category">,
): SarifRunGroup[] {
  const waived = options.waived ?? []
  const reported = sortedChecks(verdict).filter(
    ([, result]) => options.includePassed === true || result.outcome !== "pass",
  )
  const ids = [...new Set([...reported.map(([id]) => id), ...waived.map((w) => w.check)])].sort()
  const resultOf = new Map(reported)
  return ids.map((id) => {
    const result = resultOf.get(id)
    const own = waived.filter((finding) => finding.check === id)
    const placed =
      result === undefined
        ? 0
        : Math.max(1, checkPlaces("groupSarifRuns", options, id, result).length)
    const count = placed + own.length
    if (count > SARIF_RESULTS_PER_RUN) {
      throw new RangeError(
        `groupSarifRuns: check ${JSON.stringify(id)} alone would hold ${String(count)} results, and GitHub code scanning accepts at most ${String(SARIF_RESULTS_PER_RUN)} in a run. Its whole rationale is still in the verdict and the other reports.`,
      )
    }
    return {
      category: `repo-contract/${id}`,
      verdict: {
        version: 2,
        passed: verdict.passed,
        checks: result === undefined ? {} : { [id]: result },
      },
      waived: own,
    }
  })
}
