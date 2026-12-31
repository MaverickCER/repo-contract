import { getPlannedChecks, TIER_NAMES, getTierChecks, getTierSettings } from "./catalog.js"
import { compareSetting, LOOSENING_RULES } from "./loosening.js"
import type { PlannedCheck, TierName, TierSettings } from "./types.js"
import { getIsOneOf } from "../parsing/get-is-one-of.js"
import { getIsStringList } from "../parsing/get-is-string-list.js"
import { ownFields } from "../parsing/own-fields.js"

/** What a config is compared against: a tier's defaults, or a stricter standard such as IPC's. */
export interface ExplainBaseline {
  /** A name for the rendered output, such as `"strict"`. */
  readonly name: string
  /** The check ids the baseline turns on. */
  readonly checks: readonly string[]
  /** The numeric settings the baseline holds. */
  readonly settings: TierSettings
  /** The checks the baseline will turn on later. */
  readonly planned: readonly PlannedCheck[]
}

/** One setting looser than the baseline, or a baseline check turned off (`setting: "enabled"`). */
export interface Loosening {
  /** The id of the check. */
  readonly check: string
  /** The setting that is looser, or `"enabled"` when the check was turned off. */
  readonly setting: string
  /** The baseline's value. */
  readonly baseline: number | boolean | undefined
  /** The config's value. */
  readonly value: number | boolean | undefined
}

/** One check in the config, as `explain` reports it. */
export interface ExplainedCheck {
  /** The check's id in the config. */
  readonly id: string
  /** `"tier"` when the baseline turns the check on; `"added"` when only the config does. */
  readonly source: "tier" | "added"
  /** `false` when the tier's overrides turned the check off. */
  readonly enabled: boolean
  /** The numeric settings in force, as `explain` knows them from the tier metadata. */
  readonly settings: Readonly<Record<string, number>>
  /** The settings of this check that are looser than the baseline's. */
  readonly loosened: readonly Loosening[]
  /**
   * For a config built by a `defineTier` standard, the layer that set this check: `"tier"`,
   * `"standard"` or `"repository"`. Absent for a config built by a tier alone.
   */
  readonly setBy?: "tier" | "standard" | "repository"
}

/** What `explainTier` returns, and what `repo-contract explain --json` prints. */
export interface TierExplanation {
  /** The shape of this report; always `1`. */
  readonly schemaVersion: 1
  /** The tier the config was built from, or `undefined` when it carries no tier metadata. */
  readonly tier: TierName | undefined
  /**
   * The `defineTier` standard the config was built from, when it was.
   * @defaultValue `undefined`: the config was not built by `defineTier`
   */
  readonly standard?: string
  /** The baseline's name, or `undefined` when there was nothing to compare against. */
  readonly baseline: string | undefined
  /** Every check in the config, in config order. */
  readonly checks: readonly ExplainedCheck[]
  /** Baseline checks the config does not contain at all. */
  readonly missing: readonly string[]
  /** Every loosening, in check order. */
  readonly loosened: readonly Loosening[]
  /** Checks the tier will turn on in a later release. */
  readonly planned: readonly PlannedCheck[]
}

/** The part of a config `explainTier` reads. A config built by a tier carries `tier`. */
export interface ExplainableConfig {
  /** The config's checks, keyed by id. */
  readonly checks: Readonly<Record<string, unknown>>
  /**
   * The tier metadata a tier function attached, read as `unknown` so any config can be passed.
   * Absent by default, as in a hand-built config, whose checks `explainTier` compares only with the baseline it is given.
   * @defaultValue `undefined`
   */
  readonly tier?: unknown
}

/** Options for {@link renderExplain}. */
export interface RenderExplainOptions {
  /**
   * `"text"` for a terminal (the default), `"markdown"` for a report or step summary.
   * @defaultValue `"text"`
   */
  readonly format?: "text" | "markdown"
  /**
   * The heading over the loosened settings. Defaults to `"Loosened"`.
   * @defaultValue `"Loosened"`
   */
  readonly heading?: string
}

/** The parts of a tier's metadata `explain` reads. */
interface ReadMetadata {
  readonly name: TierName
  readonly checks: readonly string[]
  readonly off: readonly string[]
  readonly settings: Readonly<Record<string, unknown>>
  readonly standard?: string
  readonly setBy?: Readonly<Record<string, unknown>>
}

const LAYERS = ["tier", "standard", "repository"] as const

/**
 * @param value - an untrusted object.
 * @returns whether it is a non-null object.
 */
function getIsObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null
}

/**
 * Reads the `tier` key a tier function put on the config. Anything else counts as no metadata,
 * since a hand-written config can carry any value there.
 * @param tier - the config's `tier` value.
 * @returns the metadata, or `undefined` when it is missing or malformed.
 */
function readMetadata(tier: unknown): ReadMetadata | undefined {
  if (!getIsObject(tier)) return undefined
  const { name, checks, off, settings } = tier
  if (
    !getIsOneOf(TIER_NAMES, name) ||
    !getIsStringList(checks) ||
    !getIsStringList(off) ||
    !getIsObject(settings)
  ) {
    return undefined
  }
  const { standard, setBy } = tier
  return {
    name,
    checks,
    off,
    settings,
    ...(typeof standard === "string" && getIsObject(setBy) ? { standard, setBy } : {}),
  }
}

