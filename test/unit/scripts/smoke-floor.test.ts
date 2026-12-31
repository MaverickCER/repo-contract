import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it } from "vitest"
import {
  expand,
  listEntries,
  parseArgs,
  parseFloor,
  runSmoke,
  SmokeError,
} from "../../../scripts/smoke-floor.mjs"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url))
const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/**
 * The exit code a call fails with.
 * @param call - the call expected to throw a SmokeError.
 * @returns the error's code, or "no SmokeError" when it returns or throws something else.
 */
function exitCodeOf(call: () => unknown): number | string {
  try {
    call()
  } catch (error) {
    return error instanceof SmokeError ? error.code : "no SmokeError"
  }
  return "no SmokeError"
}

/**
 * A checkout folder holding only a package.json.
 * @param manifest - the package.json's fields.
 * @returns the folder.
 */
function checkoutWith(manifest: Record<string, unknown>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "smoke-floor-checkout-"))
  made.push(dir)
  writeFileSync(path.join(dir, "package.json"), JSON.stringify(manifest))
  return dir
}

describe("parseFloor", () => {
  it("reads the exact version from a >=x.y.z range", () => {
    expect(parseFloor(">=22.0.0")).toBe("22.0.0")
    expect(parseFloor(" >= 22.3.1 ")).toBe("22.3.1")
  })

  it.each([["^22.0.0"], [">=22"], [">=22.0.0 <25"], ["22.x"], [undefined]])(
    "gives nothing for %s, which names no single floor",
    (range) => {
      expect(parseFloor(range)).toBeUndefined()
    },
  )
})

describe("parseArgs", () => {
  it("takes a consumer folder, the default CI call", () => {
    expect(parseArgs(["consumer"])).toEqual({ consumer: "consumer", noCore: false })
  })

  it("takes --from-tgz and --core for a local trial", () => {
    expect(parseArgs(["--from-tgz", "artifacts", "--core", "core.mjs"])).toEqual({
      fromTgz: "artifacts",
      core: "core.mjs",
      noCore: false,
    })
  })

  it.each([
    ["no folder", []],
    ["a folder with --from-tgz", ["consumer", "--from-tgz", "artifacts"]],
    ["--core with no path", ["consumer", "--core"]],
    ["--core and --no-core together", ["consumer", "--core", "c.mjs", "--no-core"]],
    ["an unknown option", ["consumer", "--bogus"]],
  ])("refuses %s with exit code 2", (_label, args) => {
    expect(exitCodeOf(() => parseArgs(args))).toBe(2)
  })
})

describe("listEntries", () => {
  it("loads a dual entry both ways, JSON both ways, and expands a pattern against the files", () => {
    const entries = listEntries(
      {
        name: "pkg",
        exports: {
          ".": {
            import: { types: "./dist/index.d.ts", default: "./dist/index.js" },
            require: { types: "./dist/index.d.cts", default: "./dist/index.cjs" },
          },
          "./esm-only": { import: "./dist/esm-only.js" },
          "./data.json": "./data.json",
          "./schema/*": "./schemas/*.schema.json",
          "./hidden": null,
          "./types-only": { types: "./dist/t.d.ts" },
        },
      },
      ["dist/index.js", "schemas/a.schema.json", "schemas/b.schema.json", "schemas/readme.md"],
    )
    expect(entries).toEqual([
      { specifier: "pkg", esm: true, cjs: true, json: false },
      { specifier: "pkg/esm-only", esm: true, cjs: false, json: false },
      { specifier: "pkg/data.json", esm: true, cjs: true, json: true },
      { specifier: "pkg/schema/a", esm: true, cjs: true, json: true },
      { specifier: "pkg/schema/b", esm: true, cjs: true, json: true },
    ])
  })

  it("treats a string or conditions-only exports as the root entry, and falls back to main", () => {
    expect(listEntries({ name: "a", exports: "./i.js" }, [])).toEqual([
      { specifier: "a", esm: true, cjs: true, json: false },
    ])
    expect(listEntries({ name: "b", exports: { require: "./i.cjs" } }, [])).toEqual([
      { specifier: "b", esm: false, cjs: true, json: false },
    ])
    expect(listEntries({ name: "c", main: "./m.js" }, [])).toEqual([
      { specifier: "c", esm: true, cjs: true, json: false },
    ])
  })

  it("expands a pattern only over files that fill its star", () => {
    expect(
      expand("./x/*", "./lib/*.js", ["lib/.js", "lib/b.js", "lib/a.js", "other/c.js"]),
    ).toEqual(["./x/a", "./x/b"])
  })
})

describe("runSmoke", () => {
  it("fails with exit code 1 on any Node but the exact floor", () => {
    const checkout = checkoutWith({ name: "pkg", engines: { node: ">=22.0.0" } })
    const consumer = mkdtempSync(path.join(tmpdir(), "smoke-floor-consumer-"))
    made.push(consumer)
    expect(exitCodeOf(() => runSmoke({ args: [consumer], checkout, node: "22.0.1" }))).toBe(1)
  })

  it("fails with exit code 2 when engines.node names no single floor", () => {
    const checkout = checkoutWith({ name: "pkg", engines: { node: "^22" } })
    expect(exitCodeOf(() => runSmoke({ args: ["c"], checkout, node: "22.0.0" }))).toBe(2)
  })

  it("fails with exit code 2 when the consumer folder or the installed package is missing", () => {
    const checkout = checkoutWith({ name: "@scope/pkg", engines: { node: ">=22.0.0" } })
    const consumer = mkdtempSync(path.join(tmpdir(), "smoke-floor-consumer-"))
    made.push(consumer)
    expect(
      exitCodeOf(() =>
        runSmoke({ args: [path.join(consumer, "missing")], checkout, node: "22.0.0" }),
      ),
    ).toBe(2)
    expect(exitCodeOf(() => runSmoke({ args: [consumer], checkout, node: "22.0.0" }))).toBe(2)
    mkdirSync(path.join(consumer, "node_modules", "@scope", "pkg"), { recursive: true })
    expect(exitCodeOf(() => runSmoke({ args: [consumer], checkout, node: "22.0.0" }))).toBe(2)
  })
})

