import path from "node:path"
import { describe, expect, it } from "vitest"
import { DOCTOR_USAGE, parseDoctorArgs, runDoctor } from "../../../bin/doctor-cli.mjs"
import { diagnose, planFixes } from "../../../src/affected/index.js"

/** A path under the pretend working directory, spelled the way this platform spells it. */
const at = (...parts: string[]): string => path.resolve("/work/project", ...parts)

interface Repo {
  files: Record<string, string>
  tracked?: string[]
  hooksPath?: string
}

const healthy: Repo = {
  files: {
    ".gitignore": ".repo-contract/cache/\n",
    "vitest.config.ts": "coverage: { reporter: ['json'] }",
    ".github/workflows/ci.yml":
      "- uses: actions/checkout@v4\n  with:\n    fetch-depth: 0\n- run: npm run contract\n",
    "src/index.ts": 'export { a } from "./a.js"\n',
    ".git/hooks/pre-commit": "#!/bin/sh\n",
  },
  tracked: ["vitest.config.ts", ".github/workflows/ci.yml", "src/index.ts", "src/a.ts"],
}

async function invoke(argv: string[], repo: Repo = healthy, failWrites = false) {
  const out: string[] = []
  const err: string[] = []
  const written: Record<string, string> = {}
  const files = { ...repo.files }
  const code = await runDoctor({
    argv,
    cwd: at(),
    version: "9.9.9",
    stdout: (text: string) => out.push(text),
    stderr: (text: string) => err.push(text),
    engine: { diagnose, planFixes },
    checkDirectory: async (dir: string) =>
      dir === at("missing") ? `the directory ${dir} does not exist` : undefined,
    createCapabilities: () => ({
      runGit: async (args: string[]) => {
        if (args[0] === "ls-files") return (repo.tracked ?? Object.keys(files)).join("\0") + "\0"
        if (args[0] === "config")
          return repo.hooksPath === undefined ? undefined : `${repo.hooksPath}\n`
        return undefined
      },
      readFile: async (file: string) => files[file],
      writeFile: async (file: string, text: string) => {
        if (failWrites) throw new Error("disk full")
        written[file] = text
        files[file] = text
      },
    }),
  })
  return { code, stdout: out.join(""), stderr: err.join(""), written }
}

describe("parseDoctorArgs", () => {
  it("defaults to a text diagnosis that changes nothing", () => {
    expect(parseDoctorArgs([])).toEqual({ kind: "run", options: { fix: false, json: false } })
  })

  it("reads --fix, --json and -C", () => {
    expect(parseDoctorArgs(["--fix", "--json", "-C", "pkg"])).toEqual({
      kind: "run",
      options: { fix: true, json: true, cwd: "pkg" },
    })
    expect(parseDoctorArgs(["--fix"])).toMatchObject({ options: { fix: true } })
  })

  it.each([
    [["--help"], { kind: "help" }],
    [["-h"], { kind: "help" }],
    [["--version"], { kind: "version" }],
    [["-V"], { kind: "version" }],
    [["--bogus", "--help"], { kind: "help" }],
    [["--bogus"], { kind: "error", message: "unknown option '--bogus'" }],
    [["extra"], { kind: "error", message: "unexpected argument 'extra'" }],
    [["-C"], { kind: "error", message: "option '-C' needs a value" }],
    [["--fix=1"], { kind: "error", message: "option '--fix' does not take a value" }],
    [["--json=1"], { kind: "error", message: "option '--json' does not take a value" }],
    [["--", "--help"], { kind: "error", message: "unexpected argument '--help'" }],
    [["-"], { kind: "error", message: "unexpected argument '-'" }],
    [["-C", ""], { kind: "error", message: "option '-C' needs a value" }],
    [["-C", "-x"], { kind: "error", message: "option '-C' needs a value" }],
    [["-C=pkg"], { kind: "error", message: "unknown option '-C=pkg'" }],
    [["-C", "pkg", "--json"], { kind: "run", options: { fix: false, json: true, cwd: "pkg" } }],
    [["--", "x"], { kind: "error", message: "unexpected argument 'x'" }],
    [["--setup"], { kind: "run", options: { fix: false, json: false, setup: true } }],
    [["--setup=1"], { kind: "error", message: "option '--setup' does not take a value" }],
    [
      ["--setup", "--fix"],
      { kind: "error", message: "option '--fix' does not apply with '--setup'" },
    ],
  ])("reads %j", (argv, expected) => {
    expect(parseDoctorArgs(argv)).toEqual(expected)
  })

  it("documents its options", () => {
    for (const text of ["--setup", "--fix", "--json", "-C", "--help", "--version"]) {
      expect(DOCTOR_USAGE).toContain(text)
    }
  })
})