/**
 * @param metadata - the config's tier metadata.
 * @param id - a check id.
 * @returns the layer a standard recorded for the check, when it recorded a known one.
 */
function layerOf(
  metadata: ReadMetadata | undefined,
  id: string,
): ExplainedCheck["setBy"] | undefined {
  const value =
    metadata?.setBy && Object.hasOwn(metadata.setBy, id) ? metadata.setBy[id] : undefined
  return LAYERS.find((layer) => layer === value)
}

/**
 * @param metadata - the config's tier metadata.
 * @param id - a check id.
 * @returns the numeric settings the tier built that check with; none for a check it did not build.
 */
function numericSettings(
  metadata: ReadMetadata | undefined,
  id: string,
): Readonly<Record<string, number>> {
  if (!metadata?.checks.includes(id)) return {}
  const group = Object.hasOwn(metadata.settings, id) ? metadata.settings[id] : undefined
  if (!getIsObject(group)) return {}
  return Object.fromEntries(
    Object.entries(group).filter(
      (entry): entry is [string, number] => typeof entry[1] === "number",
    ),
  )
}

/**
 * @param check - a check id.
 * @returns the loosening for a baseline check that is off or missing.
 */
function turnedOff(check: string): Loosening {
  return { check, setting: "enabled", baseline: true, value: false }
}

/**
 * @param id - a check the config and the baseline both run.
 * @param settings - its settings in force.
 * @param baseline - what to compare against.
 * @returns every setting of the check looser than the baseline's.
 */
function looserSettings(
  id: string,
  settings: Readonly<Record<string, number>>,
  baseline: ExplainBaseline,
): Loosening[] {
  return LOOSENING_RULES.filter((rule) => rule.check === id).flatMap((rule) => {
    // A baseline a caller supplies from plain JavaScript may lack a check's group; only its own group counts, never
    // one a polluted Object.prototype offers.
    const baselineGroup: Readonly<Record<string, number | undefined>> | undefined = Object.hasOwn(
      baseline.settings,
      rule.check,
    )
      ? baseline.settings[rule.check]
      : undefined
    const expected = baselineGroup?.[rule.setting]
    const value = settings[rule.setting]
    return compareSetting(rule.direction, expected, value) === "looser"
      ? [{ check: id, setting: rule.setting, baseline: expected, value }]
      : []
  })
}

/**
 * Builds the baseline `explainTier` compares a config against: the named tier's checks and settings as shipped.
 * @param name - a tier.
 * @returns that tier's defaults as a baseline.
 * @example
 * ```ts
 * import { explainTier, createLibraryTier, getTierBaseline } from "repo-contract/tiers"
 *
 * // What a library-tier config lacks before it can move up to strict.
 * const explanation = explainTier(createLibraryTier(), getTierBaseline("strict"))
 * ```
 * @beta
 * @remarks
 * Never throws for a valid `TierName`.
 */
export function getTierBaseline(name: TierName): ExplainBaseline {
  return {
    name,
    checks: getTierChecks(name),
    settings: getTierSettings(name),
    planned: getPlannedChecks(name),
  }
}

/**
 * Lists what a config runs and every setting looser than the baseline. Without a baseline it
 * compares against the defaults of the tier the config carries. Settings come from the tier
 * metadata alone: a check replaced by hand keeps the metadata's settings, and a config without
 * metadata has its checks compared but not its settings.
 * @param config - a config, usually one spread from a tier.
 * @param baseline - what to compare against; defaults to the config's own tier.
 * @returns the explanation.
 * @example
 * ```ts
 * import { explainTier, createLibraryTier, renderExplain } from "repo-contract/tiers"
 *
 * // Prints the checks createLibraryTier() runs, with the lowered line floor listed as loosened.
 * console.log(renderExplain(explainTier(createLibraryTier({ Coverage: { thresholds: { lines: 60 } } }))))
 * ```
 * @beta
 * @remarks
 * Never throws. A config with no tier metadata is compared with the baseline you give it, or not at all.
 */
export function explainTier(
  config: ExplainableConfig,
  baseline?: ExplainBaseline,
): TierExplanation {
  const metadata = readMetadata(config.tier)
  const against = baseline ?? (metadata ? getTierBaseline(metadata.name) : undefined)
  const inBaseline = (id: string): boolean => against?.checks.includes(id) ?? false

  const checks = Object.keys(config.checks).map((id): ExplainedCheck => {
    const enabled = !metadata?.off.includes(id)
    const settings = numericSettings(metadata, id)
    let loosened: Loosening[] = []
    if (against && inBaseline(id)) {
      loosened = enabled ? (metadata ? looserSettings(id, settings, against) : []) : [turnedOff(id)]
    }
    const setBy = layerOf(metadata, id)
    return {
      id,
      source: inBaseline(id) ? "tier" : "added",
      enabled,
      settings,
      loosened,
      ...(setBy === undefined ? {} : { setBy }),
    }
  })
  const missing = (against?.checks ?? []).filter((id) => !Object.hasOwn(config.checks, id))

  return {
    schemaVersion: 1,
    tier: metadata?.name,
    ...(metadata?.standard === undefined ? {} : { standard: metadata.standard }),
    baseline: against?.name,
    checks,
    missing,
    loosened: [...checks.flatMap((check) => check.loosened), ...missing.map(turnedOff)],
    planned: against?.planned ?? [],
  }
}

