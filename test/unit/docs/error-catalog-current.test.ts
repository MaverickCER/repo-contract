// docs/errors.md against src/errors.ts, both as committed. These read src/errors.ts as text, so mutation leaves this
// file out (vitest.mutation.config.ts OUTSIDE_SANDBOX_SUITES): Stryker's sandbox holds that file instrumented. The
// renderer's own behaviour is tested in test/unit/scripts/render-error-catalog.test.ts, which mutation runs.
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import * as errors from "../../../src/errors.js"
import { parseErrors, renderErrorCatalog } from "../../../scripts/render-error-catalog.mjs"

const root = fileURLToPath(new URL("../../..", import.meta.url))
const source = readFileSync(path.join(root, "src/errors.ts"), "utf8")

describe("the error catalog", () => {
  it("docs/errors.md is current", () => {
    expect(renderErrorCatalog({ root, check: true })).toEqual({ stale: false })
  })

  it("lists every exported error class, each with a code and a what-to-do text", () => {
    const entries = parseErrors(source)
    const classes = Object.entries(errors).filter(
      ([name, value]) => typeof value === "function" && name !== "RepoContractError",
    )
    expect(entries.map((entry) => entry.name).sort()).toEqual(classes.map(([name]) => name).sort())
    expect(entries.length).toBeGreaterThan(0)
    for (const entry of entries) {
      expect(entry.code).toMatch(/^REPO_CONTRACT_[A-Z_]+$/)
      expect(entry.when.length).toBeGreaterThan(20)
      expect(entry.todo.length).toBeGreaterThan(20)
    }
    expect(new Set(entries.map((entry) => entry.code)).size).toBe(entries.length)
  })
})