describe("runDoctor", () => {
  it("prints help and the version", async () => {
    expect((await invoke(["--help"])).stdout).toContain("Usage: repo-contract doctor")
    expect((await invoke(["--version"])).stdout).toBe("9.9.9\n")
  })

  it("reports a usage error on stderr with exit 2", async () => {
    const { code, stdout, stderr } = await invoke(["--bogus"])
    expect(code).toBe(2)
    expect(stdout).toBe("")
    expect(stderr).toContain("repo-contract doctor: unknown option '--bogus'")
    expect(stderr).toContain("Try 'repo-contract doctor --help'")
  })

  it("says so when there is nothing to change", async () => {
    const { code, stdout } = await invoke([])
    expect(code).toBe(0)
    expect(stdout).toBe("Nothing to change.\n")
  })

  it("lists each finding with its hint, and offers --fix when something is fixable", async () => {
    const repo = { ...healthy, files: { ...healthy.files, ".gitignore": "node_modules\n" } }
    const { code, stdout } = await invoke([], repo)
    expect(code).toBe(0)
    expect(stdout).toContain("warn  cache-not-ignored")
    expect(stdout).toContain("Add .repo-contract/cache/ to .gitignore")
    expect(stdout).toContain("Run with --fix to apply 1 safe change.")
  })

  it("does not offer --fix when nothing is fixable", async () => {
    const repo = { ...healthy, files: { ...healthy.files, ".git/hooks/pre-commit": "" } }
    delete (repo.files as Record<string, string | undefined>)[".git/hooks/pre-commit"]
    const { stdout } = await invoke([], repo)
    expect(stdout).toContain("info  hooks-missing")
    expect(stdout).not.toContain("--fix")
  })

  it("sees hooks installed through core.hooksPath", async () => {
    const files = { ...healthy.files }
    delete (files as Record<string, string | undefined>)[".git/hooks/pre-commit"]
    const { stdout } = await invoke([], { ...healthy, files, hooksPath: ".husky" })
    expect(stdout).toBe("Nothing to change.\n")
  })

  it("reads package.json and reports the legacy affected key", async () => {
    const manifest = JSON.stringify({ "repo-contract": { affected: { ignore: ["docs/**"] } } })
    const repo = { ...healthy, files: { ...healthy.files, "package.json": manifest } }
    const { code, stdout } = await invoke([], repo)
    expect(code).toBe(0)
    expect(stdout).toContain("info  legacy-affected-key")
    expect(stdout).toContain('"contract".affected')
  })

  it("does not fail on a package.json that is not valid JSON", async () => {
    const repo = { ...healthy, files: { ...healthy.files, "package.json": "{" } }
    const { code, stdout } = await invoke([], repo)
    expect(code).toBe(0)
    expect(stdout).toBe("Nothing to change.\n")
  })

  it("lists tracked source files that use export *", async () => {
    const repo = {
      ...healthy,
      files: {
        ...healthy.files,
        "src/index.ts": 'export * from "./a.js"\n',
        "src/a.test.ts": 'export * from "x"\n',
        "src/types.d.ts": 'export * from "y"\n',
      },
      tracked: [...(healthy.tracked ?? []), "src/a.test.ts", "src/types.d.ts"],
    }
    const { stdout } = await invoke([], repo)
    expect(stdout).toContain("star-exports")
    expect(stdout).toContain("src/index.ts")
    expect(stdout).not.toContain("a.test.ts")
    expect(stdout).not.toContain("types.d.ts")
  })

  it("--fix shows the change, writes it, and says so", async () => {
    const repo = { ...healthy, files: { ...healthy.files, ".gitignore": "node_modules\n" } }
    const { code, stdout, written } = await invoke(["--fix"], repo)
    expect(code).toBe(0)
    expect(written).toEqual({ ".gitignore": "node_modules\n.repo-contract/cache/\n" })
    expect(stdout).toContain("--- .gitignore")
    expect(stdout).toContain("+++ .gitignore")
    expect(stdout).toContain("+.repo-contract/cache/")
    expect(stdout).toContain("Applied 1 change.")
  })

  it("--fix is idempotent: a second run has nothing to apply", async () => {
    const repo = { ...healthy, files: { ...healthy.files, ".gitignore": "node_modules\n" } }
    const first = await invoke(["--fix"], repo)
    const second = await invoke(["--fix"], { ...repo, files: { ...repo.files, ...first.written } })
    expect(second.written).toEqual({})
    expect(second.stdout).toBe("Nothing to change.\n")
  })

  it("--fix leaves findings it cannot fix on the page", async () => {
    const repo = {
      ...healthy,
      files: {
        ...healthy.files,
        ".gitignore": "x\n",
        "vitest.config.ts": "coverage: { reporter: ['text'] }",
      },
    }
    const { stdout } = await invoke(["--fix"], repo)
    expect(stdout).toContain("Applied 1 change.")
    expect(stdout).toContain("coverage-json-reporter")
  })

  it("prints a versioned JSON document, with the planned changes", async () => {
    const repo = { ...healthy, files: { ...healthy.files, ".gitignore": "node_modules\n" } }
    const { stdout } = await invoke(["--json"], repo)
    const report = JSON.parse(stdout) as Record<string, unknown>
    expect(report).toMatchObject({ schemaVersion: 1, clean: false, applied: false })
    expect((report.findings as { id: string }[]).map((f) => f.id)).toEqual(["cache-not-ignored"])
    expect(report.changes).toEqual([
      {
        file: ".gitignore",
        before: "node_modules\n",
        after: "node_modules\n.repo-contract/cache/\n",
      },
    ])
  })

  it("--json --fix reports that the changes were applied", async () => {
    const repo = { ...healthy, files: { ...healthy.files, ".gitignore": "node_modules\n" } }
    const { stdout, written } = await invoke(["--json", "--fix"], repo)
    expect(JSON.parse(stdout)).toMatchObject({ applied: true })
    expect(Object.keys(written)).toEqual([".gitignore"])
  })

  it("exits 1 and names a -C directory that does not exist", async () => {
    const { code, stdout, stderr } = await invoke(["-C", "missing"])
    expect(code).toBe(1)
    expect(stdout).toBe("")
    expect(stderr).toBe(
      `repo-contract doctor: failed: the directory ${at("missing")} does not exist\n`,
    )
  })

  it("--json names a -C directory that does not exist in a JSON error on stdout", async () => {
    const { code, stdout, stderr } = await invoke(["-C", "missing", "--json"])
    expect(code).toBe(1)
    expect(stderr).toBe("")
    expect(JSON.parse(stdout)).toStrictEqual({
      schemaVersion: 1,
      error: `the directory ${at("missing")} does not exist`,
    })
  })

  it("exits 1 with a message when a write fails", async () => {
    const repo = { ...healthy, files: { ...healthy.files, ".gitignore": "" } }
    const { code, stderr } = await invoke(["--fix"], repo, true)
    expect(code).toBe(1)
    expect(stderr).toContain("repo-contract doctor: failed: disk full")
  })

  it("exits 1 when git cannot be run", async () => {
    const out: string[] = []
    const err: string[] = []
    const code = await runDoctor({
      argv: [],
      cwd: "/w",
      version: "1",
      stdout: (t: string) => out.push(t),
      stderr: (t: string) => err.push(t),
      engine: { diagnose, planFixes },
      checkDirectory: async () => undefined,
      createCapabilities: () => ({
        runGit: () => Promise.reject(new Error("spawn git ENOENT")),
        readFile: async () => undefined,
        writeFile: async () => undefined,
      }),
    })
    expect(code).toBe(1)
    expect(err.join("")).toContain("repo-contract doctor: failed: spawn git ENOENT")
  })

  it("reads a non-Error rejection as text", async () => {
    const err: string[] = []
    const code = await runDoctor({
      argv: [],
      cwd: "/w",
      version: "1",
      stdout: () => undefined,
      stderr: (t: string) => err.push(t),
      engine: { diagnose, planFixes },
      checkDirectory: async () => undefined,
      createCapabilities: () => ({
        runGit: () => {
          const thrown: unknown = "boom"
          throw thrown
        },
        readFile: async () => undefined,
        writeFile: async () => undefined,
      }),
    })
    expect(code).toBe(1)
    expect(err.join("")).toContain("failed: boom")
  })

  it("--fix creates .gitignore when there is none, and shows every line it adds", async () => {
    const files = { ...healthy.files }
    delete (files as Record<string, string | undefined>)[".gitignore"]
    const { code, stdout, written } = await invoke(["--fix"], { ...healthy, files })
    expect(code).toBe(0)
    expect(written).toEqual({ ".gitignore": ".repo-contract/cache/\n" })
    expect(stdout).toContain("--- .gitignore\n+++ .gitignore\n+.repo-contract/cache/\n")
  })

  it("--fix with nothing fixable writes nothing and claims no change", async () => {
    const files = { ...healthy.files }
    delete (files as Record<string, string | undefined>)[".git/hooks/pre-commit"]
    const { code, stdout, written } = await invoke(["--fix"], { ...healthy, files })
    expect(code).toBe(0)
    expect(written).toEqual({})
    expect(stdout).toContain("info  hooks-missing")
    expect(stdout).not.toContain("Applied")
    expect(stdout.endsWith("\n\n")).toBe(false)
  })

  it("--json --fix with nothing to change reports nothing applied", async () => {
    const { stdout, written } = await invoke(["--json", "--fix"])
    expect(JSON.parse(stdout)).toMatchObject({ clean: true, changes: [], applied: false })
    expect(written).toEqual({})
  })

  it("exits 1 when git cannot list the tracked files, as outside a repository", async () => {
    const out: string[] = []
    const err: string[] = []
    const code = await runDoctor({
      argv: [],
      cwd: "/w",
      version: "1",
      stdout: (t: string) => out.push(t),
      stderr: (t: string) => err.push(t),
      engine: { diagnose, planFixes },
      checkDirectory: async () => undefined,
      createCapabilities: () => ({
        runGit: async () => undefined,
        readFile: async (file: string) => healthy.files[file],
        writeFile: async () => undefined,
      }),
    })
    expect(code).toBe(1)
    expect(out).toEqual([])
    expect(err.join("")).toBe("repo-contract doctor: failed: git cannot list the tracked files\n")
  })

  it("--json prints a failure as a versioned JSON error on stdout, as outside a repository", async () => {
    const out: string[] = []
    const err: string[] = []
    const code = await runDoctor({
      argv: ["--json"],
      cwd: "/w",
      version: "1",
      stdout: (t: string) => out.push(t),
      stderr: (t: string) => err.push(t),
      engine: { diagnose, planFixes },
      checkDirectory: async () => undefined,
      createCapabilities: () => ({
        runGit: async () => undefined,
        readFile: async () => undefined,
        writeFile: async () => undefined,
      }),
    })
    expect(code).toBe(1)
    expect(err).toEqual([])
    expect(out).toEqual([
      `${JSON.stringify({ schemaVersion: 1, error: "git cannot list the tracked files" }, null, 2)}\n`,
    ])
  })

  it("leaves a tracked file deleted from disk out of the snapshot, so every entry has text", async () => {
    const snapshots: unknown[] = []
    const tracked = [
      ...(healthy.tracked ?? []),
      "vitest.e2e.config.ts",
      ".github/workflows/gone.yml",
      "src/gone.ts",
    ]
    const out: string[] = []
    const code = await runDoctor({
      argv: [],
      cwd: "/w",
      version: "1",
      stdout: (t: string) => out.push(t),
      stderr: () => undefined,
      engine: {
        diagnose: (snapshot: Parameters<typeof diagnose>[0]) => {
          snapshots.push(snapshot)
          return diagnose(snapshot)
        },
        planFixes,
      },
      checkDirectory: async () => undefined,
      createCapabilities: () => ({
        runGit: async (args: string[]) =>
          args[0] === "ls-files" ? `${tracked.join("\0")}\0` : undefined,
        readFile: async (file: string) => healthy.files[file],
        writeFile: async () => undefined,
      }),
    })
    expect(code).toBe(0)
    expect(out).toEqual(["Nothing to change.\n"])
    expect(snapshots).toEqual([
      expect.objectContaining({
        vitestConfigs: [{ path: "vitest.config.ts", text: healthy.files["vitest.config.ts"] }],
        workflows: [
          {
            path: ".github/workflows/ci.yml",
            text: healthy.files[".github/workflows/ci.yml"],
          },
        ],
        starExportFiles: [],
      }),
    ])
  })

  it.each([
    [[], "Run with --fix to apply 2 safe changes."],
    [["--fix"], "Applied 2 changes."],
  ])("counts two changes in the plural with %j", async (argv, line) => {
    const out: string[] = []
    const finding = {
      id: "two",
      severity: "warn",
      message: "m",
      hint: "h",
      fix: { file: "a", append: "x\n" },
    }
    await runDoctor({
      argv,
      cwd: "/w",
      version: "1",
      stdout: (t: string) => out.push(t),
      stderr: () => undefined,
      engine: {
        diagnose: () => ({ clean: false, findings: [finding] }),
        planFixes: () => [
          { file: "a", before: "", after: "x\n" },
          { file: "b", before: "", after: "y\n" },
        ],
      },
      checkDirectory: async () => undefined,
      createCapabilities: () => ({
        runGit: async () => "",
        readFile: async () => undefined,
        writeFile: async () => undefined,
      }),
    })
    expect(out.join("")).toContain(line)
  })

  it("asks git for exactly the tracked files and core.hooksPath", async () => {
    const files: Record<string, string | undefined> = { ...healthy.files }
    delete files[".git/hooks/pre-commit"]
    const run = async (hooksPath: string) => {
      const out: string[] = []
      const code = await runDoctor({
        argv: [],
        cwd: "/w",
        version: "1",
        stdout: (t: string) => out.push(t),
        stderr: () => undefined,
        engine: { diagnose, planFixes },
        checkDirectory: async () => undefined,
        createCapabilities: () => ({
          runGit: async (args: string[]) => {
            const asked = args.join(" ")
            if (asked === "ls-files -z") return `${(healthy.tracked ?? []).join("\0")}\0`
            if (asked === "config core.hooksPath") return hooksPath
            return undefined
          },
          readFile: async (file: string) => files[file],
          writeFile: async () => undefined,
        }),
      })
      return { code, stdout: out.join("") }
    }
    expect(await run(".husky\n")).toEqual({ code: 0, stdout: "Nothing to change.\n" })
    expect((await run("  \n")).stdout).toContain("info  hooks-missing")
  })

  it("reads only tracked vitest configs and workflows, and names a shallow checkout", async () => {
    const shallow = "- uses: actions/checkout@v4\n- run: npm run contract\n"
    const repo = {
      ...healthy,
      files: {
        ...healthy.files,
        ".github/workflows/ci.yml": shallow,
        "docs/ci-notes.md": shallow,
        "src/settings.ts": "coverage: { reporter: ['text'] }",
      },
      tracked: [...(healthy.tracked ?? []), "docs/ci-notes.md", "src/settings.ts"],
    }
    const { stdout } = await invoke([], repo)
    expect(stdout).toContain("checkout-shallow")
    expect(stdout).toContain(".github/workflows/ci.yml")
    expect(stdout).not.toContain("docs/ci-notes.md")
    expect(stdout).not.toContain("coverage-json-reporter")
  })

  it("prints each finding on its own lines, then the offer, and writes nothing without --fix", async () => {
    const files: Record<string, string | undefined> = {
      ...healthy.files,
      ".gitignore": "node_modules",
    }
    delete files[".git/hooks/pre-commit"]
    const { stdout, written } = await invoke([], {
      ...healthy,
      files: files as Record<string, string>,
    })
    expect(written).toEqual({})
    expect(stdout).toBe(
      [
        "warn  cache-not-ignored",
        "      .repo-contract/cache/ is not in .gitignore, so cached results could be committed.",
        "      Add .repo-contract/cache/ to .gitignore (other files under .repo-contract/ stay tracked).",
        "info  hooks-missing",
        "      The git hooks that run the contract are not installed.",
        "      Install them so a commit is checked before it leaves the machine.",
        "",
        "Run with --fix to apply 1 safe change.",
        "",
      ].join("\n"),
    )
  })

  it("--fix prints only the lines it adds, then the count", async () => {
    const repo = { ...healthy, files: { ...healthy.files, ".gitignore": "node_modules" } }
    const { stdout, written } = await invoke(["--fix"], repo)
    expect(written).toEqual({ ".gitignore": "node_modules\n.repo-contract/cache/\n" })
    expect(stdout).toBe(
      [
        "warn  cache-not-ignored",
        "      .repo-contract/cache/ is not in .gitignore, so cached results could be committed.",
        "      Add .repo-contract/cache/ to .gitignore (other files under .repo-contract/ stay tracked).",
        "",
        "--- .gitignore",
        "+++ .gitignore",
        "+.repo-contract/cache/",
        "",
        "Applied 1 change.",
        "",
      ].join("\n"),
    )
  })

  it("runs in the directory given with -C", async () => {
    const dirs: string[] = []
    await runDoctor({
      argv: ["-C", "pkg"],
      cwd: "/work",
      version: "1",
      stdout: () => undefined,
      stderr: () => undefined,
      engine: { diagnose, planFixes },
      checkDirectory: async () => undefined,
      createCapabilities: (dir: string) => {
        dirs.push(dir)
        return {
          runGit: async () => "",
          readFile: async () => undefined,
          writeFile: async () => undefined,
        }
      },
    })
    expect(dirs).toEqual([path.resolve("/work", "pkg")])
  })

  it("runs in the working directory without -C", async () => {
    const dirs: string[] = []
    await runDoctor({
      argv: [],
      cwd: "/work",
      version: "1",
      stdout: () => undefined,
      stderr: () => undefined,
      engine: { diagnose, planFixes },
      checkDirectory: async () => undefined,
      createCapabilities: (dir: string) => {
        dirs.push(dir)
        return {
          runGit: async () => "",
          readFile: async () => undefined,
          writeFile: async () => undefined,
        }
      },
    })
    expect(dirs).toEqual([path.resolve("/work")])
  })
})

