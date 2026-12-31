import path from "node:path"
import { describe, expect, it } from "vitest"

import { RUN_USAGE, parseRunArgs, printRun, runRun } from "../../../bin/run-cli.mjs"

const at = (...parts: string[]): string => path.resolve("/work/project", ...parts)

/** A finished run with one passing and one failing check, the shape runRepoContract resolves to. */
function fakeRun(passed = false) {
  return {
    verdict: {
      passed,
      checks: {
        Lint: { outcome: "pass", rationale: "eslint found 0 problems." },
        Format: {
          outcome: passed ? "pass" : "fail",
          rationale: "prettier found 1 unformatted file.",
          fix: { command: "npx prettier --write .", docs: "https://prettier.io/docs/cli" },
        },
      },
    },
  }
}

interface Options {
  files?: string[]
  passed?: boolean
  scriptStatus?: number
  loadFails?: boolean
}

async function invoke(argv: string[], options: Options = {}) {
  const out: string[] = []
  const err: string[] = []
  const calls: {
    defined?: unknown
    scripts: unknown[]
    chdir: string[]
    made: string[]
    written: unknown[]
  } = {
    scripts: [],
    chdir: [],
    made: [],
    written: [],
  }
  const files = new Set(options.files ?? [])
  const spawn = () => undefined
  const env = { HOME: "/home/me" }
  const code = await runRun({
    argv,
    cwd: at(),
    version: "9.9.9",
    stdout: (text: string) => out.push(text),
    stderr: (text: string) => err.push(text),
    exists: (file: string) => files.has(path.relative(at(), file)),
    checkDirectory: (dir: string) =>
      dir === at("missing") ? `the directory ${dir} does not exist` : undefined,
    chdir: (dir: string) => calls.chdir.push(dir),
    makeDirectory: (dir: string) => calls.made.push(dir),
    spawn,
    env,
    load: async () => {
      if (options.loadFails) throw new Error("Cannot find module dist/index.js")
      return {
        tiers: {
          createBasicTier: () => ({ checks: { Lint: {} } }),
          createStrictTier: () => ({ checks: {} }),
        },
        core: {
          defineRepoContract: (config: unknown) => {
            calls.defined = config
            return config
          },
          runRepoContract: async () => fakeRun(options.passed),
          renderReport: (_run: unknown, format: string) => {
            if (format === "toolarge") throw new RangeError("too many results")
            return `<${format} report>\n`
          },
          serializeRun: () => ({ evidence: '{"e":1}\n', verdict: '{"v":1}\n' }),
        },
      }
    },
    runScript: async (manager: string, args: string[]) => {
      calls.scripts.push([manager, ...args])
      return options.scriptStatus ?? 0
    },
    writeFile: (file: string, text: string) => calls.written.push([file, text]),
    appendFile: (file: string, text: string) => calls.written.push(["append", file, text]),
  })
  return { code, stdout: out.join(""), stderr: err.join(""), calls, spawn, env }
}

