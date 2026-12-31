import { sync as spawnSync } from "cross-spawn"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { runNpm } from "../../scripts/npm-pack.mjs"
import { createConsumerFixture, removeConsumerFixture } from "../helpers/pack-consumer.js"
import { requireBuilt } from "../helpers/dist-built.js"

/**
 * Release-acceptance test for `repo-contract init` (see
 * specs/surface.md#init): proves the scaffolding command works against the real published `bin` entry from a
 * genuine packed install, not just against bin/*.mjs run from repository-local paths.
 *
 * The state-permutation cases below don't need their own npm install. `init` only reads and
 * writes files in its cwd. It writes the import specifiers a consumer would hand-write but never
 * resolves or executes "repo-contract" itself. So these cases invoke the one packed `bin` from the
 * single shared install below, against disposable scratch directories.
 */
/** The environment without GITHUB_ACTIONS, so a run prints in CI what it prints in a terminal. */
const PLAIN_ENV = { ...process.env, GITHUB_ACTIONS: undefined }

/**
 * Follows GUIDE.md "Supplying spawn and env" for Windows, where Node starts no `.cmd` shim: installs cross-spawn and
 * passes it in the generated config in place of Node's own `spawn`.
 * @param dir - The project `init` wrote to.
 */
function useCrossSpawn(dir: string): void {
  const installed = runNpm(["install", "--save-dev", "cross-spawn@8"], { cwd: dir })
  expect(installed.status, installed.stderr ?? "").toBe(0)
  const file = path.join(dir, "repo-contract.config.mts")
  const generated = readFileSync(file, "utf8")
  const config = generated
    .replace(
      'import { spawn } from "node:child_process"',
      'import { spawn as crossSpawn, spawnSync as crossSpawnSync } from "cross-spawn"',
    )
    .replace("\n  spawn,\n", "\n  spawn: crossSpawn,\n  killProcessTree: crossSpawnSync,\n")
  expect(config).not.toContain("node:child_process")
  expect(config).toContain("spawn: crossSpawn,")
  writeFileSync(file, config)
}

/** GUIDE.md's step for this system between `init` and the first run. macOS and Linux run what `init` wrote as it is. */
const applySpawnStep = process.platform === "win32" ? useCrossSpawn : (): void => undefined

