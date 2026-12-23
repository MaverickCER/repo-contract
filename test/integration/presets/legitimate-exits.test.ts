import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, describe, expect, it } from "vitest"
import { defineRepoContract, runRepoContract } from "../../../src/index.js"
import { arethetypeswrong } from "../../../src/presets/arethetypeswrong.js"
import { brokenLinks } from "../../../src/presets/broken-links.js"
import { deadCode } from "../../../src/presets/dead-code.js"
import { duplication } from "../../../src/presets/duplication.js"
import { lint } from "../../../src/presets/lint.js"
import { markdownlint } from "../../../src/presets/markdownlint.js"
import { npmScript } from "../../../src/presets/npm-script.js"
import { securitySecrets } from "../../../src/presets/security-secrets.js"
import type { CheckDefinitionConfig } from "../../../src/types.js"

/**
 * Real tools in throwaway projects: the settings that make each one exit non-zero, or rewrite its
 * report, on a run that passes. A preset that distrusts exit codes must still accept these.
 */
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const root = mkdtempSync(path.join(tmpdir(), "rc-exits-"))
afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(root, "p-"))
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    writeFileSync(path.join(dir, file), text)
  }
  symlinkSync(path.join(repo, "node_modules"), path.join(dir, "node_modules"), "junction")
  mkdirSync(path.join(dir, "reports"), { recursive: true })
  return dir
}

const PATH = `${path.join(repo, "node_modules", ".bin")}${path.delimiter}${process.env.PATH ?? ""}`

/**
 * Runs one check with `cwd: dir` and returns its outcome with the tool's exit code. The policy
 * finds the tool's report through the check's `cwd`, so the test process never changes directory.
 */
async function judge(dir: string, check: CheckDefinitionConfig): Promise<[string, number | null]> {
  const result = await runRepoContract(
    defineRepoContract({ spawn, env: { PATH }, checks: { check: { ...check, cwd: dir } } }),
  )
  const verdict = result.verdict.checks.check
  if (verdict.outcome === "fail") process.stderr.write(`${verdict.rationale}\n`)
  return [verdict.outcome, result.evidence.checks.check.exitCode]
}

describe("a passing run a real tool ends the way it does", () => {
  it("knip exits 1 for a dev dependency the preset exempts", async () => {
    const dir = project({
      "package.json": JSON.stringify({
        name: "x",
        type: "module",
        main: "index.js",
        devDependencies: { prettier: "3.0.0" },
      }),
      "index.js": "export const a = 1\n",
    })
    expect(await judge(dir, deadCode({ exemptUnusedDevDependencies: ["prettier"] }))).toEqual([
      "pass",
      1,
    ])
  }, 120_000)

  it("jscpd exits with its configured code for duplication inside the preset's budget", async () => {
    const block = Array.from(
      { length: 20 },
      (_, i) => `export const v${String(i)} = ${String(i)} + 1`,
    )
    const dir = project({
      "package.json": JSON.stringify({ name: "x" }),
      ".jscpd.json": JSON.stringify({ exitCode: 1, minLines: 3, minTokens: 10 }),
      "src/a.ts": `${block.join("\n")}\n`,
      "src/b.ts": `${block.join("\n")}\n`,
    })
    expect(await judge(dir, duplication({ path: "src", maxPercentage: 100 }))).toEqual(["pass", 1])
  }, 120_000)

  it("npm-script exits 1 for a script the project does not have, which is skipped", async () => {
    const dir = project({ "package.json": JSON.stringify({ name: "x", scripts: {} }) })
    const preset = npmScript({ script: "build", whenMissing: "skip" })
    const run = [
      "node",
      path.join(repo, "bin", "repo-contract.mjs"),
      ...(preset.run as readonly string[]).slice(1),
    ]
    expect(await judge(dir, { ...preset, run })).toEqual(["pass", 1])
  }, 120_000)

  it("eslint exits 1 when a project's own command caps warnings, and the verdict stays warn", async () => {
    const dir = project({
      "package.json": JSON.stringify({ name: "x", type: "module" }),
      "eslint.config.js": 'export default [{ rules: { "no-debugger": "warn" } }]\n',
      "index.js": "debugger\n",
    })
    const preset = lint({ path: "index.js" })
    const run = ["eslint", "index.js", "--format", "json", "--max-warnings", "0"]
    expect(await judge(dir, { ...preset, run })).toEqual(["warn", 1])
  }, 120_000)

  it.each([
    ["markdownlint", markdownlint()],
    ["securitySecrets", securitySecrets],
    ["duplication", duplication({ path: "src" })],
  ])(
    "%s writes a fresh report on a second clean run and passes",
    async (_name, check) => {
      const dir = project({
        "package.json": JSON.stringify({ name: "x" }),
        ".secretlintrc.json": JSON.stringify({
          rules: [{ id: "@secretlint/secretlint-rule-preset-recommend" }],
        }),
        ".secretlintignore": "node_modules\n",
        ".markdownlint-cli2.jsonc": JSON.stringify({
          ignores: ["node_modules/**"],
          outputFormatters: [
            ["markdownlint-cli2-formatter-json", { name: "reports/markdownlint.json" }],
          ],
        }),
        "README.md": "# x\n",
        "src/a.ts": "export const a = 1\n",
      })
      expect(await judge(dir, check)).toEqual(["pass", 0])
      await new Promise((resolve) => setTimeout(resolve, 2500))
      expect(await judge(dir, check)).toEqual(["pass", 0])
    },
    120_000,
  )

  it("linkinator exits 1 for a directory link that exists on disk", async () => {
    const dir = project({
      "package.json": JSON.stringify({ name: "x" }),
      "README.md": "# x\n\n[folder](./src/)\n",
      "src/a.ts": "export const a = 1\n",
    })
    const [outcome, exit] = await judge(dir, brokenLinks({ start: "README.md" }))
    expect([outcome, exit]).toEqual(["pass", 1])
  }, 120_000)

  it("attw exits 1 for a problem in a resolution the preset ignores", async () => {
    const dir = project({
      "package.json": JSON.stringify({
        name: "x",
        version: "1.0.0",
        type: "module",
        exports: { "./sub": { types: "./sub.d.ts", default: "./sub.js" } },
      }),
      "sub.js": "export const a = 1\n",
      "sub.d.ts": "export declare const a: number\n",
    })
    const check = arethetypeswrong({ ignoreResolutions: ["node10", "node16-cjs"] })
    expect(await judge(dir, check)).toEqual(["pass", 1])
  }, 180_000)
})
