import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/**
 * GUIDE.md "Regression detection" and the `./presets` environment in docs/surface.json name the
 * presets that read their own report file in-process. This test derives that list from the preset
 * sources, so adding or removing a file read fails here until both documents follow. A preset
 * reads through `readCheckFile` or `statCheckFile`, or imports `node:fs` itself.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const presetsDir = path.join(root, "src/presets")

/** @returns The factory each preset module that reads a file in its policy exports, such as `createCrapCheck`. */
function presetsReadingFiles(): string[] {
  return readdirSync(presetsDir)
    .filter((file) => file.endsWith(".ts") && file !== "index.ts")
    .filter((file) => {
      const source = readFileSync(path.join(presetsDir, file), "utf8")
      return (
        /^import [^\n]* from "node:fs(\/promises)?"/m.test(source) ||
        /^import \{[^}]*\b(?:read|stat)CheckFile\b[^}]*\} from "\.\/shared\/check-files\.js"/m.test(
          source,
        )
      )
    })
    .map((file) => {
      const words = file.slice(0, -".ts".length).split("-")
      return `create${words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join("")}Check`
    })
    .sort()
}

/** @returns Every backticked call, such as `createCrapCheck()`, in `text`: the function names, sorted. */
function namesIn(text: string): string[] {
  return [...text.matchAll(/`([A-Za-z]+)\(\)`/g)].map((match) => match[1] ?? "").sort()
}

describe("presets that read their own report file", () => {
  const expected = presetsReadingFiles()

  it("finds the presets that read a file in their policy", () => {
    expect(expected).toEqual([
      "createBrokenLinksCheck",
      "createCrapCheck",
      "createDuplicationCheck",
      "createMarkdownlintCheck",
      "createMutationCheck",
      "createSecuritySecretsCheck",
      "createTestCheck",
    ])
  })

  it("are the presets GUIDE.md names", () => {
    const guide = readFileSync(path.join(root, "GUIDE.md"), "utf8")
    const paragraph = guide.split("\n").find((line) => line.includes("published presets ("))
    expect(paragraph).toBeDefined()
    // The list ends at the ")" before " also": each name in it is a call, so its own parentheses are inside.
    const list = /published presets \((.*?)\) also /.exec(paragraph ?? "")?.[1] ?? ""
    expect(namesIn(list)).toEqual(expected)
  })

  it("are the presets docs/surface.json names", () => {
    const surface = JSON.parse(readFileSync(path.join(root, "docs/surface.json"), "utf8")) as {
      entries: Record<string, { environment: string }>
    }
    const environment = surface.entries["./presets"]?.environment ?? ""
    expect(namesIn(environment)).toEqual(expected)
  })
})
