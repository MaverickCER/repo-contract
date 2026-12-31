import { spawnSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  createConsumerFixture,
  getIsRuntimeAvailable,
  removeConsumerFixture,
} from "../helpers/pack-consumer.js"
import { requireBuilt } from "../helpers/dist-built.js"

/**
 * Deno counterpart to consumer-install.test.ts: see specs/execution.md#runtimes and
 * specs/capabilities.md.
 * Proves the packed tarball resolves and runs under Deno's permission model. It covers both entry
 * points and the `./presets` subpath export. Resolution uses Deno's "bring your own node_modules"
 * support. No import map or npm: specifier is needed, because the consumer fixture has a
 * package.json and node_modules from an `npm install`.
 *
 * The permissions are the set a real `deno run` asked for. `--allow-read` reads the installed package,
 * `--allow-run` spawns each check's process with the `node:child_process.spawn` the script supplies
 * (specs/capabilities.md), and `--allow-env` serves Deno's node:child_process shim, which resolves
 * the command on PATH. No `--allow-sys` is granted, on purpose: without it the library leaves memory out of the
 * default concurrency and runs one check per core, so the suite proves no sys grant is needed. A permission
 * error names the exact missing flag, so re-verify against a real failure if
 * this set ever needs tightening. The suite never skips: a missing `deno` or a missing build fails it. It runs only in its own config,
 * vitest.runtimes.config.ts (`npm run test:runtimes`), which CI's `runtime-compat` job runs after installing
 * Deno; the local gate does not run it (test/unit/ci/ci-gate-parity.test.ts names it CI-only).
 */
const denoAvailable = getIsRuntimeAvailable("deno")
const DENO_PERMISSIONS = ["--allow-read", "--allow-run", "--allow-env"]