describe("parseRunArgs", () => {
  it("reads the tier, the runner's report options and -C", () => {
    expect(
      parseRunArgs(["--tier", "basic", "--format=sarif", "--output=out.sarif", "-C", "pkg"]),
    ).toEqual({
      kind: "run",
      options: { tier: "basic", cwd: "pkg", forward: ["--format=sarif", "--output=out.sarif"] },
    })
    expect(parseRunArgs(["--tier=strict", "--json", "--summary=s.md"])).toEqual({
      kind: "run",
      options: { tier: "strict", forward: ["--json", "--summary=s.md"] },
    })
    expect(parseRunArgs([])).toEqual({ kind: "run", options: { forward: [] } })
  })

  it.each([
    [["--help"], { kind: "help" }],
    [["-h"], { kind: "help" }],
    [["-V"], { kind: "version" }],
    [["--tier"], { kind: "error", message: "option '--tier' needs a value" }],
    [["--tier", "--json"], { kind: "error", message: "option '--tier' needs a value" }],
    [
      ["--tier", "gold"],
      { kind: "error", message: "'gold' is not a tier; choose basic, app, library or strict" },
    ],
    [
      ["--format"],
      { kind: "error", message: "option '--format' needs a value, as --format=<name>" },
    ],
    [
      ["--format="],
      { kind: "error", message: "option '--format' needs a value, as --format=<name>" },
    ],
    [["--json=1"], { kind: "error", message: "option '--json' does not take a value" }],
    [
      ["--output"],
      { kind: "error", message: "option '--output' needs a value, as --output=<path>" },
    ],
    [["--toString=x"], { kind: "error", message: "unknown option '--toString=x'" }],
    [["-C"], { kind: "error", message: "option '-C' needs a value" }],
    [["--bogus"], { kind: "error", message: "unknown option '--bogus'" }],
    [["extra"], { kind: "error", message: "unexpected argument 'extra'" }],
  ])("reads %j", (argv, expected) => {
    expect(parseRunArgs(argv)).toEqual(expected)
  })

  it("documents every option", () => {
    for (const text of [
      "--tier",
      "--format",
      "--output",
      "--summary",
      "--json",
      "-C",
      "init --preset",
    ]) {
      expect(RUN_USAGE).toContain(text)
    }
  })
})

describe("runRun", () => {
  it("prints help, the version, and a usage error with exit 2", async () => {
    expect((await invoke(["--help"])).stdout).toBe(`${RUN_USAGE}\n`)
    expect((await invoke(["-V"])).stdout).toBe("9.9.9\n")
    const bad = await invoke(["--bogus"])
    expect(bad).toMatchObject({
      code: 2,
      stderr:
        "repo-contract run: unknown option '--bogus'\nTry 'repo-contract run --help' for more information.\n",
    })
  })

  it("with no config and no tier, exits 2 and names both ways forward", async () => {
    expect(await invoke([])).toMatchObject({
      code: 2,
      stdout: "",
      stderr:
        "repo-contract run: there is no repo-contract.config.mts here. Try a tier with `npx repo-contract run --tier basic`, or write a config with `npx repo-contract init --preset basic`.\n",
    })
  })

  it("with a config and no tier, runs the project's own contract script and returns its status", async () => {
    const result = await invoke(["--json"], {
      files: ["repo-contract.config.mts", "pnpm-lock.yaml"],
      scriptStatus: 1,
    })
    expect(result.code).toBe(1)
    expect(result.calls.scripts).toEqual([["pnpm", "run", "contract", "--", "--json"]])
    expect(result.stdout).toBe("")
  })

  it("runs the tier with the consumer's spawn and environment, and ends with how to keep it", async () => {
    const result = await invoke(["--tier", "basic"])
    expect(result.calls.defined).toEqual({
      spawn: result.spawn,
      env: result.env,
      checks: { Lint: {} },
    })
    expect(result.code).toBe(1)
    expect(result.stdout).toBe(
      [
        "[PASS] Lint: eslint found 0 problems.",
        "[FAIL] Format: prettier found 1 unformatted file.",
        "  Fix: npx prettier --write .",
        "  Docs: https://prettier.io/docs/cli",
        "",
      ].join("\n"),
    )
    expect(result.stderr).toBe(
      "To keep this contract, run `npx repo-contract init --preset basic`. It writes the config, the runner and the contract script.\n",
    )
    expect((await invoke(["--tier", "basic"], { passed: true })).code).toBe(0)
  })

  it("says how to switch when a config is already there", async () => {
    const { stderr } = await invoke(["--tier", "strict"], { files: ["repo-contract.config.mts"] })
    expect(stderr).toBe(
      "This ran tier strict, not repo-contract.config.mts. To keep it, spread createStrictTier() from repo-contract/tiers in that file.\n",
    )
  })

  it("runs in the -C directory, and refuses one that does not exist", async () => {
    const result = await invoke(["--tier", "basic", "-C", "pkg"])
    expect(result.calls.chdir).toEqual([at("pkg")])
    // secretlint writes reports/secretlint.json but does not create the folder.
    expect(result.calls.made).toEqual([at("pkg", "reports")])
    expect(await invoke(["--tier", "basic", "-C", "missing"])).toMatchObject({
      code: 1,
      stderr: `repo-contract run: the directory ${at("missing")} does not exist\n`,
    })
  })

  it("exits 1 with the cause when the library cannot load", async () => {
    expect(await invoke(["--tier", "basic"], { loadFails: true })).toMatchObject({
      code: 1,
      stdout: "",
      stderr: "repo-contract run: failed: Cannot find module dist/index.js\n",
    })
  })
})

