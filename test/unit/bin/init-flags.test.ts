import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import * as prettier from "prettier"
import { afterEach, describe, expect, it } from "vitest"
import { CONFIG_LINES } from "../../helpers/generated-config-lines.js"
import {
  AGENTS_GUIDE,
  INIT_USAGE,
  TIERS_GUIDE,
  parseInitArgs,
  runInit,
} from "../../../bin/init-cli.mjs"
import { TESTED_RANGES } from "../../../bin/preset-catalog.mjs"
import {
  AGENTS_REPORT,
  CONTRACT_RUNNER_TEMPLATE,
  TOOL_CONFIGS,
  buildAgentsFile,
  buildGithubWorkflow,
} from "../../../bin/templates.mjs"
import { getTierChecks } from "../../../src/tiers/index.js"
import type { TierName } from "../../../src/tiers/index.js"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

const scratch: string[] = []
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function project(packageJson: unknown, files: Record<string, string> = {}): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "rc-init-flags-")))
  scratch.push(dir)
  writeFileSync(path.join(dir, "package.json"), `${JSON.stringify(packageJson, null, 2)}\n`)
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    writeFileSync(path.join(dir, file), text)
  }
  return dir
}

/** Every file under `dir` with its bytes, so two snapshots compare byte for byte. */
function snapshot(dir: string, base = dir): Record<string, string> {
  return Object.fromEntries(
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name)
      return entry.isDirectory()
        ? Object.entries(snapshot(full, base))
        : [[path.relative(base, full), readFileSync(full).toString("base64")]]
    }),
  )
}

interface Call {
  command: string
  args: readonly string[]
  cwd: string
}

