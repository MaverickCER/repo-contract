// test/support/pollution-sites.cjs is a tool every package copies byte for byte. It lists each place a test writes to
// a built-in prototype, counts the checks that run while that prototype is polluted, and any write nothing restores.
// This pins the copy by its sha256, and runs it over every runnable file in the scanned scope.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { listScope, ROOT, RUNNABLE } from "../../helpers/test-scope.js"

const TOOL = "test/support/pollution-sites.cjs"
/** The published copy's sha256: _briefs/program-v010/handoffs/pollution-sites-v2/pollution-sites.v2.cjs. */
const TOOL_SHA256 = "251bb0176b894d2fcd0ee96d8eaed016975f205c12e6ef49dbb0af622122ae0d"
/** The restoring helper's name. The tool's default is the pre-v6 name, so it is always passed. */
const HELPER_NAME = "runWithPollutedPrototype"

describe("pollution-sites", () => {
  it("is the published copy, byte for byte", () => {
    const sha = createHash("sha256")
      .update(readFileSync(path.join(ROOT, TOOL)))
      .digest("hex")
    expect(sha, `${TOOL} differs from the published copy: copy it again, never edit it`).toBe(
      TOOL_SHA256,
    )
  })

  it("finds no check while a prototype is polluted, and no write left unrestored, in any runnable file", () => {
    const files = listScope().filter((file) => RUNNABLE.test(file))
    expect(files.length, "the scope holds the test files").toBeGreaterThan(300)
    let output: string
    let code = 0
    try {
      output = execFileSync(
        process.execPath,
        [
          TOOL,
          path.join(ROOT, "node_modules", "typescript"),
          ROOT,
          "--helpers",
          HELPER_NAME,
          ...files,
        ],
        { cwd: ROOT, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
      )
    } catch (failed) {
      code = 1
      const stdout: unknown =
        typeof failed === "object" && failed !== null ? Reflect.get(failed, "stdout") : undefined
      output = typeof stdout === "string" ? stdout : String(failed)
    }
    const summary = output.trim().split("\n").at(-1) ?? ""
    expect(code, output).toBe(0)
    expect(summary, output).toMatch(/, checks while polluted: 0, unrestored writes: 0$/)
    // A helper name the tool does not match finds no site and passes on nothing: it must find the helper's calls.
    const sites = Number(/^pollution sites: (\d+),/.exec(summary)?.[1] ?? 0)
    expect(
      sites,
      `no call of ${HELPER_NAME} found: is --helpers right?\n${output}`,
    ).toBeGreaterThan(0)
  })
})
