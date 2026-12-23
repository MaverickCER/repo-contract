import path from "node:path"
import { fileURLToPath } from "node:url"
import { ESLint } from "eslint"
import regexp from "eslint-plugin-regexp"
import { parser } from "typescript-eslint"
import { describe, expect, it } from "vitest"

// ASVS 5.0 1.3.12: no pattern the package ships may backtrack super-linearly. The rule analyses each
// regex literal and each `new RegExp("...")` with a constant source. The lint config bans any other
// `new RegExp` (security/detect-non-literal-regexp), so the scan sees every pattern.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..")
const RULE = "regexp/no-super-linear-backtracking"

function linter(): ESLint {
  return new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ["**/*.ts", "**/*.mjs", "**/*.js"],
        languageOptions: { parser },
        plugins: { regexp },
        rules: { [RULE]: "error" },
      },
    ],
  })
}

describe("regular expressions and backtracking", () => {
  it("finds no pattern in the library or the CLI that can backtrack super-linearly", async () => {
    const results = await linter().lintFiles(["src/**/*.ts", "bin/**/*.mjs"])
    const found = results.flatMap((result) =>
      result.messages
        .filter((message) => message.ruleId === RULE)
        .map(
          (message) =>
            `${path.relative(root, result.filePath)}:${String(message.line)} ${message.message}`,
        ),
    )
    expect(results.filter((result) => result.filePath.endsWith(".mjs")).length).toBeGreaterThan(10)
    expect(results.length).toBeGreaterThan(100)
    expect(found).toEqual([])
  })

  it("flags a pattern that backtracks exponentially, so a clean result means something", async () => {
    const [result] = await linter().lintText("export const bad = /^(a+)+$/\n", {
      filePath: "control.ts",
    })
    expect(result?.messages.map((message) => message.ruleId)).toContain(RULE)
  })
})
