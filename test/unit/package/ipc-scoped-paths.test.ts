// internal-package-contract installs as `@maverickcer/internal-package-contract`. A path built from
// segments, `path.join(root, "node_modules", "internal-package-contract", ...)`, names a folder that no
// longer exists, and the script that builds it fails only when it runs: `npm run contract` did, until
// this test. Every tracked script and test is read for that unscoped form.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const SELF = path
  .relative(ROOT, fileURLToPath(import.meta.url))
  .split(path.sep)
  .join("/")
const UNSCOPED =
  /["']node_modules["']\s*,\s*["']internal-package-contract["']|node_modules\/internal-package-contract\b/

const sources = execFileSync(
  "git",
  [
    "ls-files",
    "--cached",
    "--others",
    "--exclude-standard",
    "--",
    "*.ts",
    "*.mts",
    "*.mjs",
    "*.js",
    "*.json",
  ],
  { cwd: ROOT, encoding: "utf8" },
)
  .split("\n")
  // This file is left out: its own comment and test cases spell the unscoped form on purpose.
  .filter(
    (file) =>
      file !== "" &&
      file !== SELF &&
      !file.endsWith("package-lock.json") &&
      !file.startsWith("docs/"),
  )

describe("paths into internal-package-contract", () => {
  it("name its scoped folder, @maverickcer/internal-package-contract, everywhere", () => {
    const unscoped: string[] = []
    for (const file of sources) {
      const lines = readFileSync(path.join(ROOT, file), "utf8").split("\n")
      for (const [index, line] of lines.entries()) {
        if (UNSCOPED.test(line)) unscoped.push(`${file}:${String(index + 1)}`)
      }
    }
    expect(unscoped).toEqual([])
  })

  it("recognizes both forms of the unscoped path", () => {
    expect(UNSCOPED.test('path.join(root, "node_modules", "internal-package-contract", "x")')).toBe(
      true,
    )
    expect(UNSCOPED.test("node node_modules/internal-package-contract/bin/contract.mjs")).toBe(true)
    expect(
      UNSCOPED.test('path.join(root, "node_modules", "@maverickcer", "internal-package-contract")'),
    ).toBe(false)
    expect(UNSCOPED.test("node_modules/@maverickcer/internal-package-contract/bin")).toBe(false)
  })
})