describe("runDoctor --setup", () => {
  const finding = {
    id: "tsx-missing",
    severity: "warn",
    message: "tsx is not a devDependency, and the contract script runs through it.",
    hint: "Run `npm i -D tsx`.",
  }

  async function invokeSetup(argv: string[], findings: object[]) {
    const out: string[] = []
    const gathered: string[] = []
    const code = await runDoctor({
      argv,
      cwd: at(),
      version: "9.9.9",
      stdout: (text: string) => out.push(text),
      stderr: () => undefined,
      engine: { diagnose, planFixes },
      checkDirectory: async () => undefined,
      createCapabilities: () => {
        throw new Error("setup mode needs no git")
      },
      gatherSetup: async (dir: string) => {
        gathered.push(dir)
        return { marker: true }
      },
      diagnoseSetup: (facts: object) => {
        expect(facts).toEqual({ marker: true })
        return findings
      },
    })
    return { code, stdout: out.join(""), gathered }
  }

  it("lists each setup finding with its hint, runs no git, and exits 0", async () => {
    const result = await invokeSetup(["--setup", "-C", "pkg"], [finding])
    expect(result).toEqual({
      code: 0,
      stdout: `warn  tsx-missing\n      ${finding.message}\n      ${finding.hint}\n`,
      gathered: [at("pkg")],
    })
  })

  it("says the setup is complete when nothing is found", async () => {
    expect((await invokeSetup(["--setup"], [])).stdout).toBe("Setup is complete.\n")
  })

  it("prints the setup findings as versioned JSON", async () => {
    const { stdout } = await invokeSetup(["--setup", "--json"], [finding])
    expect(JSON.parse(stdout)).toEqual({
      schemaVersion: 1,
      mode: "setup",
      clean: false,
      findings: [finding],
    })
    const empty = JSON.parse((await invokeSetup(["--setup", "--json"], [])).stdout) as {
      clean: boolean
    }
    expect(empty.clean).toBe(true)
  })
})