describe("consumer install (packed tarball) via Deno", () => {
  requireBuilt(["index.js"])

  it("finds Deno on PATH", () => {
    expect(
      denoAvailable,
      "`deno --version` failed: install Deno (https://deno.com) to run npm run test:runtimes",
    ).toBe(true)
  })

  let consumerDir: string

  beforeAll(() => {
    ;({ consumerDir } = createConsumerFixture("repo-contract-consumer-deno-"))
  }, 120_000)

  afterAll(() => {
    removeConsumerFixture(consumerDir)
  })

  it("imports defineRepoContract and runRepoContract from the installed package", () => {
    const script = `
      import { defineRepoContract, runRepoContract } from "repo-contract";
      import { spawn } from "node:child_process";

      const config = defineRepoContract({
        checks: {
          // Deno's own binary as the spawned command: universally exits 0, unlike "node -e" style
          // eval flags, which aren't a cross-runtime-portable assumption.
          ok: {
            run: [process.execPath, "--version"],
            policy: ({ result }) =>
              result.exitCode === 0
                ? { outcome: "pass", rationale: "exited 0" }
                : { outcome: "fail", rationale: "expected exit code 0" },
          },
        },
        spawn,
        env: process.env,
      });

      const { evidence, verdict } = await runRepoContract(config);

      if (evidence.version !== 1) throw new Error("evidence.version mismatch");
      if (verdict.version !== 2) throw new Error("verdict.version mismatch");
      if (verdict.passed !== true) throw new Error("expected verdict.passed to be true");
      if (evidence.checks.ok.exitCode !== 0) throw new Error("expected exitCode 0");
      if (verdict.checks.ok.outcome !== "pass") throw new Error("expected check to pass");

      console.log("DENO_CONSUMER_ESM_OK");
    `
    writeFileSync(path.join(consumerDir, "run.mjs"), script)

    const result = spawnSync("deno", ["run", ...DENO_PERMISSIONS, "run.mjs"], {
      cwd: consumerDir,
      encoding: "utf8",
    })

    expect(result.stderr).toBe("")
    expect(result.stdout).toContain("DENO_CONSUMER_ESM_OK")
    expect(result.status).toBe(0)
  }, 20_000)

  it("requires defineRepoContract and runRepoContract via CommonJS (dist/index.cjs)", () => {
    const script = `
      const { defineRepoContract, runRepoContract } = require("repo-contract");
      const { spawn } = require("node:child_process");

      const config = defineRepoContract({
        checks: {
          ok: {
            run: [process.execPath, "--version"],
            policy: ({ result }) =>
              result.exitCode === 0
                ? { outcome: "pass", rationale: "exited 0" }
                : { outcome: "fail", rationale: "expected exit code 0" },
          },
        },
        spawn,
        env: process.env,
      });

      runRepoContract(config).then(({ evidence, verdict }) => {
        if (evidence.version !== 1) throw new Error("evidence.version mismatch");
        if (verdict.version !== 2) throw new Error("verdict.version mismatch");
        if (verdict.passed !== true) throw new Error("expected verdict.passed to be true");
        if (evidence.checks.ok.exitCode !== 0) throw new Error("expected exitCode 0");
        if (verdict.checks.ok.outcome !== "pass") throw new Error("expected check to pass");

        console.log("DENO_CONSUMER_CJS_OK");
      });
    `
    writeFileSync(path.join(consumerDir, "run.cjs"), script)

    const result = spawnSync("deno", ["run", ...DENO_PERMISSIONS, "run.cjs"], {
      cwd: consumerDir,
      encoding: "utf8",
    })

    expect(result.stderr).toBe("")
    expect(result.stdout).toContain("DENO_CONSUMER_CJS_OK")
    expect(result.status).toBe(0)
  }, 20_000)

  it("resolves the ./presets export and runs a real check built from a preset", () => {
    const script = `
      import { defineRepoContract, runRepoContract } from "repo-contract";
      import { createFormatCheck } from "repo-contract/presets";
      import { spawn } from "node:child_process";

      const config = defineRepoContract({
        checks: {
          ok: {
            ...createFormatCheck(),
            run: [process.execPath, "--version"],
          },
        },
        spawn,
        env: process.env,
      });

      const { verdict } = await runRepoContract(config);

      if (verdict.passed !== true) throw new Error("expected verdict.passed to be true");
      if (verdict.checks.ok.outcome !== "pass") throw new Error("expected check to pass");

      console.log("DENO_CONSUMER_PRESETS_OK");
    `
    writeFileSync(path.join(consumerDir, "run-presets.mjs"), script)

    const result = spawnSync("deno", ["run", ...DENO_PERMISSIONS, "run-presets.mjs"], {
      cwd: consumerDir,
      encoding: "utf8",
    })

    expect(result.stderr).toBe("")
    expect(result.stdout).toContain("DENO_CONSUMER_PRESETS_OK")
    expect(result.status).toBe(0)
  }, 20_000)

  it("resolves the ./helpers, ./affected and ./metrics exports and runs their pure entry points", () => {
    const script = `
      import { hashRequirementFields } from "repo-contract/helpers";
      import { parseScopeArgs, resolveScope } from "repo-contract/affected";
      import { createRunRecord, serializeRunRecord } from "repo-contract/metrics";

      const digest = hashRequirementFields({ justification: "x" }, ["justification"], (r, f) => String(r[f]));
      if (typeof digest !== "string" || digest.length === 0) throw new Error("hashRequirementFields returned no digest");
      const parsed = parseScopeArgs(["--scope", "affected"]);
      if (!parsed.ok || parsed.scope !== "affected") throw new Error("parseScopeArgs did not parse --scope affected");
      const decision = resolveScope({ requested: "full", env: {} });
      if (decision.scope !== "full") throw new Error("resolveScope ignored an explicit full request");
      const line = serializeRunRecord(createRunRecord({ startedAt: new Date(0).toISOString(), durationMs: 1, scope: "full", checks: [] }));
      if (!line.endsWith("\\n") || !JSON.parse(line).schemaVersion) throw new Error("createRunRecord/serializeRunRecord did not round-trip");

      console.log("DENO_CONSUMER_BARRELS_OK");
      `
    writeFileSync(path.join(consumerDir, "run-barrels.mjs"), script)

    const result = spawnSync("deno", ["run", ...DENO_PERMISSIONS, "run-barrels.mjs"], {
      cwd: consumerDir,
      encoding: "utf8",
    })

    expect(result.stderr).toBe("")
    expect(result.stdout).toContain("DENO_CONSUMER_BARRELS_OK")
    expect(result.status).toBe(0)
  }, 20_000)

  it("runs the installed CLI's --version and --help under Deno", () => {
    const installed = path.join(consumerDir, "node_modules", "repo-contract")
    const bin = path.join(installed, "bin", "repo-contract.mjs")
    const { version } = JSON.parse(readFileSync(path.join(installed, "package.json"), "utf8")) as {
      version: string
    }
    const run = (flag: string) =>
      spawnSync("deno", ["run", ...DENO_PERMISSIONS, bin, flag], {
        cwd: consumerDir,
        encoding: "utf8",
      })
    const shown = run("--version")
    expect([shown.status, shown.stdout.trim(), shown.stderr]).toEqual([0, version, ""])
    const help = run("--help")
    expect(help.status).toBe(0)
    expect(help.stdout).toMatch(/^Usage: repo-contract <command> \[options\]/)
  }, 20_000)
})