/** A runner that records its calls, adds the packages to devDependencies like a real install. */
function fakeRunner(status = 0) {
  const calls: Call[] = []
  const run = async (command: string, args: readonly string[], cwd: string) => {
    calls.push({ command, args, cwd })
    if (status === 0) {
      const file = path.join(cwd, "package.json")
      const json = JSON.parse(readFileSync(file, "utf8")) as {
        devDependencies?: Record<string, string>
      }
      const devDependencies = { ...json.devDependencies }
      for (const spec of args.slice(2)) {
        devDependencies[spec.replace(/(?<=.)@[^@]*$/, "")] = "x"
      }
      json.devDependencies = devDependencies
      writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`)
    }
    return status
  }
  return { calls, run }
}

async function init(cwd: string, argv: string[], run = fakeRunner().run) {
  const out: string[] = []
  const err: string[] = []
  const code = await runInit({
    capabilityLines: CONFIG_LINES,
    argv,
    cwd,
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    // The CLI passes any tier name through; getTierChecks takes only the four it knows.
    loadTiers: async () => ({ getTierChecks: (name: string) => getTierChecks(name as TierName) }),
    run,
  })
  return { code, out: out.join(""), err: err.join("") }
}

describe("parseInitArgs: --install, --ci and --dry-run", () => {
  it("defaults them off", () => {
    expect(parseInitArgs([])).toStrictEqual({
      kind: "run",
      tier: undefined,
      install: false,
      dryRun: false,
      agents: false,
      ci: "none",
    })
  })

  it("reads each flag, in any order, with --ci in both forms", () => {
    expect(
      parseInitArgs(["--dry-run", "--ci", "github", "--agents", "--install", "--preset=app"]),
    ).toStrictEqual({
      kind: "run",
      tier: "app",
      install: true,
      dryRun: true,
      agents: true,
      ci: "github",
    })
    expect(parseInitArgs(["--ci=github"])).toMatchObject({
      ci: "github",
      install: false,
      dryRun: false,
      agents: false,
    })
    expect(parseInitArgs(["--ci", "none"])).toMatchObject({ ci: "none" })
  })

  it.each([
    [["--ci"], "option '--ci' needs a value"],
    [["--ci="], "option '--ci' needs a value"],
    [["--ci", "--install"], "option '--ci' needs a value"],
    [["--ci", "jenkins"], "'jenkins' is not a CI provider: choose github, none"],
    [["--ci", "gitlab"], "'gitlab' is not a CI provider: choose github, none"],
    [["--ci=github", "--ci=none"], "give --ci only once"],
    [["--install=yes"], "unknown option '--install=yes'"],
    [["--dry-run=1"], "unknown option '--dry-run=1'"],
    [["--agents=yes"], "unknown option '--agents=yes'"],
  ])("refuses %j", (argv, message) => {
    expect(parseInitArgs(argv)).toStrictEqual({ kind: "error", message })
  })
})

describe("init -C and -V, like every other repo-contract command", () => {
  it("parses -C in both forms, and refuses it twice or without a value", () => {
    expect(parseInitArgs(["-C", "sub"])).toMatchObject({ kind: "run", cwd: "sub" })
    expect(parseInitArgs(["-C=sub", "--dry-run"])).toMatchObject({ cwd: "sub", dryRun: true })
    expect(parseInitArgs(["-C"])).toStrictEqual({
      kind: "error",
      message: "option '-C' needs a value",
    })
    expect(parseInitArgs(["-C", "a", "-C", "b"])).toStrictEqual({
      kind: "error",
      message: "give -C only once",
    })
  })

  it("scaffolds in the -C directory, relative to where it was started", async () => {
    const root = project({ name: "outer" })
    const inner = path.join(root, "pkg")
    mkdirSync(inner)
    writeFileSync(path.join(inner, "package.json"), `${JSON.stringify({ name: "inner" })}\n`)
    const result = await init(root, ["-C", "pkg"])
    expect(result.code).toBe(0)
    expect(existsSync(path.join(inner, "repo-contract.config.mts"))).toBe(true)
    expect(existsSync(path.join(root, "repo-contract.config.mts"))).toBe(false)
  })

  it("exits 1 naming a -C directory that does not exist, and writes nothing", async () => {
    const root = project({ name: "outer" })
    const result = await init(root, ["-C", "missing"])
    expect(result.code).toBe(1)
    expect(result.err).toContain(`the directory ${path.join(root, "missing")} does not exist`)
    expect(existsSync(path.join(root, "repo-contract.config.mts"))).toBe(false)
  })

  it.each([["-V"], ["--version"]])("prints the version for %s and writes nothing", async (flag) => {
    const root = project({ name: "p" })
    const out: string[] = []
    const code = await runInit({
      capabilityLines: CONFIG_LINES,
      argv: [flag],
      cwd: root,
      version: "9.9.9",
      stdout: (text) => out.push(text),
      stderr: () => undefined,
      loadTiers: async () => ({ getTierChecks: () => [] }),
      run: async () => 0,
    })
    expect(code).toBe(0)
    expect(out.join("")).toBe("9.9.9\n")
    expect(existsSync(path.join(root, "repo-contract.config.mts"))).toBe(false)
  })

  it("documents both in --help", () => {
    expect(INIT_USAGE).toContain("-C <dir>")
    expect(INIT_USAGE).toContain("-V, --version")
  })
})

describe("init --help", () => {
  it.each(["--install", "--ci <provider>", "--dry-run", "github", "SARIF or JUnit", "basic tier"])(
    "describes %s",
    (text) => {
      expect(INIT_USAGE).toContain(text)
    },
  )
})

describe("init --dry-run", () => {
  const files = {
    "package-lock.json": "{}\n",
    "knip.jsonc": "{}\n",
  }

  it("leaves the directory byte-identical and exits 0, even with --install and --ci", async () => {
    const dir = project({ name: "p", devDependencies: { tsx: "1" } }, files)
    const before = snapshot(dir)
    const { calls, run } = fakeRunner()
    const result = await init(
      dir,
      ["--preset", "app", "--install", "--ci", "github", "--dry-run"],
      run,
    )
    expect(result.code).toBe(0)
    expect(result.err).toBe("")
    expect(snapshot(dir)).toStrictEqual(before)
    expect(existsSync(path.join(dir, "scripts"))).toBe(false)
    expect(existsSync(path.join(dir, ".github"))).toBe(false)
    expect(calls).toEqual([])
  })

  it("prints each file it would create, each it would skip, the package.json change and the install", async () => {
    const dir = project({ name: "p", devDependencies: { tsx: "1" } }, files)
    const result = await init(dir, ["--preset", "app", "--install", "--ci", "github", "--dry-run"])
    const lines = result.out.split("\n")
    expect(lines[0]).toBe("repo-contract init --dry-run: nothing was written.")
    expect(lines).toContain("Would create:")
    for (const file of [
      "repo-contract.config.mts",
      "scripts/contract.mjs",
      ".prettierrc.json",
      ".prettierignore",
      "tsconfig.json",
      "eslint.config.mjs",
      "vitest.config.ts",
      ".secretlintrc.json",
      ".github/workflows/contract.yml",
    ]) {
      expect(lines).toContain(`  + ${file}`)
    }
    expect(lines).toContain("Would skip (already exists):")
    expect(lines).toContain("  - knip.jsonc")
    expect(lines).not.toContain("  + knip.json")
    expect(lines).toContain(
      'package.json: would add "scripts.contract": "tsx scripts/contract.mjs"',
    )
    expect(lines).toContain("Would install with npm:")
    expect(lines.find((line) => line.startsWith("  npm i -D "))).toContain(
      `prettier@${TESTED_RANGES.prettier}`,
    )
    expect(result.out).not.toContain("Next:")
  })

  /** The package names on an install line, without their ranges. */
  const installedNames = (line: string | undefined) =>
    (line ?? "")
      .replace(/^ {2}npm i -D /, "")
      .split(" ")
      .map((spec) => spec.replace(/(?<=.)@[^@]*$/, ""))

  it("prints the whole plan, line by line, for every flag together", async () => {
    const dir = project({ name: "p", devDependencies: { tsx: "1" } }, files)
    const result = await init(dir, [
      "--preset",
      "app",
      "--install",
      "--ci",
      "github",
      "--agents",
      "--dry-run",
    ])
    const lines = result.out.split("\n")
    expect(lines.slice(0, -2)).toEqual([
      "repo-contract init --dry-run: nothing was written.",
      "",
      "Would create:",
      "  + repo-contract.config.mts",
      "  + scripts/contract.mjs",
      "  + .prettierrc.json",
      "  + .prettierignore",
      "  + tsconfig.json",
      "  + eslint.config.mjs",
      "  + vitest.config.ts",
      "  + .secretlintrc.json",
      "  + .github/workflows/contract.yml",
      "  + AGENTS.md",
      "",
      "Would skip (already exists):",
      "  - knip.jsonc",
      "",
      'package.json: would add "scripts.contract": "tsx scripts/contract.mjs"',
      "",
      "Would install with npm:",
    ])
    expect(installedNames(lines.at(-2))).toEqual([
      "prettier",
      "eslint",
      "typescript",
      "vitest",
      "secretlint",
      "knip",
      "jscpd",
      "licensee",
      "linkinator",
      "@vitest/coverage-v8",
      "@types/node",
      "typescript-eslint",
      "@secretlint/secretlint-rule-preset-recommend",
      "repo-contract",
    ])
    expect(lines.at(-1)).toBe("")
  })

  it("installs, for a flat init, the tools its generated configs need and repo-contract, no tier tools", async () => {
    const dir = project({ name: "p", devDependencies: { tsx: "1" } })
    const lines = (await init(dir, ["--install", "--dry-run"])).out.split("\n")
    expect(installedNames(lines.at(-2))).toEqual([
      "prettier",
      "eslint",
      "typescript",
      "vitest",
      "secretlint",
      "@types/node",
      "typescript-eslint",
      "@secretlint/secretlint-rule-preset-recommend",
      "repo-contract",
    ])
  })

  it("omits the create and skip blocks when they are empty, and the install block without --install", async () => {
    const dir = project({ name: "p", devDependencies: { tsx: "1" } })
    const created = await init(dir, ["--dry-run"])
    expect(created.out).not.toContain("Would skip")
    expect(created.out).not.toContain("Would install")
    writeFileSync(path.join(dir, "repo-contract.config.mts"), "")
    mkdirSync(path.join(dir, "scripts"))
    writeFileSync(path.join(dir, "scripts/contract.mjs"), "")
    writeFileSync(path.join(dir, ".secretlintrc.json"), "")
    const kept = await init(dir, ["--dry-run"])
    expect(kept.out).not.toContain("Would create")
    expect(kept.out).toContain("  - repo-contract.config.mts")
    expect(kept.out).toContain("  - scripts/contract.mjs")
  })

  it.each([
    [
      {
        name: "p",
        devDependencies: { tsx: "1" },
        scripts: { contract: "tsx scripts/contract.mjs" },
      },
      'package.json: no change, "scripts.contract" already has this value',
    ],
    [
      { name: "p", devDependencies: { tsx: "1" }, scripts: { contract: "other" } },
      'package.json: no change, "scripts.contract" already has a different value',
    ],
    [
      { name: "p" },
      "package.json: no change, tsx is not a devDependency; add --install or install tsx",
    ],
    [
      { name: "p", devDependencies: { tsx: "1" } },
      'package.json: would add "scripts.contract": "tsx scripts/contract.mjs"',
    ],
    [
      { name: "p", scripts: { contract: "other" } },
      'package.json: no change, "scripts.contract" already has a different value',
    ],
  ])("says what happens to package.json for %j", async (pkg, line) => {
    const result = await init(project(pkg), ["--dry-run"])
    expect(result.out.split("\n")).toContain(line)
  })

  it("plans the script for a project without tsx when --install adds it", async () => {
    const result = await init(project({ name: "p" }), ["--dry-run", "--install"])
    expect(result.out).toContain('would add "scripts.contract"')
  })

  it("still fails on a malformed package.json, writing nothing", async () => {
    const dir = project({ name: "p", scripts: "no" })
    const result = await init(dir, ["--dry-run"])
    expect(result.code).toBe(1)
  })
})

describe("init --install", () => {
  const BASIC = [
    "prettier",
    "eslint",
    "typescript",
    "vitest",
    "secretlint",
    "@types/node",
    "typescript-eslint",
    "@secretlint/secretlint-rule-preset-recommend",
    "tsx",
  ]

  it.each([
    ["package-lock.json", "npm", ["i", "-D"]],
    [undefined, "npm", ["i", "-D"]],
    ["pnpm-lock.yaml", "pnpm", ["add", "-D"]],
    ["yarn.lock", "yarn", ["add", "-D"]],
  ])(
    "installs the basic tier with the lockfile %s through %s, as one argv, in this cwd",
    async (lock, manager, flags) => {
      const dir = project({ name: "p" }, lock === undefined ? {} : { [lock]: "" })
      const { calls, run } = fakeRunner()
      const result = await init(dir, ["--install"], run)
      expect(result.err).toBe("")
      expect(result.code).toBe(0)
      expect(calls).toHaveLength(1)
      expect(calls[0]).toEqual({
        command: manager,
        args: [
          ...flags,
          ...[...BASIC.map((name) => `${name}@${TESTED_RANGES[name]}`), "repo-contract"],
        ],
        cwd: dir,
      })
    },
  )

  it("installs what the chosen tier needs and nothing already declared", async () => {
    const dir = project({
      name: "p",
      devDependencies: { prettier: "1", tsx: "1", "repo-contract": "1", vitest: "1" },
    })
    writeFileSync(path.join(dir, "tsconfig.json"), "{}")
    writeFileSync(path.join(dir, "eslint.config.js"), "")
    const { calls, run } = fakeRunner()
    await init(dir, ["--preset", "app", "--install"], run)
    const names = (calls[0]?.args ?? []).slice(2).map((spec) => spec.replace(/(?<=.)@[^@]*$/, ""))
    expect(names).toEqual([
      "eslint",
      "typescript",
      "secretlint",
      "knip",
      "jscpd",
      "licensee",
      "linkinator",
      "@vitest/coverage-v8",
      "@secretlint/secretlint-rule-preset-recommend",
    ])
  })

  it("wires scripts.contract once the install added tsx, and reports what it installed", async () => {
    const dir = project({ name: "p" })
    const result = await init(dir, ["--install"])
    const manifest = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as {
      scripts: Record<string, string>
    }
    expect(manifest.scripts.contract).toBe("tsx scripts/contract.mjs")
    expect(result.out).toContain("Installed with npm:")
    expect(result.out).toContain(`  ✓ vitest@${TESTED_RANGES.vitest}`)
    expect(result.out).toContain("  ✓ repo-contract\n")
    expect(result.out).not.toContain("Not installed")
    expect(readFileSync(path.join(dir, "repo-contract.config.mts"), "utf8")).toContain(
      "createBasicTier()",
    )
  })

  it("does not run the installer when nothing is missing", async () => {
    const dir = project({
      name: "p",
      devDependencies: Object.fromEntries([...BASIC, "repo-contract"].map((name) => [name, "1"])),
    })
    const { calls, run } = fakeRunner()
    const result = await init(dir, ["--install"], run)
    expect(calls).toEqual([])
    expect(result.out).not.toContain("Installed with")
  })

  it("fails with the package manager's status and the command to retry, writing no file", async () => {
    const dir = project({ name: "p" }, { "pnpm-lock.yaml": "" })
    const before = snapshot(dir)
    const result = await init(dir, ["--install", "--ci", "github"], fakeRunner(7).run)
    expect(result.code).toBe(1)
    expect(result.err).toBe(
      "repo-contract init failed: pnpm exited with status 7. Fix its error above, then run `repo-contract init --install --ci github` again.\n" +
        "Run `repo-contract doctor --setup` to list every setup problem and the command that fixes it.\n",
    )
    expect(snapshot(dir)).toStrictEqual(before)
  })

  it("never calls the runner without --install", async () => {
    const { calls, run } = fakeRunner()
    await init(project({ name: "p" }), ["--preset", "basic"], run)
    expect(calls).toEqual([])
  })
})

describe("init --ci", () => {
  it("writes the GitHub workflow with pins from examples/ci/contract.yml, and runs the contract", async () => {
    const dir = project({ name: "p" }, { "pnpm-lock.yaml": "" })
    const result = await init(dir, ["--ci", "github"])
    const text = readFileSync(path.join(dir, ".github/workflows/contract.yml"), "utf8")
    expect(text).toBe(buildGithubWorkflow("pnpm", "pnpm run contract"))
    expect(result.out).toContain("  ✓ .github/workflows/contract.yml")
  })

  it("writes no workflow by default or with none", async () => {
    const dir = project({ name: "p" })
    await init(dir, ["--ci", "none"])
    await init(dir, [])
    expect(existsSync(path.join(dir, ".github"))).toBe(false)
  })

  it("never overwrites an existing workflow, and says so", async () => {
    const dir = project({ name: "p" }, { ".github/workflows/contract.yml": "mine\n" })
    const result = await init(dir, ["--ci", "github"])
    expect(readFileSync(path.join(dir, ".github/workflows/contract.yml"), "utf8")).toBe("mine\n")
    expect(result.out).toContain("  - .github/workflows/contract.yml (already exists)")
  })

  it("refuses a .github that is a file, writing nothing", async () => {
    const dir = project({ name: "p" }, { ".github": "file" })
    const result = await init(dir, ["--ci", "github"])
    expect(result.code).toBe(1)
    expect(result.err).toContain("is not a directory")
    expect(existsSync(path.join(dir, "repo-contract.config.mts"))).toBe(false)
  })
})

describe("workflow templates", () => {
  const example = readFileSync(
    path.join(path.dirname(new URL(import.meta.url).pathname), "../../../examples/ci/contract.yml"),
    "utf8",
  )
  const ownCi = readFileSync(
    path.join(path.dirname(new URL(import.meta.url).pathname), "../../../.github/workflows/ci.yml"),
    "utf8",
  )
  const pins = (text: string) =>
    [...text.matchAll(/uses: (\S+@[0-9a-f]{40} # v\S+)/g)].map((m) => m[1])

  it.each(["npm", "pnpm", "yarn"] as const)(
    "pins only actions the example or this repository's CI pins (%s)",
    (manager) => {
      const used = pins(buildGithubWorkflow(manager, "x"))
      expect(used).toHaveLength(3)
      for (const pin of used) expect([...pins(example), ...pins(ownCi)]).toContain(pin)
    },
  )

  it("writes the step summary and uploads SARIF, but not from a fork's pull request", () => {
    const text = buildGithubWorkflow("npm", "npm run contract")
    expect(text).toContain(
      '      - run: npm run contract -- --format=sarif --output=contract.sarif --summary="$GITHUB_STEP_SUMMARY"\n',
    )
    expect(text).toContain("      security-events: write\n")
    expect(text).toContain("github.event.pull_request.head.repo.full_name == github.repository")
    expect(text).toContain("          sarif_file: contract.sarif\n")
  })

  it.each([
    ["npm", ["npm ci"]],
    ["pnpm", ["corepack enable", "pnpm install --frozen-lockfile"]],
    ["yarn", ["corepack enable", "yarn install --immutable"]],
  ] as const)("installs with %s from its lockfile, then runs the contract", (manager, install) => {
    const github = buildGithubWorkflow(manager, "RUN").split("\n")
    for (const line of expectNonEmpty(install, "install")) {
      expect(github).toContain(`      - run: ${line}`)
    }
    expect(github).toContain(
      '      - run: RUN -- --format=sarif --output=contract.sarif --summary="$GITHUB_STEP_SUMMARY"',
    )
  })

  it("caches only npm, and fetches the whole history", () => {
    expect(buildGithubWorkflow("npm", "x")).toContain("          cache: npm\n")
    expect(buildGithubWorkflow("pnpm", "x")).not.toContain("cache:")
    expect(buildGithubWorkflow("pnpm", "x")).toContain("          node-version: 24.x\n      - run:")
    expect(buildGithubWorkflow("npm", "x")).toContain("fetch-depth: 0")
  })

  it("says it was generated", () => {
    expect(buildGithubWorkflow("npm", "x")).toMatch(/^# Generated by repo-contract init\./)
  })
})

describe("tool configs", () => {
  it("writes a config for each tool the tier runs, and none for a tool it does not", async () => {
    const dir = project({ name: "p", devDependencies: { tsx: "1" } })
    await init(dir, ["--preset", "basic"])
    for (const file of [
      ".prettierrc.json",
      "tsconfig.json",
      "eslint.config.mjs",
      "vitest.config.ts",
      ".secretlintrc.json",
    ]) {
      expect(existsSync(path.join(dir, file))).toBe(true)
    }
    expect(existsSync(path.join(dir, "knip.json"))).toBe(false)
    await init(project({ name: "q", devDependencies: { tsx: "1" } }), ["--preset", "app"])
  })

  it("adds knip.json from the app tier up", async () => {
    const dir = project({ name: "p", devDependencies: { tsx: "1" } })
    await init(dir, ["--preset", "app"])
    expect(existsSync(path.join(dir, "knip.json"))).toBe(true)
  })

  it("scaffolds a config for each detected tool in a flat init", async () => {
    const dir = project({ name: "p", devDependencies: { tsx: "1", vitest: "1", knip: "1" } })
    await init(dir, [])
    expect(existsSync(path.join(dir, "vitest.config.ts"))).toBe(true)
    expect(existsSync(path.join(dir, "knip.json"))).toBe(true)
    expect(existsSync(path.join(dir, "tsconfig.json"))).toBe(false)
  })

  it("never overwrites a config, or writes beside one under another name", async () => {
    const dir = project(
      { name: "p", devDependencies: { tsx: "1" } },
      {
        "tsconfig.json": "mine",
        "eslint.config.js": "mine",
        "vite.config.ts": "mine",
        ".prettierrc": "mine",
      },
    )
    const result = await init(dir, ["--preset", "basic"])
    expect(readFileSync(path.join(dir, "tsconfig.json"), "utf8")).toBe("mine")
    expect(existsSync(path.join(dir, "eslint.config.mjs"))).toBe(false)
    expect(existsSync(path.join(dir, "vitest.config.ts"))).toBe(false)
    expect(existsSync(path.join(dir, ".prettierrc.json"))).toBe(false)
    expect(result.out).toContain("  - tsconfig.json (already exists)")
    expect(result.out).toContain("  - eslint.config.js (already exists)")
    expect(result.out).toContain("  - vite.config.ts (already exists)")
  })

  it("does not install what a kept config would import", async () => {
    const dir = project(
      { name: "p" },
      { "tsconfig.json": "{}", "eslint.config.js": "", ".secretlintrc": "{}" },
    )
    const { calls, run } = fakeRunner()
    await init(dir, ["--install"], run)
    const specs = calls[0]?.args ?? []
    expect(specs.some((spec) => spec.startsWith("@types/node@"))).toBe(false)
    expect(specs.some((spec) => spec.startsWith("typescript-eslint@"))).toBe(false)
    expect(specs.some((spec) => spec.startsWith("@secretlint/"))).toBe(false)
  })

  it.each(
    TOOL_CONFIGS.filter(({ file }) => file !== ".prettierrc.json" && file !== ".secretlintrc.json"),
  )("$file says repo-contract init generated it and that it may be edited", ({ content }) => {
    expect(content).toContain(
      "Generated by repo-contract init. This file is yours: edit it freely.",
    )
  })

  it("writes every file so the Prettier config it writes finds nothing to change", async () => {
    const dir = project({ name: "p", devDependencies: { tsx: "1" } })
    await init(dir, ["--preset", "strict", "--ci", "github", "--agents"])
    const config = JSON.parse(readFileSync(path.join(dir, ".prettierrc.json"), "utf8")) as object
    const files = Object.keys(snapshot(dir))
    expect(files).toContain("scripts/contract.mjs")
    // A file with no parser is one Prettier skips, as it skips any file it cannot format. The list
    // of those is asserted, so a generated file never goes unchecked by being skipped.
    const unformattable: string[] = []
    for (const file of files) {
      const filepath = path.join(dir, file)
      const { inferredParser } = await prettier.getFileInfo(filepath)
      if (inferredParser === null) {
        unformattable.push(file)
        continue
      }
      const text = readFileSync(filepath, "utf8")
      expect(await prettier.format(text, { ...config, filepath }), file).toBe(text)
    }
    expect(unformattable).toEqual([".prettierignore"])
  })

  it("writes a .prettierignore that keeps the tools' reports out of Prettier", async () => {
    const dir = project({ name: "p", devDependencies: { tsx: "1" } })
    await init(dir, ["--preset", "basic"])
    expect(readFileSync(path.join(dir, ".prettierignore"), "utf8").split("\n")).toContain(
      "reports/",
    )
  })

  it("writes a runner that creates reports/ before the run", () => {
    expect(CONTRACT_RUNNER_TEMPLATE).toContain('mkdirSync("reports", { recursive: true })')
    expect(CONTRACT_RUNNER_TEMPLATE.indexOf("mkdirSync(")).toBeLessThan(
      CONTRACT_RUNNER_TEMPLATE.indexOf("await runRepoContract("),
    )
  })

  it("generates strict TypeScript and the recommended typescript-eslint rules", () => {
    const get = (file: string) => TOOL_CONFIGS.find((config) => config.file === file)?.content ?? ""
    expect(get("tsconfig.json")).toContain('"strict": true')
    expect(get("eslint.config.mjs")).toContain("tseslint.configs.recommended")
    expect(get("vitest.config.ts")).toContain("passWithNoTests: true")
    expect(JSON.parse(get(".prettierrc.json"))).toEqual({ semi: false })
    const secretlint = JSON.parse(get(".secretlintrc.json")) as { rules: { id: string }[] }
    expect(secretlint.rules[0]?.id).toBe("@secretlint/secretlint-rule-preset-recommend")
  })
})

describe("the next-steps block", () => {
  it.each([
    [undefined, "npm run contract"],
    ["pnpm-lock.yaml", "pnpm run contract"],
    ["yarn.lock", "yarn run contract"],
    ["bun.lock", "npm run contract"],
  ])("ends with the run command, explain and the tiers anchor (lockfile %s)", async (lock, run) => {
    const dir = project(
      { name: "p", devDependencies: { tsx: "1" } },
      lock === undefined ? {} : { [lock]: "" },
    )
    const result = await init(dir, [])
    expect(
      result.out.endsWith(
        [
          "Next:",
          `  ${run}`,
          "  npx repo-contract explain",
          "  https://github.com/MaverickCER/repo-contract/blob/main/GUIDE.md#tiers",
          "",
        ].join("\n"),
      ),
    ).toBe(true)
    expect(TIERS_GUIDE).toBe(
      "https://github.com/MaverickCER/repo-contract/blob/main/GUIDE.md#tiers",
    )
  })

  it("puts the tsx step first when tsx is missing", async () => {
    const result = await init(project({ name: "p" }), ["--preset", "basic"])
    expect(result.out.slice(result.out.indexOf("Next:"))).toBe(
      [
        "Next:",
        "  npm install --save-dev tsx",
        "  npx repo-contract init --preset basic",
        "  npm run contract",
        "  npx repo-contract explain",
        "  https://github.com/MaverickCER/repo-contract/blob/main/GUIDE.md#tiers",
        "",
      ].join("\n"),
    )
  })
})

const BUN_NOTICE =
  "repo-contract init: found bun.lock, but Bun is not a supported package manager, so init uses npm. To use pnpm or " +
  "Yarn instead, run `pnpm install` or `yarn install` first so its lockfile exists, then run init again.\n"

describe("init with a lockfile from an unsupported package manager", () => {
  it.each(["bun.lock", "bun.lockb"])(
    "says once that %s is not supported and that it uses npm, then installs with npm",
    async (lock) => {
      const runner = fakeRunner()
      const dir = project({ name: "p" }, { [lock]: "" })
      const result = await init(dir, ["--install"], runner.run)
      expect(result.code).toBe(0)
      expect(result.err).toBe(BUN_NOTICE.replace("bun.lock", lock))
      expect(runner.calls[0]?.command).toBe("npm")
    },
  )

  it("says it in a dry run too, and still writes nothing", async () => {
    const dir = project({ name: "p" }, { "bun.lock": "" })
    const result = await init(dir, ["--dry-run"])
    expect(result.err).toBe(BUN_NOTICE)
    expect(existsSync(path.join(dir, "repo-contract.config.mts"))).toBe(false)
  })

  it.each(["package-lock.json", "pnpm-lock.yaml", "yarn.lock"])(
    "says nothing when %s is there too, since that lockfile decides",
    async (lock) => {
      const dir = project({ name: "p" }, { "bun.lock": "", [lock]: "" })
      const result = await init(dir, [])
      expect(result.code).toBe(0)
      expect(result.err).toBe("")
    },
  )
})

describe("init --agents", () => {
  it.each([
    [undefined, "npm run contract"],
    ["pnpm-lock.yaml", "pnpm run contract"],
    ["yarn.lock", "yarn run contract"],
    ["bun.lock", "npm run contract"],
  ])("writes AGENTS.md with the run command for the lockfile (%s)", async (lock, run) => {
    const dir = project({ name: "p" }, lock === undefined ? {} : { [lock]: "" })
    const result = await init(dir, ["--agents"])
    expect(result.code).toBe(0)
    const text = readFileSync(path.join(dir, "AGENTS.md"), "utf8")
    expect(text).toBe(buildAgentsFile(run))
    expect(text).toContain(`${run} -- --format=json --output=${AGENTS_REPORT}`)
    expect(result.out).toContain("  ✓ AGENTS.md")
  })

  it("writes no AGENTS.md without the flag", async () => {
    const dir = project({ name: "p" })
    await init(dir, [])
    expect(existsSync(path.join(dir, "AGENTS.md"))).toBe(false)
  })

  it("keeps an existing AGENTS.md byte for byte and points at the section to add", async () => {
    const dir = project({ name: "p" }, { "AGENTS.md": "# Ours\n" })
    const result = await init(dir, ["--agents"])
    expect(readFileSync(path.join(dir, "AGENTS.md"), "utf8")).toBe("# Ours\n")
    expect(result.out).toContain(
      `  - AGENTS.md (already exists; add the section in ${AGENTS_GUIDE})`,
    )
  })

  it("lists AGENTS.md under --dry-run and writes nothing", async () => {
    const dir = project({ name: "p" })
    const before = snapshot(dir)
    const result = await init(dir, ["--agents", "--dry-run"])
    expect(result.out).toContain("AGENTS.md")
    expect(snapshot(dir)).toStrictEqual(before)
  })

  it("matches the copy GUIDE.md shows, and the Guide anchor exists", () => {
    const guide = readFileSync(new URL("../../../GUIDE.md", import.meta.url), "utf8")
    expect(guide).toContain(`\`\`\`\`md\n${buildAgentsFile("npm run contract")}\`\`\`\`\n`)
    expect(guide).toContain("### `AGENTS.md` for coding agents\n")
    expect(AGENTS_GUIDE.endsWith("#agentsmd-for-coding-agents")).toBe(true)
  })
})
