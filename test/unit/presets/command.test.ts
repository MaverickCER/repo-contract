import { InvalidCheckConfigError } from "../../../src/errors.js"
import { describe, expect, it } from "vitest"
import { createCommandCheck } from "../../../src/presets/command.js"
import { enoentEvidence, fakeCheckEvidence, fakeContext } from "./fixtures.js"

const ruff = { id: "ruff", run: ["ruff", "check", "."] }
const ctx = (overrides = {}) => fakeContext(fakeCheckEvidence(overrides))

describe("command preset: options", () => {
  it("runs the command as given, string or array", () => {
    expect(createCommandCheck(ruff).run).toEqual(["ruff", "check", "."])
    expect(createCommandCheck({ id: "go", run: "go vet ./..." }).run).toEqual([
      "go",
      "vet",
      "./...",
    ])
    expect(createCommandCheck({ id: "t", run: 't "a b" c' }).run).toEqual(["t", "a b", "c"])
  })

  it("refuses a string that needs a shell, naming the check, as the runner would", () => {
    expect(() => createCommandCheck({ id: "piped", run: "a | b" })).toThrow(InvalidCheckConfigError)
    expect(() => createCommandCheck({ id: "piped", run: "a | b" })).toThrow(/piped/)
  })

  it.each([null, [], "x"])("rejects options that are not an object: %j", (bad) => {
    expect(() => createCommandCheck(bad as never)).toThrow(
      /createCommandCheck: options must be an object/,
    )
  })

  it.each([undefined, "", "  ", 3])("rejects id %j", (id) => {
    expect(() => createCommandCheck({ ...ruff, id: id as never })).toThrow(RangeError)
    expect(() => createCommandCheck({ ...ruff, id: id as never })).toThrow(
      /createCommandCheck: id must be a non-empty name/,
    )
  })

  it.each([undefined, "", " ", [], [""], [1], 3, [" "]])("rejects run %j", (run) => {
    expect(() => createCommandCheck({ id: "x", run: run as never })).toThrow(RangeError)
    expect(() => createCommandCheck({ id: "x", run: run as never })).toThrow(
      /createCommandCheck: run must be a command string or a non-empty list of strings/,
    )
  })

  it.each([[[]], ["0"], [[0.5]], [[0, "1"]]])("rejects pass.exitCodes %j", (exitCodes) => {
    expect(() => createCommandCheck({ ...ruff, pass: { exitCodes: exitCodes as never } })).toThrow(
      /createCommandCheck: pass.exitCodes must be a non-empty list of integers/,
    )
  })

  it.each(["no leaks", "", 3, null])(
    "rejects pass.stdoutMatches %j, which is not a RegExp",
    (bad) => {
      expect(() => createCommandCheck({ ...ruff, pass: { stdoutMatches: bad as never } })).toThrow(
        /createCommandCheck: pass.stdoutMatches must be a regular expression literal such as \/no leaks found\//,
      )
    },
  )

  it.each([/ok/g, /ok/y])("rejects the stateful flag on %s", (pattern) => {
    expect(() => createCommandCheck({ ...ruff, pass: { stdoutMatches: pattern } })).toThrow(
      /must not use the g or y flag/,
    )
  })

  it("accepts a source of 200 characters and rejects 201", () => {
    expect(() =>
      createCommandCheck({ ...ruff, pass: { stdoutMatches: new RegExp("a".repeat(201)) } }),
    ).toThrow(/pass.stdoutMatches must be at most 200 characters/)
    expect(() =>
      createCommandCheck({ ...ruff, pass: { stdoutMatches: new RegExp("a".repeat(200)) } }),
    ).not.toThrow()
  })

  it.each([
    "(a+)+",
    "(a*)*",
    "(?:a+)*",
    "((a+))+",
    "(x+y)+",
    "(a{2,})+",
    "([ab]+c)*",
    "(a|b+)+",
    "(a+b)+c",
  ])("rejects the nested quantifier in %j", (pattern) => {
    expect(() =>
      createCommandCheck({ ...ruff, pass: { stdoutMatches: new RegExp(pattern) } }),
    ).toThrow(/nests an unbounded quantifier/)
  })

  it.each([
    "a+b+",
    "(ab)+",
    "(a|b)+",
    "(a+)",
    "(a+)b",
    "(a?)+",
    "(a{1,3})+",
    "[(+]+",
    "\\(a+\\)+",
    "(a\\+)+",
    "(?:ok)*",
    "^(\\d+) passed$",
    "(a+)(b+)",
  ])("accepts the pattern %j", (pattern) => {
    expect(() =>
      createCommandCheck({ ...ruff, pass: { stdoutMatches: new RegExp(pattern) } }),
    ).not.toThrow()
  })
})

