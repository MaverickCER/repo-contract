import { spawnSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, describe, expect, it } from "vitest"

import { printRun } from "../../../bin/run-cli.mjs"
import { CONTRACT_RUNNER_TEMPLATE } from "../../../bin/templates.mjs"

// `repo-contract run --tier` prints a run with printRun; a project prints it with the runner init
// writes, which is the project's own copy. The two must print the same thing, so each case runs the
// real runner under node, against a stand-in "repo-contract" module that returns a fixed run, and
// compares its output with printRun's on the same run.

const RUN = {
  verdict: {
    passed: false,
    unfinished: ["Slow"],
    checks: {
      Lint: { outcome: "pass", rationale: "eslint found 0 problems." },
      Format: {
        outcome: "fail",
        rationale: "prettier found 1 file:\n::warning file=a.ts::looks like a command",
        fix: { command: "npx prettier --write .", docs: "https://prettier.io/docs/cli" },
      },
      Docs: { outcome: "warn", rationale: "1 link not verified.", fix: { docs: "https://x.test" } },
    },
  },
}

const STAND_IN = `const RUN = ${JSON.stringify(RUN)}
export async function runRepoContract() { return RUN }
export function renderReport(run, format, where) {
  if (format === "toolarge") throw new RangeError("too many results")
  return "<" + format + " " + where.location + " " + where.root + " " + Object.keys(run.verdict.checks).length + ">\\n"
}
export function serializeRun() { return { evidence: '{ "e": 1 }\\n', verdict: '{ "v": 2 }\\n' } }
`

// The runner reports from process.cwd(), which resolves links such as macOS's /var.
const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), "rc-run-parity-")))
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true })
})

/**
 * @param name - The case's directory name.
 * @param env - The config's environment.
 * @returns A project holding the runner, a config with that environment, and the stand-in module.
 */
function project(name: string, env: Record<string, string>): string {
  const dir = path.join(scratch, name)
  mkdirSync(path.join(dir, "scripts"), { recursive: true })
  mkdirSync(path.join(dir, "node_modules", "repo-contract"), { recursive: true })
  writeFileSync(path.join(dir, "scripts", "contract.mjs"), CONTRACT_RUNNER_TEMPLATE)
  writeFileSync(
    path.join(dir, "repo-contract.config.mjs"),
    `export default { env: ${JSON.stringify(env)} }\n`,
  )
  writeFileSync(
    path.join(dir, "node_modules", "repo-contract", "package.json"),
    JSON.stringify({ name: "repo-contract", type: "module", exports: "./index.mjs" }),
  )
  writeFileSync(path.join(dir, "node_modules", "repo-contract", "index.mjs"), STAND_IN)
  return dir
}

/**
 * @param dir - The project.
 * @param argv - The runner's arguments.
 * @returns What the real runner printed and its exit status.
 */
function runner(dir: string, argv: string[]): { stdout: string; stderr: string; status: number } {
  const done = spawnSync(process.execPath, ["scripts/contract.mjs", ...argv], {
    cwd: dir,
    encoding: "utf8",
  })
  return { stdout: done.stdout, stderr: done.stderr, status: done.status ?? -1 }
}

/**
 * @param dir - The project.
 * @param argv - The report options.
 * @param env - The environment.
 * @returns What printRun printed, with the files it wrote in the project.
 */
function printed(dir: string, argv: string[], env: Record<string, string>): string {
  return printedWith(dir, argv, env).stdout
}

/**
 * @param dir - The project.
 * @param argv - The report options.
 * @param env - The environment.
 * @returns What printRun printed and warned, and whether a report failed.
 */
function printedWith(
  dir: string,
  argv: string[],
  env: Record<string, string>,
): { stdout: string; stderr: string; failed: boolean } {
  const out: string[] = []
  const err: string[] = []
  const failed = printRun(RUN, {
    argv,
    env,
    // The runner reports paths from the directory it runs in.
    root: dir,
    renderReport: (run: typeof RUN, format: string, where: { location: string; root: string }) => {
      if (format === "toolarge") throw new RangeError("too many results")
      return `<${format} ${where.location} ${where.root} ${String(Object.keys(run.verdict.checks).length)}>\n`
    },
    serializeRun: () => ({ evidence: '{ "e": 1 }\n', verdict: '{ "v": 2 }\n' }),
    log: (line: string) => out.push(`${line}\n`),
    warn: (line: string) => err.push(`${line}\n`),
    write: (text: string) => out.push(text),
    writeFile: (file: string, text: string) => {
      writeFileSync(path.join(dir, `printed-${file}`), text)
    },
    appendFile: (file: string, text: string) => {
      writeFileSync(path.join(dir, `printed-${file}`), text, { flag: "a" })
    },
  })
  return { stdout: out.join(""), stderr: err.join(""), failed }
}

describe("printRun prints what the generated runner prints", () => {
  it.each([
    ["the lines", [], {}],
    ["JSON", ["--json"], {}],
    ["one report on stdout", ["--format=sarif"], {}],
    ["GitHub Actions groups", [], { GITHUB_ACTIONS: "true" }],
  ])("%s", (name, argv: string[], env: Record<string, string>) => {
    const dir = project(name.replaceAll(" ", "-"), env)
    const real = runner(dir, argv)
    expect(real.status).toBe(1)
    expect(printed(dir, argv, env)).toBe(real.stdout)
  })

  it("names a report that cannot be written, and still prints the lines and writes the summary", () => {
    const dir = project("report-fails", {})
    const argv = ["--format=toolarge", "--output=report.sarif", "--summary=summary.md"]
    const real = runner(dir, argv)
    expect(real.status).toBe(1)
    expect(real.stderr).toBe("Could not write the toolarge report: too many results\n")
    const mine = printedWith(dir, argv, {})
    expect(mine).toEqual({ stdout: real.stdout, stderr: real.stderr, failed: true })
    expect(real.stdout).toContain("[FAIL] Format:")
    expect(existsSync(path.join(dir, "report.sarif"))).toBe(false)
    expect(readFileSync(path.join(dir, "summary.md"), "utf8")).toBe(
      readFileSync(path.join(dir, "printed-summary.md"), "utf8"),
    )
  })

  it("writes the same report and summary files", () => {
    const dir = project("files", {})
    const argv = ["--format=junit", "--output=report.xml", "--summary=summary.md"]
    const real = runner(dir, argv)
    expect(printed(dir, argv, {})).toBe(real.stdout)
    for (const file of ["report.xml", "summary.md"]) {
      expect(readFileSync(path.join(dir, `printed-${file}`), "utf8")).toBe(
        readFileSync(path.join(dir, file), "utf8"),
      )
    }
  })
})