describe("consumer init (packed tarball)", () => {
  requireBuilt(["index.js"])
  let consumerDir: string
  let binPath: string

  beforeAll(() => {
    ;({ consumerDir } = createConsumerFixture("repo-contract-consumer-init-"))
    binPath = path.join(
      consumerDir,
      "node_modules",
      ".bin",
      process.platform === "win32" ? "repo-contract.cmd" : "repo-contract",
    )
  }, 120_000)

  afterAll(() => {
    removeConsumerFixture(consumerDir)
  })

  function runInit(cwd: string, args: string[] = ["init"]) {
    return spawnSync(binPath, args, { cwd, encoding: "utf8", env: PLAIN_ENV })
  }

  function scratchDir(prefix: string): string {
    return mkdtempSync(path.join(tmpdir(), prefix))
  }

  function readScripts(packageJsonPath: string): Record<string, string> {
    const parsed = JSON.parse(readFileSync(packageJsonPath, "utf8")) as {
      scripts?: Record<string, string>
    }
    return parsed.scripts ?? {}
  }

  it("scaffolds a real contract from a genuine packed install, detecting declared devDependencies", () => {
    writeFileSync(
      path.join(consumerDir, "package.json"),
      JSON.stringify(
        {
          name: "repo-contract-consumer-fixture",
          version: "0.0.0",
          type: "module",
          devDependencies: { typescript: "^5.0.0", tsx: "^4.0.0" },
        },
        null,
        2,
      ),
    )

    const result = runInit(consumerDir)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain("Created:")
    expect(result.stdout).toContain("✓ typecheck")
    expect(result.stdout).toContain("✓ securityDeps")
    expect(result.stdout).toContain("✓ bundledDependencies")
    expect(result.stdout).toContain("npm run contract")

    const config = readFileSync(path.join(consumerDir, "repo-contract.config.mts"), "utf8")
    expect(config).toContain(
      'import { createTypecheckCheck, createBundledDependenciesCheck, createSecurityDepsCheck } from "repo-contract/presets"',
    )
    expect(config).toContain(
      [
        "    typecheck: createTypecheckCheck(),",
        "    bundledDependencies: createBundledDependenciesCheck(),",
        "    securityDeps: createSecurityDepsCheck(),",
      ].join("\n"),
    )

    const runner = readFileSync(path.join(consumerDir, "scripts", "contract.mjs"), "utf8")
    expect(runner).toContain("runRepoContract")

    expect(readScripts(path.join(consumerDir, "package.json")).contract).toBe(
      "tsx scripts/contract.mjs",
    )
  }, 60_000)

  it('actually runs the generated contract end to end, without package.json\'s "type" field set: the exact scenario that regresses the CJS/ESM default-export interop bug', () => {
    // A dedicated fixture, not the shared consumerDir above: this test installs devDependencies
    // (tsc, tsx) for a full run. The shared fixture's repo-contract was installed with --no-save,
    // so package.json does not declare it and no lockfile anchors it. Any further `npm install`
    // there (even a targeted --no-save one) risks npm pruning it as extraneous. That would break
    // every other test that reuses the shared fixture. A fresh, disposable fixture avoids this.
    const { consumerDir: dir, tarballPath } = createConsumerFixture(
      "repo-contract-consumer-init-interop-",
    )
    try {
      writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify(
          {
            name: "interop-fixture",
            version: "0.0.0",
            // Deliberately no "type": "module"; npm init's default output doesn't set it
            // either. repo-contract.config.mts (not .ts) works without it. See
            // specs/surface.md#init.
            devDependencies: { typescript: "^5.0.0", tsx: "^4.0.0" },
          },
          null,
          2,
        ),
      )

      // Re-installs repo-contract's tarball alongside typescript/tsx in one command. Without a
      // lockfile, even a `--no-save` install of *specific* packages runs a full reconciliation.
      // That pass prunes anything in node_modules not reachable from what is being installed.
      // It would otherwise remove createConsumerFixture's unanchored `--no-save` install of
      // repo-contract.
      const installResult = runNpm(["install", tarballPath, "typescript", "tsx", "--no-save"], {
        cwd: dir,
      })
      expect(installResult.status).toBe(0)

      const initResult = runInit(dir)
      expect(initResult.status).toBe(0)

      // Beyond type-level validity: actually RUN the generated contract. The interop bug this
      // regresses against (config.checks silently becoming undefined) only manifests at
      // runtime: a typecheck pass alone never catches it, which is exactly how the original
      // bug shipped undetected in the first place. This does not assert a specific outcome per
      // check or an overall exit code. This scratch fixture has no tsconfig.json and no lockfile,
      // so `typecheck`/`securityDeps` may PASS or FAIL depending on the environment. What matters
      // is that each produces a well-formed `[PASS]`/`[FAIL]` line with a rationale. The original
      // bug crashed instead, with an uncaught ERR_MODULE_NOT_FOUND or
      // InvalidRepoContractConfigError stack trace (asserted against below).
      const runResult = runNpm(["run", "contract"], { cwd: dir, env: PLAIN_ENV })
      expect(runResult.stderr).not.toContain("InvalidRepoContractConfigError")
      expect(runResult.stderr).not.toContain("Cannot find package")
      expect(runResult.stdout).toMatch(/\[(PASS|FAIL)\] typecheck:/)
      expect(runResult.stdout).toMatch(/\[(PASS|FAIL)\] securityDeps:/)
      expect(runResult.stdout).toContain("[PASS] bundledDependencies:")
    } finally {
      removeConsumerFixture(dir)
    }
  }, 120_000)

  // Measured 2026-12-24 at load average 25: install 27 s, init --install 103 s, each contract run
  // 15 s, about 160 s in all; the timeout is three times that.
  it("passes every basic check, twice, after init --preset basic --install in a project with one test", () => {
    const { consumerDir: dir, tarballPath } = createConsumerFixture(
      "repo-contract-consumer-init-basic-",
    )
    try {
      writeFileSync(
        path.join(dir, "package.json"),
        `${JSON.stringify({ name: "basic-fixture", version: "0.0.0", private: true }, null, 2)}\n`,
      )
      mkdirSync(path.join(dir, "src"))
      mkdirSync(path.join(dir, "test"))
      writeFileSync(
        path.join(dir, "src", "add.ts"),
        "export function add(a: number, b: number): number {\n  return a + b\n}\n",
      )
      writeFileSync(
        path.join(dir, "test", "add.test.ts"),
        'import { expect, it } from "vitest"\nimport { add } from "../src/add.js"\n\nit("adds", () => {\n  expect(add(1, 2)).toBe(3)\n})\n',
      )
      const installed = runNpm(["install", "--save-dev", tarballPath, "tsx"], { cwd: dir })
      expect(installed.status).toBe(0)
      const init = runInit(dir, ["init", "--preset", "basic", "--install"])
      expect(init.status, init.stderr).toBe(0)
      applySpawnStep(dir)
      // The second run finds reports/ and its files from the first: Prettier must still skip them.
      for (const attempt of [1, 2]) {
        const run = runNpm(["run", "contract"], { cwd: dir, env: PLAIN_ENV })
        const stdout = run.stdout ?? ""
        const lines = stdout.split("\n").filter((line) => line.startsWith("["))
        expect(lines, `run ${String(attempt)}:\n${stdout}`).toEqual([
          expect.stringMatching(/^\[PASS\] Format:/),
          expect.stringMatching(/^\[PASS\] Lint:/),
          expect.stringMatching(/^\[PASS\] Typecheck:/),
          expect.stringMatching(/^\[PASS\] Tests:/),
          expect.stringMatching(/^\[PASS\] SecuritySecrets:/),
          expect.stringMatching(/^\[PASS\] SecurityDeps:/),
        ])
        expect(run.status).toBe(0)
      }
    } finally {
      removeConsumerFixture(dir)
    }
  }, 480_000)

  it("is a clean no-op on a second run once everything is already in place", () => {
    const before = {
      config: readFileSync(path.join(consumerDir, "repo-contract.config.mts"), "utf8"),
      runner: readFileSync(path.join(consumerDir, "scripts", "contract.mjs"), "utf8"),
      packageJson: readFileSync(path.join(consumerDir, "package.json"), "utf8"),
    }

    const result = runInit(consumerDir)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain("Skipped:")
    expect(result.stdout).toContain("repo-contract.config.mts (already exists)")
    expect(result.stdout).toContain("already set to this value")

    expect(readFileSync(path.join(consumerDir, "repo-contract.config.mts"), "utf8")).toBe(
      before.config,
    )
    expect(readFileSync(path.join(consumerDir, "scripts", "contract.mjs"), "utf8")).toBe(
      before.runner,
    )
    expect(readFileSync(path.join(consumerDir, "package.json"), "utf8")).toBe(before.packageJson)
  }, 20_000)

  it("produces a valid contract for a private repository with none of the 16 tool-specific dependencies: only securityDeps", () => {
    const dir = scratchDir("repo-contract-init-empty-")
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "empty-repo", private: true }),
    )

    const result = runInit(dir)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain("✓ securityDeps")
    expect(result.stdout).not.toMatch(/✓ (test|lint|typecheck|format|bundledDependencies)\b/)
    expect(result.stdout).toContain(
      "- bundledDependencies (package.json is private, so npm never publishes it)",
    )

    const config = readFileSync(path.join(dir, "repo-contract.config.mts"), "utf8")
    expect(config).toContain("import { createSecurityDepsCheck } from")
    expect(config).toContain("securityDeps: createSecurityDepsCheck(),")

    rmSync(dir, { recursive: true, force: true })
  }, 20_000)

  it("creates scripts.contract when scripts exists without it, leaving other scripts untouched", () => {
    const dir = scratchDir("repo-contract-init-partial-scripts-")
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify(
        { name: "x", devDependencies: { tsx: "^4.0.0" }, scripts: { build: "tsc" } },
        null,
        2,
      ),
    )

    const result = runInit(dir)
    expect(result.status).toBe(0)

    const scripts = readScripts(path.join(dir, "package.json"))
    expect(scripts.build).toBe("tsc")
    expect(scripts.contract).toBe("tsx scripts/contract.mjs")

    rmSync(dir, { recursive: true, force: true })
  }, 20_000)

  it("never overwrites an existing scripts.contract with a different value", () => {
    const dir = scratchDir("repo-contract-init-conflicting-script-")
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "x", scripts: { contract: "node my-own-runner.js" } }, null, 2),
    )

    const result = runInit(dir)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain(
      "already exists with a different value, so it was left untouched",
    )

    expect(readScripts(path.join(dir, "package.json")).contract).toBe("node my-own-runner.js")

    rmSync(dir, { recursive: true, force: true })
  }, 20_000)

  it("skips writing a new scripts.contract when tsx isn't installed, but still scaffolds the config/runner files", () => {
    const dir = scratchDir("repo-contract-init-no-tsx-")
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "x", devDependencies: { typescript: "^5.0.0" } }, null, 2),
    )

    const result = runInit(dir)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('Skipped "scripts.contract"')
    expect(result.stdout).toContain("install tsx")

    expect(readScripts(path.join(dir, "package.json")).contract).toBeUndefined()
    expect(readFileSync(path.join(dir, "repo-contract.config.mts"), "utf8")).toContain("typecheck")

    rmSync(dir, { recursive: true, force: true })
  }, 20_000)

  it("still reports an existing conflicting scripts.contract correctly even when tsx isn't installed", () => {
    const dir = scratchDir("repo-contract-init-conflict-no-tsx-")
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "x", scripts: { contract: "node my-own-runner.js" } }, null, 2),
    )

    const result = runInit(dir)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain(
      "already exists with a different value, so it was left untouched",
    )
    expect(result.stdout).not.toContain("tsx")

    expect(readScripts(path.join(dir, "package.json")).contract).toBe("node my-own-runner.js")

    rmSync(dir, { recursive: true, force: true })
  }, 20_000)

  it("aborts with zero writes when package.json is missing (a preflight failure, not a partial scaffold)", () => {
    const dir = scratchDir("repo-contract-init-no-package-json-")

    const result = runInit(dir)
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain("no package.json found")

    rmSync(dir, { recursive: true, force: true })
  }, 20_000)

  it("doctor --setup names the missing package.json init stops on, and the command that adds it", () => {
    const dir = scratchDir("repo-contract-doctor-setup-")

    const failed = runInit(dir)
    expect(failed.stderr).toContain("Run `repo-contract doctor --setup`")
    const result = spawnSync(binPath, ["doctor", "--setup", "--json"], {
      cwd: dir,
      encoding: "utf8",
    })
    expect(result.status).toBe(0)
    const report = JSON.parse(result.stdout) as {
      mode: string
      findings: { id: string; hint: string }[]
    }
    expect(report.mode).toBe("setup")
    expect(report.findings.map((finding) => finding.id)).toEqual(["package-json-missing"])
    expect(report.findings[0]?.hint).toContain("npm init -y")

    rmSync(dir, { recursive: true, force: true })
  }, 20_000)

  it("run --tier basic runs the tier with no config file, and ends with the init command that keeps it", () => {
    const dir = scratchDir("repo-contract-run-tier-")
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "trial", version: "0.0.0" }),
    )

    const result = spawnSync(binPath, ["run", "--tier", "basic"], {
      cwd: dir,
      encoding: "utf8",
      env: PLAIN_ENV,
    })
    // None of the tier's tools is installed here, so the verdict fails, each check naming its fix.
    expect(result.status).toBe(1)
    for (const check of [
      "Format",
      "Lint",
      "Typecheck",
      "Tests",
      "SecuritySecrets",
      "SecurityDeps",
    ]) {
      expect(result.stdout).toMatch(new RegExp(`^\\[[A-Z]+\\] ${check}: `, "m"))
    }
    expect(result.stderr).toContain(
      "To keep this contract, run `npx repo-contract init --preset basic`.",
    )
    expect(existsSync(path.join(dir, "repo-contract.config.mts"))).toBe(false)

    rmSync(dir, { recursive: true, force: true })
  }, 60_000)

  it("prints usage and exits non-zero for any command other than init", () => {
    const dir = scratchDir("repo-contract-init-bad-command-")
    writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "x" }))

    const result = spawnSync(binPath, ["frobnicate"], {
      cwd: dir,
      encoding: "utf8",
      env: PLAIN_ENV,
    })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain("unknown command 'frobnicate'")
    expect(result.stderr).toContain("repo-contract --help")

    rmSync(dir, { recursive: true, force: true })
  }, 20_000)

  it("performs init with no process-spawning capability available: proves the ambient-capability invariant behaviorally, not just by static scan", () => {
    const dir = scratchDir("repo-contract-init-no-path-")
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "x", devDependencies: { eslint: "^9.0.0" } }),
    )

    // Invoking node directly with the real installed script (rather than through the `bin` shim,
    // which itself needs PATH to resolve its shebang/interpreter) isolates what's under test:
    // whether repo-contract's OWN code ever launches a subprocess. An empty PATH makes any
    // PATH-resolved subprocess launch fail immediately: if `init` ever spawned anything (npm,
    // git, the detected tools themselves), that would surface here as a non-zero exit or a spawn
    // ENOENT, not a silent success.
    const scriptPath = path.join(
      consumerDir,
      "node_modules",
      "repo-contract",
      "bin",
      "repo-contract.mjs",
    )
    const result = spawnSync(process.execPath, [scriptPath, "init"], {
      cwd: dir,
      encoding: "utf8",
      env: { PATH: "" },
    })
    expect(result.status).toBe(0)
    expect(result.stdout).toContain("repo-contract initialized")

    rmSync(dir, { recursive: true, force: true })
  }, 20_000)
})
