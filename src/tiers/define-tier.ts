/**
 * `defineTier`: an organization's standard, built on one of the four tiers the same way each tier
 * is built on the one before it.
 */
import type { CheckDefinitionConfig } from "../types.js"
import { getTierChecks, getTierFactoryName } from "./catalog.js"
import { createTier } from "./tiers.js"
import type {
  AppCheckId,
  BasicCheckId,
  LibraryCheckId,
  StrictCheckId,
  TierCheckId,
  TierChecks,
  TierMetadata,
  TierName,
  TierOverrides,
} from "./types.js"
import { ownFields } from "../parsing/own-fields.js"

/** The check ids each tier builds, so a standard's overrides are typed by the tier it extends. */
export interface TierCheckIds {
  /** The check ids the `basic` tier builds. */
  readonly basic: BasicCheckId
  /** The check ids the `app` tier builds. */
  readonly app: AppCheckId
  /** The check ids the `library` tier builds. */
  readonly library: LibraryCheckId
  /** The check ids the `strict` tier builds. */
  readonly strict: StrictCheckId
}

/**
 * Which layer set a check's options: the tier's own defaults, the standard's overrides or added
 * checks, or the repository's overrides.
 */
export type TierLayer = "tier" | "standard" | "repository"

/** What a standard declares: the tier it extends, its own overrides, and the checks it adds. */
export interface StandardDefinition<Base extends TierName, Extra extends string> {
  /** The standard's name, shown by `explain`, such as `"acme"`. */
  readonly name: string
  /** The tier the standard builds on. */
  readonly extends: Base
  /**
   * The standard's overrides of the tier, in the tier's own shape. A repository's override of
   * the same check is merged over these, key by key.
   * @defaultValue `{}`
   */
  readonly overrides?: TierOverrides<TierCheckIds[Base]>
  /**
   * Checks the standard adds after the tier's, keyed by an id the tier does not use.
   * @defaultValue `{}`
   */
  readonly checks?: Readonly<Record<Extra, CheckDefinitionConfig>>
}

/** A repository's overrides of a standard: the tier's checks as usual, and `false` for an added one. */
export type StandardOverrides<Id extends TierCheckId, Extra extends string> = TierOverrides<Id> &
  Readonly<Partial<Record<Extra, false>>>

/** What a standard records about itself, on top of the tier's metadata. */
export interface StandardMetadata extends TierMetadata {
  /** The standard's name. `name` stays the tier it extends. */
  readonly standard: string
  /** For each check id, the layer that last set its options or turned it off. */
  readonly setBy: Readonly<Record<string, TierLayer>>
}

/** What a standard's function returns. Spread it into `defineRepoContract`, as a tier is. */
export interface StandardConfig<Id extends TierCheckId, Extra extends string> {
  /** The tier's checks plus the standard's added checks, keyed by id. */
  readonly checks: TierChecks<Id> & Readonly<Record<Extra, CheckDefinitionConfig>>
  /** The standard's metadata, which `explain` reads. */
  readonly tier: StandardMetadata
}

/**
 * @param value - any value.
 * @returns whether it is a plain options object, which a merge descends into.
 */
function getIsPlainObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * Merges a repository's options for one check over the standard's: nested objects key by key,
 * anything else replaced.
 * @param below - the standard's options.
 * @param above - the repository's options.
 * @returns the merged options.
 */
function mergeOptions(
  below: Readonly<Record<string, unknown>>,
  above: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = ownFields({ ...below })
  for (const [key, value] of Object.entries(above)) {
    const under = merged[key]
    merged[key] =
      getIsPlainObject(under) && getIsPlainObject(value) ? mergeOptions(under, value) : value
  }
  return merged
}

/**
 * @param id - an added check the repository turned off.
 * @param standard - the standard's name.
 * @returns a check that is skipped and says why its tool did not run.
 */
function turnedOff(id: string, standard: string): CheckDefinitionConfig {
  return {
    run: ["node", "-e", ""],
    policy: () => ({
      outcome: "pass",
      skipped: true,
      rationale: `${id} is off: the repository's overrides of the ${standard} standard set ${id}: false, so its tool did not run.`,
    }),
  }
}

