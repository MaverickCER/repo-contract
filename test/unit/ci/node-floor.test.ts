// The published-floor job is the only CI job that runs the packed package on the Node floor. `22.x` installs the
// newest 22 release, so a floor of 22.0.0 is proven only when the matrix names 22.0.0 itself.
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { parse as parseYaml } from "yaml"
import { parseFloor } from "../../../scripts/smoke-floor.mjs"
import { getIsObject } from "../../../src/parsing/get-is-object.js"

const ROOT = path.resolve(import.meta.dirname, "../../..")

/**
 * Follows a path of keys through parsed data.
 * @param value - the parsed data.
 * @param keys - the keys, outermost first.
 * @returns the value at the end, or undefined when any step is not an object holding the key.
 */
function at(value: unknown, keys: readonly string[]): unknown {
  let current = value
  for (const key of keys) {
    if (!getIsObject(current) || !Object.hasOwn(current, key)) return undefined
    current = current[key]
  }
  return current
}

describe("the Node floor in CI", () => {
  const manifest: unknown = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"))
  const engines = at(manifest, ["engines", "node"])
  const workflow: unknown = parseYaml(
    readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8"),
  )
  const matrix = at(workflow, ["jobs", "published-floor", "strategy", "matrix", "node-version"])

  it("names one exact floor in engines.node", () => {
    expect(parseFloor(typeof engines === "string" ? engines : undefined)).toMatch(/^\d+\.\d+\.\d+$/)
  })

  it("runs the published-floor job on that exact version", () => {
    const floor = parseFloor(typeof engines === "string" ? engines : undefined)
    expect(Array.isArray(matrix) ? matrix.map(String) : []).toContain(floor)
  })
})