// The interface the node-floor job calls: the script loads the package only through <consumer>/node_modules and writes
// nothing to the consumer folder, so the job's later steps see the folder as npm left it.
describe("a consumer folder with the package installed", () => {
  /**
   * @param dir - a folder.
   * @returns every entry below it, links included, with each file's text: what the folder holds.
   */
  function snapshot(dir: string): string[] {
    return readdirSync(dir, { recursive: true, withFileTypes: true })
      .map((entry) => {
        const full = path.join(entry.parentPath, entry.name)
        const shown = path.relative(dir, full)
        return entry.isFile() ? `${shown} ${readFileSync(full, "utf8")}` : `${shown}/`
      })
      .sort()
  }

  /**
   * @param core - the core module's source, written into the checkout.
   * @returns a checkout on the floor and a consumer folder holding the installed package.
   */
  function setUp(core: string): { checkout: string; consumer: string } {
    const checkout = checkoutWith({ name: "@scope/pkg", engines: { node: ">=22.0.0" } })
    writeFileSync(path.join(checkout, "core.mjs"), core)
    const consumer = mkdtempSync(path.join(tmpdir(), "smoke-floor-consumer-"))
    made.push(consumer)
    const installed = path.join(consumer, "node_modules", "@scope", "pkg")
    mkdirSync(installed, { recursive: true })
    writeFileSync(
      path.join(installed, "package.json"),
      JSON.stringify({
        name: "@scope/pkg",
        exports: { ".": { import: "./index.mjs", require: "./index.cjs" } },
      }),
    )
    writeFileSync(path.join(installed, "index.mjs"), 'export const hello = () => "hi"\n')
    writeFileSync(path.join(installed, "index.cjs"), 'exports.hello = () => "hi"\n')
    writeFileSync(path.join(consumer, "package.json"), '{"name":"consumer","private":true}')
    return { checkout, consumer }
  }

  it("loads every entry and runs the core through the installed copy, writing nothing to the folder", () => {
    const { checkout, consumer } = setUp(
      'import { hello } from "@scope/pkg"\n' +
        "export default async function core() {\n" +
        '  const where = import.meta.resolve("@scope/pkg")\n' +
        '  if (!where.includes("smoke-floor-consumer-")) throw new Error(`resolved ${where}`)\n' +
        '  if (hello() !== "hi") throw new Error("wrong hello")\n' +
        // Checked while the run is on: files written and removed again would not show in the snapshot after it.
        '  if (import.meta.url.includes("smoke-floor-consumer-")) throw new Error(`core copied into the consumer folder`)\n' +
        '  if (process.cwd().includes("smoke-floor-consumer-")) throw new Error(`runs in the consumer folder`)\n' +
        "}\n",
    )
    const before = snapshot(consumer)
    // The outcome is kept and asserted on, so a run that fails says so through the assertion.
    let said: string
    try {
      said = runSmoke({ args: [consumer, "--core", "core.mjs"], checkout, node: "22.0.0" })
    } catch (error) {
      said = String(error)
    }
    // import, require and the core call each print an OK line.
    expect(said).toBe("@scope/pkg: 1 entries, 3 loads OK on Node 22.0.0")
    expect(snapshot(consumer)).toEqual(before)
  })

  it("fails with exit code 1 when the core throws, having run it outside the folder and written nothing there", () => {
    // The core notes where it ran, in a folder of the test's own, before it throws.
    const notes = mkdtempSync(path.join(tmpdir(), "smoke-floor-notes-"))
    made.push(notes)
    const note = path.join(notes, "where.json")
    const { checkout, consumer } = setUp(
      'import { writeFileSync } from "node:fs"\n' +
        "export default async function core() {\n" +
        `  writeFileSync(${JSON.stringify(note)}, JSON.stringify({ cwd: process.cwd(), url: import.meta.url }))\n` +
        '  throw new Error("core broke")\n' +
        "}\n",
    )
    const before = snapshot(consumer)
    const code = exitCodeOf(() =>
      runSmoke({ args: [consumer, "--core", "core.mjs"], checkout, node: "22.0.0" }),
    )
    // A core that never ran writes no note: that is a failed assertion here, not a crash reading it.
    const ran = existsSync(note)
    const where = ran ? readFileSync(note, "utf8") : "the core never ran"
    expect({ code, ran, ranInConsumer: where.includes(path.basename(consumer)) }, where).toEqual({
      code: 1,
      ran: true,
      ranInConsumer: false,
    })
    expect(snapshot(consumer)).toEqual(before)
  })
})

// --from-tgz installs a tarball the script picks itself. CI's floor job must test the consumer
// folder it set up, so no CI file may pass the flag.
describe("CI files", () => {
  function filesUnder(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name)
      return entry.isDirectory() ? filesUnder(full) : [full]
    })
  }

  it("never pass smoke-floor's --from-tgz", () => {
    const files = expectNonEmpty(filesUnder(path.join(REPO_ROOT, ".github")), "the CI files")
    const passing = files.filter((file) => readFileSync(file, "utf8").includes("--from-tgz"))
    expect(passing.map((file) => path.relative(REPO_ROOT, file))).toEqual([])
  })
})
