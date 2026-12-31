import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { afterAll, describe, expect, it } from "vitest"
import { assertScratchDir } from "../../helpers/scratch-dir.js"

// The benchmark kit refuses to load a suite whose documentation breaks its rules (a sentence over 25 words, a missing
// explanation). `npm run benchmark` then fails before it measures anything, and nothing else in the gate loads the
// suites. This loads every suite the benchmark runner lists through the kit's own `--check`, which measures nothing.
const root = fileURLToPath(new URL("../../..", import.meta.url))
const benchmarks = path.join(root, "benchmarks")
const require = createRequire(path.join(root, "package.json"))
const runSuite = path.join(
  path.dirname(require.resolve("@maverickcer/internal-package-contract/package.json")),
  "scripts",
  "benchmark",
  "run-suite.mjs",
)
const tsx = path.join(root, "node_modules", ".bin", "tsx")
const TIMEOUT_MS = 120_000

/** The suite folders benchmarks/run-benchmarks.mjs runs, read from its `SUITES` list. */
function listRunnerSuites(): string[] {
  const source = readFileSync(path.join(benchmarks, "run-benchmarks.mjs"), "utf8")
  const list = /const SUITES = \[([^\]]*)\]/.exec(source)?.[1] ?? ""
  return [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? "")
}

function checkSuite(suite: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [tsx, runSuite, suite, "--check"], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
  })
  return { status: result.status, output: `${result.stdout}${result.stderr}` }
}

const probe = assertScratchDir(mkdtempSync(path.join(tmpdir(), "rc-suites-load-")))
afterAll(() => {
  rmSync(probe, { recursive: true, force: true })
})

describe("the benchmark suites", () => {
  it("are exactly the folders with a suite.mjs, so none is left unrun", () => {
    const folders = readdirSync(benchmarks, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isDirectory() && existsSync(path.join(benchmarks, entry.name, "suite.mjs")),
      )
      .map((entry) => entry.name)
    expect(listRunnerSuites().sort()).toEqual(folders.sort())
    expect(folders.length).toBeGreaterThan(0)
  })

  it.each(listRunnerSuites())(
    "loads %s through the benchmark kit's --check",
    (name) => {
      const { status, output } = checkSuite(path.join(benchmarks, name, "suite.mjs"))
      expect(output).toMatch(
        /Suite for repo-contract is valid: \d+ documented function\(s\), \d+ sizes\./,
      )
      expect(status).toBe(0)
    },
    TIMEOUT_MS,
  )

  it(
    "fails --check for a suite with a sentence over 25 words, so the check can fail",
    () => {
      const planted = path.join(probe, "long.mjs")
      const define = pathToFileURL(path.join(path.dirname(runSuite), "kit", "define.mjs")).href
      const real = pathToFileURL(path.join(benchmarks, "performance-exceptions", "suite.mjs")).href
      const words = Array.from({ length: 26 }, (_, index) => `word${String(index + 1)}`).join(" ")
      writeFileSync(
        planted,
        [
          `import { defineSuite } from ${JSON.stringify(define)}`,
          `import real from ${JSON.stringify(real)}`,
          `export default defineSuite({ ...real, endToEnd: { ...real.endToEnd, purpose: ${JSON.stringify(`${words}.`)} } })`,
          "",
        ].join("\n"),
      )
      const { status, output } = checkSuite(planted)
      expect(output).toContain("has a sentence of 26 words")
      expect(status).toBe(1)
    },
    TIMEOUT_MS,
  )
})