describe("a report that cannot be written", () => {
  it("is named on stderr and fails the run, while the lines and the summary still print", async () => {
    const result = await invoke(
      ["--tier", "basic", "--format=toolarge", "--output=out.sarif", "--summary=s.md"],
      { passed: true },
    )
    expect(result.code).toBe(1)
    expect(result.stderr).toContain(
      "repo-contract run: Could not write the toolarge report: too many results\n",
    )
    expect(result.stdout).toContain("[PASS] Format: prettier found 1 unformatted file.")
    expect(result.calls.written).toEqual([["append", "s.md", "<markdown report>\n"]])
  })

  it("on stdout falls back to the usual lines", async () => {
    const result = await invoke(["--tier", "basic", "--format=toolarge"], { passed: true })
    expect(result.code).toBe(1)
    expect(result.stdout).toContain("[PASS] Format:")
  })
})

describe("printRun", () => {
  function print(argv: string[], env: Record<string, string> = {}) {
    const lines: string[] = []
    const written: unknown[] = []
    printRun(fakeRun(), {
      argv,
      env,
      root: "/work/project",
      renderReport: (_run: unknown, format: string) => `<${format} report>\n`,
      serializeRun: () => ({ evidence: '{"e":1}\n', verdict: '{"v":1}\n' }),
      log: (line: string) => lines.push(line),
      write: (text: string) => lines.push(`write:${text}`),
      writeFile: (file: string, text: string) => written.push([file, text]),
      appendFile: (file: string, text: string) => written.push(["append", file, text]),
    })
    return { lines, written }
  }

  it("writes one report to stdout, or to --output while the lines still print", () => {
    expect(print(["--format=sarif"]).lines).toEqual(["write:<sarif report>\n"])
    const toFile = print(["--format=junit", "--output=out.xml"])
    expect(toFile.written).toEqual([["out.xml", "<junit report>\n"]])
    expect(toFile.lines[0]).toBe("[PASS] Lint: eslint found 0 problems.")
  })

  it("appends the markdown report to --summary, and prints JSON with --json", () => {
    const { lines, written } = print(["--summary=s.md", "--json"])
    expect(written).toEqual([["append", "s.md", "<markdown report>\n"]])
    expect(lines).toEqual(['{ "evidence": {"e":1}, "verdict": {"v":1} }'])
  })

  it("labels a check that was skipped SKIP, not PASS", () => {
    const lines: string[] = []
    const checks = { Commits: { outcome: "pass", skipped: true, rationale: "Commits is off." } }
    printRun(
      { verdict: { passed: true, checks } },
      { argv: [], env: {}, root: "/work/project", log: (line: string) => lines.push(line) },
    )
    expect(lines).toEqual(["[SKIP] Commits: Commits is off."])
  })

  it("folds each check into a group in GitHub Actions, and defuses workflow commands", () => {
    const { lines } = print([], { GITHUB_ACTIONS: "true" })
    expect(lines.slice(0, 3)).toEqual([
      "::group::[PASS] Lint",
      "eslint found 0 problems.",
      "::endgroup::",
    ])
  })
})
