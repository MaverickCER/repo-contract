import type { AffectedOptions, LinkRule } from "./types.js"
import { getIsStringList } from "../parsing/get-is-string-list.js"
import { ownEntry } from "../parsing/own-fields.js"

const LIST_KEYS = ["ignore", "triggers", "tests", "notMutated"] as const
const KEYS = [...LIST_KEYS, "links"]

const getIsRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * Validates the `affected` block of a repository's configuration (`package.json`'s
 * `"contract"."affected"`, or the legacy `"repo-contract"."affected"`). `readContractConfig` picks
 * the block; this checks it. Strict on purpose: a misspelt key would otherwise silently leave a
 * coupling undeclared, which is the one thing this block exists to prevent.
 * @param value - The parsed block, or `undefined` if the repository has none.
 * @returns The options, or a one-line description of what is wrong.
 * @example
 * ```ts
 * import { parseAffectedConfig } from "repo-contract/affected"
 *
 * const parsed = parseAffectedConfig({ links: [{ when: "fixtures/**", run: ["test/fixtures.test.ts"] }] })
 * if ("error" in parsed) throw new Error(parsed.error)
 * ```
 */
export function parseAffectedConfig(
  value: unknown,
): { readonly options: AffectedOptions } | { readonly error: string } {
  if (value === undefined) {
    return { options: {} }
  }
  if (!getIsRecord(value)) {
    return { error: "must be an object" }
  }
  const unknown = Object.keys(value).find((key) => !KEYS.includes(key))
  if (unknown !== undefined) {
    return { error: `unknown key '${unknown}' (expected one of: ${KEYS.join(", ")})` }
  }
  const options: { -readonly [Key in keyof AffectedOptions]: AffectedOptions[Key] } = {}
  for (const key of LIST_KEYS) {
    const list = ownEntry(value, key)
    if (list === undefined) {
      continue
    }
    if (!getIsStringList(list)) {
      return { error: `'${key}' must be a list of glob strings` }
    }
    if (list.some((glob) => glob.trim() === "")) {
      return { error: `'${key}' must not contain an empty glob` }
    }
    options[key] = [...list]
  }
  if (value.links !== undefined) {
    const links = parseLinks(value.links)
    if ("error" in links) {
      return links
    }
    options.links = links.links
  }
  return { options }
}

/**
 * Validates the `links` list.
 * @param value - The parsed `links` value.
 * @returns The links, or what is wrong with them.
 */
function parseLinks(value: unknown): { readonly links: LinkRule[] } | { readonly error: string } {
  if (!Array.isArray(value)) {
    return { error: "'links' must be a list" }
  }
  const links: LinkRule[] = []
  for (const [index, link] of value.entries()) {
    if (!getIsRecord(link)) {
      return { error: `link ${String(index)} must be an object` }
    }
    const extra = Object.keys(link).find((key) => key !== "when" && key !== "run")
    if (extra !== undefined) {
      return { error: `link ${String(index)} has unknown key '${extra}'` }
    }
    const { when, run } = link
    if (typeof when !== "string" || when.trim() === "") {
      return { error: `link ${String(index)} needs a 'when' glob` }
    }
    if (!getIsStringList(run) || run.length === 0 || run.some((glob) => glob.trim() === "")) {
      return { error: `link ${String(index)} needs a 'run' list of globs` }
    }
    links.push({ when, run: [...run] })
  }
  return { links }
}
