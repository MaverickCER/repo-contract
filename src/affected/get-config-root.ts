import { getIsObject } from "../parsing/get-is-object.js"

/**
 * Takes what `ts.parseConfigFileTextToJson` returned and gives the config's root object, or nothing when the text
 * is not a config. TypeScript reports a root that is not an object (`null`, `5`, `[]`) as an error with `{}` as the
 * config; the shape check here still refuses a list or a scalar, so the result never rests on that habit.
 * @param parsed - What TypeScript returned for one file.
 * @param parsed.config - The parsed root, whatever its shape.
 * @param parsed.error - The diagnostic TypeScript reported, or `undefined` when there was none.
 * @returns The root object, or `undefined` when TypeScript reported an error or the root is not a non-list object.
 */
export function getConfigRoot(parsed: {
  readonly config?: unknown
  readonly error?: unknown
}): Readonly<Record<PropertyKey, unknown>> | undefined {
  if (parsed.error !== undefined) return undefined
  const { config } = parsed
  return getIsObject(config) && !Array.isArray(config) ? config : undefined
}