/**
 * @param settings - one check's numeric settings.
 * @returns them as `name value` pairs, such as `lines 80, statements 80`.
 */
function describeSettings(settings: Readonly<Record<string, number>>): string {
  return Object.entries(settings)
    .map(([name, value]) => `${name} ${String(value)}`)
    .join(", ")
}

/**
 * @param check - one explained check.
 * @returns its status and settings, such as `off` or `added; lines 80`.
 */
function describeCheck(check: ExplainedCheck): string {
  return [
    check.enabled ? undefined : "off",
    check.source === "added" ? "added" : undefined,
    describeSettings(check.settings) || undefined,
    check.setBy === undefined || check.setBy === "tier" ? undefined : `set by ${check.setBy}`,
  ]
    .filter((part) => part !== undefined)
    .join("; ")
}

/**
 * @param loosening - one loosening.
 * @param missing - the baseline checks the config lacks.
 * @param code - wraps a setting name for the format.
 * @returns one line describing it, such as `Coverage branches: 70 (baseline 80)`.
 */
function describeLoosening(
  loosening: Loosening,
  missing: readonly string[],
  code: (text: string) => string,
): string {
  if (loosening.setting === "enabled") {
    const how = missing.includes(loosening.check) ? "not in checks" : "turned off"
    return `${loosening.check}: ${how} (baseline runs it)`
  }
  const value = loosening.value === undefined ? "not judged" : String(loosening.value)
  return `${loosening.check} ${code(loosening.setting)}: ${value} (baseline ${String(loosening.baseline)})`
}

/**
 * @param explanation - what {@link explainTier} returned.
 * @param code - wraps a name for the format.
 * @returns one sentence naming the tier and the baseline.
 */
function describeComparison(explanation: TierExplanation, code: (text: string) => string): string {
  const { tier, standard, baseline } = explanation
  if (baseline === undefined) return "No tier metadata and no baseline, so nothing is compared."
  if (tier === undefined) {
    return `No tier metadata: checks are compared with ${code(baseline)}, settings are not.`
  }
  if (standard !== undefined) {
    return `Standard ${code(standard)} on tier ${code(tier)}, compared with ${code(baseline)}.`
  }
  return `Tier ${code(tier)}, compared with ${code(baseline)}.`
}

/**
 * Renders an explanation for a person: each check with its settings, then the loosened settings
 * under their own heading, then the planned checks.
 * @param explanation - what {@link explainTier} returned.
 * @param options - the format and heading.
 * @returns the text, ending in a newline.
 * @example
 * ```ts
 * import { createAppTier, explainTier, renderExplain } from "repo-contract/tiers"
 *
 * const text = renderExplain(explainTier(createAppTier({ Coverage: false })), { format: "markdown" })
 * ```
 * @beta
 * @remarks
 * Never throws; it only formats the explanation it is given.
 */
export function renderExplain(
  explanation: TierExplanation,
  options: RenderExplainOptions = {},
): string {
  options = ownFields(options)
  const { heading = "Loosened" } = options
  // Every format but markdown renders as text, so text needs no default of its own.
  const markdown = options.format === "markdown"
  const code = markdown ? (text: string) => `\`${text}\`` : (text: string) => text
  const loosened = explanation.loosened.map((loosening) =>
    describeLoosening(loosening, explanation.missing, code),
  )
  if (loosened.length === 0) loosened.push("Nothing is loosened.")
  const planned = explanation.planned.map(
    ({ id, tier, reason }) => `${markdown ? `**${id}**` : id} (${tier}): ${reason}`,
  )

  const lines = [describeComparison(explanation, code), ""]
  if (markdown) {
    lines.push("| Check | Status and settings |", "| --- | --- |")
    lines.push(...explanation.checks.map((check) => `| ${check.id} | ${describeCheck(check)} |`))
    lines.push("", `### ${heading}`, "", ...loosened.map((line) => `- ${line}`))
    if (planned.length > 0) {
      lines.push("", "### Planned for a later release", "", ...planned.map((line) => `- ${line}`))
    }
  } else {
    const width = Math.max(0, ...explanation.checks.map(({ id }) => id.length))
    lines.push("Checks:")
    lines.push(
      ...explanation.checks.map((check) =>
        `  ${check.id.padEnd(width)}  ${describeCheck(check)}`.trimEnd(),
      ),
    )
    lines.push("", `${heading}:`, ...loosened.map((line) => `  ${line}`))
    if (planned.length > 0) {
      lines.push("", "Planned for a later release:", ...planned.map((line) => `  ${line}`))
    }
  }
  return `${lines.join("\n")}\n`
}
