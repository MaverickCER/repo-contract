import { describe, expect, it } from "vitest"
import { createCspellCheck } from "../../../src/presets/cspell.js"
import { enoentEvidence, fakeCheckEvidence, fakeContext } from "./fixtures.js"

// Exit codes and lines as cspell 10.7.0 printed them on 2026-12-23
// (Dev/_briefs/program-v010/assurance/rc-cspell-preset-2026-12-23.md).
const ISSUES =
  "bad.md:3:12 - Unknown word (mispeled)\nbad.md:3:30 - Unknown word (anothr) fix: (another)\n"
const SUMMARY = "CSpell: Files checked: 1, Issues found: 2 in 1 file.\n"

const judge = (overrides: Parameters<typeof fakeCheckEvidence>[0]) =>
  createCspellCheck().policy(fakeContext(fakeCheckEvidence(overrides)))

describe("cspell preset", () => {
  it("spell-checks the Markdown files by default, quietly, and keeps cspell's .gitignore handling", () => {
    expect(createCspellCheck().run).toEqual([
      "cspell",
      "lint",
      "--no-progress",
      "--no-color",
      "**/*.md",
    ])
  })

  it("takes globs and a config file", () => {
    expect(
      createCspellCheck({ globs: ["*.md", "docs/**/*.md"], config: "cspell.json" }).run,
    ).toEqual([
      "cspell",
      "lint",
      "--no-progress",
      "--no-color",
      "--config",
      "cspell.json",
      "*.md",
      "docs/**/*.md",
    ])
  })

  it("refuses an empty globs list, which would check nothing", () => {
    expect(() => createCspellCheck({ globs: [] })).toThrow(
      new RangeError("createCspellCheck: globs must name at least one glob."),
    )
  })

  it("passes on exit 0", async () => {
    expect(
      await judge({
        exitCode: 0,
        stderr: "CSpell: Files checked: 1, Issues found: 0 in 0 files.\n",
      }),
    ).toEqual({ outcome: "pass", rationale: "cspell found no unknown words." })
  })

  it("fails on exit 1 with each unknown word as file:line:column and the word", async () => {
    const result = await judge({ exitCode: 1, stdout: ISSUES, stderr: SUMMARY })
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toBe(
      [
        "cspell found 2 unknown word(s):",
        "- bad.md:3:12: mispeled",
        "- bad.md:3:30: anothr (fix: another)",
        "Fix the spelling, or add a word the project uses to the cspell config's `words`.",
      ].join("\n"),
    )
    expect(result.fix).toBeDefined()
  })

  it("keeps the suggestions cspell prints with --show-suggestions", async () => {
    const result = await judge({
      exitCode: 1,
      stdout: "a.md:1:1 - Unknown word (teh) Suggestions: [the*, ten]\n",
    })
    expect(result.rationale).toContain("- a.md:1:1: teh (suggestions: the*, ten)")
  })

  it("keeps a Windows drive path and a file name holding ' - ' whole", async () => {
    const result = await judge({
      exitCode: 1,
      stdout: "C:\\r\\a - b.md:12:3 - Unknown word (teh)\n",
    })
    expect(result.rationale).toContain("- C:\\r\\a - b.md:12:3: teh\n")
  })

  it.each([
    "a.md:1 - Unknown word (teh)",
    ":1:1 - Unknown word (teh)",
    "a.md:x:1 - Unknown word (teh)",
    "a.md:1:1234567890 - Unknown word (teh)",
    "a.md:1:1 - Unknown word ()",
    "a.md:1:1 - Unknown word (te(h)",
    "a.md:1:1 - Unknown word (teh",
    "a.md:1:1 - Unknown word (teh) fix: (the",
    "a.md:1:1 - Unknown word (teh) Suggestions: [the",
    "a.md:1:1 - Unknown word (teh) and more",
  ])("does not read %j as an unknown word", async (line) => {
    const result = await judge({ exitCode: 1, stdout: `${line}\n` })
    expect(result.rationale).toContain("cspell exited 1 and reported no unknown word")
  })

  it("fails with cspell's own words when the globs found no file, so a typo in a glob cannot pass", async () => {
    const result = await judge({
      exitCode: 1,
      stderr: "CSpell: Files checked: 0, Issues found: 0 in 0 files.\nNo files found to check.\n",
    })
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("cspell exited 1 and reported no unknown word")
    expect(result.rationale).toContain("No files found to check.")
  })

  it("fails with the configuration error cspell printed", async () => {
    const result = await judge({
      exitCode: 1,
      stderr: 'Configuration Error: Failed to read config file: "/p/missing.json"\n',
    })
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("Configuration Error: Failed to read config file")
  })

  it("does not trust an exit code it does not know, even with issue lines", async () => {
    const result = await judge({ exitCode: 2, stdout: ISSUES })
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("exit")
  })

  it("names the package to install when cspell is missing", async () => {
    const result = await createCspellCheck().policy(fakeContext(enoentEvidence("cspell")))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("`cspell`")
  })

  it("fails when cspell was killed", async () => {
    const result = await judge({ exitCode: null, signal: "SIGKILL", status: "signaled" })
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("SIGKILL")
  })

  it("refuses options that are not an object", () => {
    expect(() => createCspellCheck("x" as never)).toThrow(TypeError)
  })
})
