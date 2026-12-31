// A loop over a table or a collection can pass rows without asserting anything: a `continue` or an
// early `return` before the row's `expect`, an `expect` that sits only inside an `if`, or a loop over a
// collection that turned out empty. Line coverage and mutation testing miss this, since the line runs and
// the assertion is simply never reached for those rows. vitest's `requireAssertions` catches a test that
// asserts nothing at all, never a single row. This scan finds the shapes in every test file. A loop that
// is right to look this way is listed in EXEMPT with the reason, keyed by file and loop header.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"
import { findVacuousRows } from "../../helpers/vacuous-rows.js"
import type { VacuousRow } from "../../helpers/vacuous-rows.js"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")

/** Loops that may look vacuous, each with the reason it is not. Keyed by file plus loop header. */
const EXEMPT: readonly { file: string; header: string; reason: string }[] = [
  {
    file: "test/property/config-and-registry.fuzz.property.test.ts",
    header: "for (const record of result.records)",
    reason:
      "fast-check generates empty arrays, which the validator rightly accepts with no records; the branch asserts Array.isArray(value) first",
  },
  {
    file: "test/property/dependency-scheduler.property.test.ts",
    header: "for (const depIndex of deps[index] ?? [])",
    reason:
      "a generated task with no dependencies has no ordering to check; the loop before it asserts that every task ran exactly once",
  },
  {
    file: "test/property/mutation-plan.property.test.ts",
    header: "for (const shard of plan.plan.shards)",
    reason:
      "an empty generated input has no shards; the assertion before the loop pins every input file to the shards",
  },
  {
    file: "test/unit/bin/init-flags.test.ts",
    header: "for (const file of files)",
    reason:
      "the files Prettier cannot parse are collected and asserted after the loop with expect(unformattable).toEqual(...)",
  },
  {
    file: "test/unit/bin/mcp-cli.test.ts",
    header: 'for (const line of written.split("\\n").slice(0, -1))',
    reason:
      "a framing check in the shared runner: several callers expect no output at all and assert out toEqual([]) themselves",
  },
]

const keyOf = (row: { file: string; header: string }) => `${row.file} :: ${row.header}`

function listTestFiles(): string[] {
  return execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "test/**/*.test.ts"],
    { cwd: ROOT, encoding: "utf8" },
  )
    .split("\n")
    .filter((file) => file !== "" && !file.includes("/fixtures/"))
}

function scanRepository(): VacuousRow[] {
  return expectNonEmpty(listTestFiles(), "the test files").flatMap((file) =>
    findVacuousRows(readFileSync(path.join(ROOT, file), "utf8"), file),
  )
}

describe("vacuous table rows", () => {
  it("finds no loop that can pass a row unasserted, apart from the exempt ones", () => {
    const exempt = new Set(EXEMPT.map(keyOf))
    const found = scanRepository()
    expect(found.filter((row) => !exempt.has(keyOf(row)))).toEqual([])
  })

  it("lists no stale exemption", () => {
    const found = new Set(scanRepository().map(keyOf))
    expect(EXEMPT.filter((entry) => !found.has(keyOf(entry))).map(keyOf)).toEqual([])
  })

  it("gives every exemption a reason", () => {
    for (const entry of expectNonEmpty(EXEMPT, "EXEMPT")) {
      expect(entry.reason.length, keyOf(entry)).toBeGreaterThan(30)
    }
  })
})

// Each red is a shape this repository once had; each green is how it was fixed.
const wrap = (body: string) => `it("case", () => {\n${body}\n})\n`
const kindsOf = (source: string) =>
  findVacuousRows(wrap(source), "case.test.ts").flatMap((row) => row.kinds)

describe("the vacuous-rows scan", () => {
  it.each([
    [
      "a continue before the row's expect",
      `for (const [preset, dependency] of Object.entries(PRESET_DEPENDENCIES)) {
        if (TIER_ONLY.has(preset)) continue
        expect(typeof dependency).toBe("string")
      }`,
      "skip",
    ],
    [
      "an early return in an it.each row",
      `it.each([["a"], ["b"]])("%s", (value) => {
        if (!existsSync(value)) return
        expect(read(value)).toBe("x")
      })`,
      "skip",
    ],
    [
      "an expect only inside an if",
      `it.each(Object.entries(CASES))("%s", (_name, entry) => {
        const docs = run(entry).docs
        if (docs !== undefined) {
          expect(docs).toMatch(/GUIDE/)
        }
      })`,
      "conditional",
    ],
    [
      "a loop over a runtime collection with no length check",
      `const events = sink.events
      for (const event of events) expect(event.secret).toBeUndefined()`,
      "unguarded-collection",
    ],
    [
      "a loop over an imported table with no length check",
      `for (const name of TIER_NAMES) expect(getTier(name)).toBeDefined()`,
      "unguarded-collection",
    ],
  ])("flags %s", (_name, source, kind) => {
    expect(kindsOf(source)).toContain(kind)
  })

  it.each([
    [
      "a collection wrapped in expectNonEmpty",
      `for (const event of expectNonEmpty(sink.events)) expect(event.secret).toBeUndefined()`,
    ],
    [
      "a length assertion just before the loop",
      `expect(race.closes.length).toBeGreaterThanOrEqual(3)
      for (const { close } of race.closes) expect(close).toHaveBeenCalledTimes(1)`,
    ],
    [
      "a literal table",
      `const ROWS = [["a", 1], ["b", 2]] as const
      for (const [name, value] of ROWS) expect(score(name)).toBe(value)`,
    ],
    [
      "an if and an else that both assert",
      `it.each([["a"], ["b"]])("%s", (value) => {
        const parsed = parse(value)
        if (parsed.ok) expect(parsed.value).toBe(value)
        else expect(parsed.error).toContain(value)
      })`,
    ],
    [
      "a narrowing if after an unconditional expect",
      `it.each([[""], ["2"]])("%j", (text) => {
        const result = parseShard(text)
        expect(result.ok).toBe(false)
        if (!result.ok) expect(result.error).toContain("<index>/<total>")
      })`,
    ],
    [
      "a branch that asserts its premise before it returns",
      `it.each([["PACKAGE.JSON"]])("%s", (value) => {
        if (!existsSync(value)) {
          expect(existsSync(value.toLowerCase())).toBe(true)
          return
        }
        expect(read(value)).toBe("x")
      })`,
    ],
  ])("accepts %s", (_name, source) => {
    expect(kindsOf(source)).toEqual([])
  })
})