describe("command preset: policy", () => {
  it("passes on exit 0 by default", async () => {
    expect(await createCommandCheck(ruff).policy(ctx())).toEqual({
      outcome: "pass",
      rationale: "ruff exited 0.",
    })
  })

  it("passes on any listed exit code and fails on others, naming the codes", async () => {
    const check = createCommandCheck({ ...ruff, pass: { exitCodes: [0, 5] } })
    expect((await check.policy(ctx({ exitCode: 5 }))).outcome).toBe("pass")
    const failed = await check.policy(ctx({ exitCode: 1, stdout: "bad\n", stderr: "worse\n" }))
    expect(failed).toEqual({
      outcome: "fail",
      rationale: "ruff exited 1, not one of 0, 5:\nbad\nworse",
      fix: { command: "ruff check ." },
    })
  })

  it("fails with an exit-code-only message when nothing was printed", async () => {
    const result = await createCommandCheck(ruff).policy(ctx({ exitCode: 2 }))
    expect(result.rationale).toBe("ruff exited 2, not one of 0 (exit code 2).")
  })

  it("requires stdout to match when stdoutMatches is set", async () => {
    const check = createCommandCheck({ ...ruff, pass: { stdoutMatches: /^All \d+ checks passed/ } })
    expect(await check.policy(ctx({ stdout: "All 12 checks passed\n" }))).toEqual({
      outcome: "pass",
      rationale: "ruff exited 0 and its output matched /^All \\d+ checks passed/.",
    })
    expect(await check.policy(ctx({ stdout: "oops" }))).toEqual({
      outcome: "fail",
      rationale:
        "ruff output did not match /^All \\d+ checks passed/. Check what it printed, or change pass.stdoutMatches.",
      fix: { command: "ruff check ." },
    })
  })

  it("checks the exit code before the pattern", async () => {
    const check = createCommandCheck({ ...ruff, pass: { stdoutMatches: /ok/ } })
    const result = await check.policy(ctx({ exitCode: 1, stdout: "ok" }))
    expect(result.rationale).toContain("exited 1")
  })

  it("uses a string run as the fix, and quotes an argv array's arguments", async () => {
    const fromString = await createCommandCheck({ id: "go", run: "go vet ./..." }).policy(
      ctx({ exitCode: 1 }),
    )
    expect(fromString.fix).toEqual({ command: "go vet ./..." })
    const quoted = await createCommandCheck({ id: "t", run: ["t", "a b"] }).policy(
      ctx({ exitCode: 1 }),
    )
    expect(quoted.fix).toEqual({ command: "t 'a b'" })
  })

  it("falls back to --help when an argument has a line break", async () => {
    const result = await createCommandCheck({ id: "t", run: ["t", "a\nb"] }).policy(
      ctx({ exitCode: 1 }),
    )
    expect(result.fix).toEqual({ command: "t --help" })
  })

  it("names the program of a string run in the missing-tool message", async () => {
    const result = await createCommandCheck({ id: "Go vet", run: "go vet ./..." }).policy(
      fakeContext(enoentEvidence("go")),
    )
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("`go`")
    expect(result.fix).toEqual({ command: "go vet ./..." })
  })

  it("names the first word of an array run", async () => {
    const result = await createCommandCheck(ruff).policy(fakeContext(enoentEvidence("ruff")))
    expect(result.rationale).toContain("`ruff`")
  })

  it("reports an abnormal end with the fix", async () => {
    const result = await createCommandCheck(ruff).policy(
      ctx({ status: "timed_out", exitCode: null }),
    )
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("ruff did not finish")
    expect(result.fix).toEqual({ command: "ruff check ." })
  })
})
