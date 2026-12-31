// CI installs Bun and Deno at exact versions, the ones the local gate runs test:runtimes on, so a new runtime release
// never changes what CI tests without a reviewed change. This reads every workflow file as text.
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = path.resolve(import.meta.dirname, "../../..")
const WORKFLOWS = path.join(ROOT, ".github", "workflows")
const RUNTIME_INPUT = /^\s*(bun-version|deno-version):\s*(.*?)\s*(?:#.*)?$/
const EXACT = /^v?\d+\.\d+\.\d+$/

/** One runtime version input in a workflow: where, which runtime, and the value as written. */
interface Pin {
  readonly where: string
  readonly input: string
  readonly value: string
}

/** @returns Every `bun-version` and `deno-version` input in every workflow file, in file and line order. */
function listPins(): Pin[] {
  const files = readdirSync(WORKFLOWS)
    .filter((name) => /\.ya?ml$/.test(name))
    .sort()
  const pins: Pin[] = []
  for (const name of files) {
    const lines = readFileSync(path.join(WORKFLOWS, name), "utf8").split("\n")
    lines.forEach((line, index) => {
      const match = RUNTIME_INPUT.exec(line)
      if (match?.[1] !== undefined && match[2] !== undefined) {
        pins.push({
          where: `.github/workflows/${name}:${String(index + 1)}`,
          input: match[1],
          value: match[2].replace(/^["']|["']$/g, ""),
        })
      }
    })
  }
  return pins
}

describe("runtime versions in CI", () => {
  it("installs Bun and Deno each at an exact version, in every workflow", () => {
    const pins = listPins()
    const floating = pins
      .filter((pin) => !EXACT.test(pin.value))
      .map((pin) => `${pin.where} ${pin.input}: ${pin.value}`)
    expect(floating, `pin an exact x.y.z version:\n${floating.join("\n")}`).toEqual([])
    expect(pins.map((pin) => pin.input).sort()).toEqual(["bun-version", "deno-version"])
  })
})