/**
 * Defines an organization's standard on top of a tier. The result is a function like `createLibraryTier()`:
 * a repository spreads it into `defineRepoContract` and passes its own overrides, which are
 * merged over the standard's, key by key. `explainTier` then compares the config with the tier,
 * names the standard, and says which layer set each check.
 * @param definition - the standard's name, the tier it extends, its overrides and added checks.
 * @returns the standard's function, which takes the repository's overrides.
 * @throws {TypeError} when the name is empty, the tier is unknown, or an added check reuses one of
 * the tier's ids; the returned function throws as the tier does for a bad override, and for an
 * override of an added check that is not `false`.
 * @example
 * ```ts
 * import { spawn } from "node:child_process"
 * import { defineRepoContract } from "repo-contract"
 * import { defineTier } from "repo-contract/tiers"
 *
 * // Published by the organization, for example as @acme/contract.
 * export const acme = defineTier({
 *   name: "acme",
 *   extends: "library",
 *   overrides: { Coverage: { thresholds: { lines: 90 } } },
 * })
 *
 * // In one repository:
 * export default defineRepoContract({
 *   spawn,
 *   env: process.env,
 *   ...acme({ Duplication: { path: "src" } }),
 * })
 * ```
 * @beta
 */
export function defineTier<const Base extends TierName, const Extra extends string = never>(
  definition: StandardDefinition<Base, Extra>,
): (
  overrides?: StandardOverrides<TierCheckIds[Base], Extra>,
) => StandardConfig<TierCheckIds[Base], Extra> {
  definition = ownFields(definition)
  const { name, extends: base } = definition
  if (typeof name !== "string" || name.trim() === "") {
    throw new TypeError("defineTier() needs a non-empty name.")
  }
  // getTierChecks throws on an unknown tier, naming the four.
  const ids: readonly string[] = getTierChecks(base)
  const standardOverrides: Readonly<Record<string, unknown>> = ownFields(definition.overrides ?? {})
  const added: Readonly<Record<string, CheckDefinitionConfig>> = ownFields(definition.checks ?? {})
  const clash = Object.keys(added).find((id) => ids.includes(id))
  if (clash !== undefined) {
    throw new TypeError(
      `defineTier() "${name}" adds "${clash}", which ${getTierFactoryName(base)}() already builds.`,
    )
  }

  return (overrides?: StandardOverrides<TierCheckIds[Base], Extra>) => {
    const shape: unknown = ownFields(overrides ?? {})
    if (!getIsPlainObject(shape)) {
      throw new TypeError(`${name}() takes an object of overrides keyed by check id.`)
    }
    const tierPart: Record<string, unknown> = ownFields({ ...standardOverrides })
    const setBy: Record<string, TierLayer> = {}
    for (const id of ids) setBy[id] = Object.hasOwn(standardOverrides, id) ? "standard" : "tier"
    for (const [id, value] of Object.entries(shape)) {
      if (Object.hasOwn(added, id)) {
        if (value !== false && value !== undefined) {
          throw new TypeError(
            `${name}() adds ${id}, which takes no options. Pass ${id}: false to turn it off.`,
          )
        }
        continue
      }
      if (value === undefined) continue
      const below = tierPart[id]
      tierPart[id] =
        getIsPlainObject(below) && getIsPlainObject(value) ? mergeOptions(below, value) : value
      setBy[id] = "repository"
    }

    const built = createTier(base, tierPart)
    const checks: Record<string, CheckDefinitionConfig> = { ...built.checks }
    for (const [id, check] of Object.entries(added)) {
      const off = shape[id] === false
      checks[id] = off ? turnedOff(id, name) : check
      setBy[id] = off ? "repository" : "standard"
    }
    const offAdded = Object.keys(added).filter((id) => shape[id] === false)
    return {
      checks: checks as StandardConfig<TierCheckIds[Base], Extra>["checks"],
      tier: {
        ...built.tier,
        off: [...built.tier.off, ...(offAdded as TierCheckId[])],
        standard: name,
        setBy,
      },
    }
  }
}
