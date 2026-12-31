import { describe, expect, it, vi, beforeEach } from "vitest"
import { createSecuritySecretsCheck } from "../../../src/presets/security-secrets.js"
import { enoentEvidence, fakeContext, fakeCheckEvidence } from "./fixtures.js"

// Same real-fs-collision rationale as duplication.test.ts: see that
// file's comment. `createSecuritySecretsCheck()`'s policy reads a fixed relative path
// with no injectable cwd, and this repository's own `security-secrets`
// check touches that exact same real path concurrently during
// `npm run contract`.
const { readFile } = vi.hoisted(() => ({ readFile: vi.fn() }))
// The code reads through a no-follow `open`; its handle serves the `readFile` mock's bytes.
vi.mock("node:fs/promises", async () => {
  const { openOver, realpathOver } = await import("../../helpers/open-over-read-file.js")
  // No report on disk: stat rejects as the file system does for a missing file, with an own ENOENT code.
  const stat = () =>
    Promise.reject(Object.assign(new Error("ENOENT: no such file"), { code: "ENOENT" }))
  return { readFile, stat, open: openOver(readFile), realpath: realpathOver }
})

beforeEach(() => {
  readFile.mockReset()
})

describe("createSecuritySecretsCheck preset", () => {
  it("shells out to secretlint --format json --output reports/secretlint.json **/*", () => {
    expect(createSecuritySecretsCheck().run).toEqual([
      "secretlint",
      "--format",
      "json",
      "--output",
      "reports/secretlint.json",
      "**/*",
    ])
  })

  it("names its report, so the run creates the folder secretlint writes into", () => {
    expect(createSecuritySecretsCheck().prepare).toBeTypeOf("function")
  })

  it("fails with an actionable message when secretlint is not installed", async () => {
    const result = await createSecuritySecretsCheck().policy(
      fakeContext(enoentEvidence("secretlint")),
    )
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("`secretlint`")
  })

  it("reads the report from reports/secretlint.json", async () => {
    readFile.mockResolvedValue("[]")
    await createSecuritySecretsCheck().policy(fakeContext(fakeCheckEvidence()))
    expect(readFile).toHaveBeenCalledWith("reports/secretlint.json", "utf8")
  })

  it("fails when the report file was never written", async () => {
    readFile.mockRejectedValue(new Error("ENOENT"))
    const result = await createSecuritySecretsCheck().policy(fakeContext(fakeCheckEvidence()))
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "Secretlint did not produce its expected JSON report.",
    })
  })

  it("names the missing reports/ folder when secretlint could not write its report there", async () => {
    readFile.mockRejectedValue(new Error("ENOENT"))
    // secretlint 13.1.0's own message when reports/ is absent (seen 2026-12-24 in a fresh project).
    const stderr =
      "Error: ENOENT: no such file or directory, open 'reports/secretlint.json'\n    at Object.writeFileSync (node:fs:2483:20)\n"
    const result = await createSecuritySecretsCheck().policy(
      fakeContext(fakeCheckEvidence({ exitCode: 2, stderr })),
    )
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale:
        "Secretlint could not write reports/secretlint.json because the reports/ folder could not be created. Check that nothing else is named reports and that the folder is writable, then run the contract again.",
    })
  })

  it("keeps the general rationale when ENOENT names another file", async () => {
    readFile.mockRejectedValue(new Error("ENOENT"))
    const stderr = "Error: ENOENT: no such file or directory, open '.secretlintrc.json'\n"
    const result = await createSecuritySecretsCheck().policy(
      fakeContext(fakeCheckEvidence({ exitCode: 2, stderr })),
    )
    expect(result.rationale).toBe("Secretlint did not produce its expected JSON report.")
  })

  it("fails when the report file contains invalid JSON", async () => {
    readFile.mockResolvedValue("not json")
    const result = await createSecuritySecretsCheck().policy(fakeContext(fakeCheckEvidence()))
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "Secretlint produced invalid JSON evidence.",
    })
  })

  it("passes when every file has 0 messages", async () => {
    readFile.mockResolvedValue(JSON.stringify([{ filePath: "a.env", messages: [] }]))
    const result = await createSecuritySecretsCheck().policy(fakeContext(fakeCheckEvidence()))
    expect(result).toEqual({ outcome: "pass", rationale: "Secretlint found 0 potential secrets." })
  })

  it("fails cleanly (does not throw) when the report JSON is valid but not an array", async () => {
    readFile.mockResolvedValue("{}")
    const result = await createSecuritySecretsCheck().policy(fakeContext(fakeCheckEvidence()))
    expect(result).toEqual({
      outcome: "fail",
      fix: expect.anything() as unknown,
      rationale: "Secretlint produced invalid JSON report data.",
    })
  })

  it("fails, naming the abort, when the run was cancelled before secretlint wrote a report", async () => {
    const result = await createSecuritySecretsCheck().policy(
      fakeContext(fakeCheckEvidence({ status: "aborted", exitCode: null })),
    )
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("the run was aborted")
    expect(readFile).not.toHaveBeenCalled()
  })

  it("fails closed, naming the entry, when an entry of the report is not a file with a list of messages", async () => {
    // A secret scan must never pass because part of its report could not be read.
    const lead = "Secretlint produced invalid JSON report data: results[0]"
    for (const [report, problem] of [
      [[5], " is not an object."],
      [[{ filePath: "a.env" }], ".messages is not a list."],
      [[{ filePath: "a.env", messages: "x" }], ".messages is not a list."],
      [[{ filePath: 7, messages: [] }], ".filePath is not a path."],
      [[{ filePath: "a.env", messages: [null] }], ".messages[0] is not an object."],
    ] as const) {
      readFile.mockResolvedValue(JSON.stringify(report))
      const result = await createSecuritySecretsCheck().policy(fakeContext(fakeCheckEvidence()))
      expect(result).toEqual({
        outcome: "fail",
        fix: expect.anything() as unknown,
        rationale: `${lead}${problem}`,
      })
    }
  })

  it("lists a finding that names no position by its file alone", async () => {
    readFile.mockResolvedValue(
      JSON.stringify([{ filePath: "a.env", messages: [{ message: "x", ruleId: "r" }] }]),
    )
    const result = await createSecuritySecretsCheck().policy(fakeContext(fakeCheckEvidence()))
    expect(result.rationale).toContain("\n- a.env [r]\n")
  })

  it("fails and lists each finding's location without leaking the secret value, exact rationale including the disclosure notice", async () => {
    readFile.mockResolvedValue(
      JSON.stringify([
        {
          filePath: ".env",
          // secretlint 13's JSON: each message places itself with loc.start, whose column counts from 0.
          messages: [
            {
              type: "message",
              message: "found a secret",
              loc: { start: { line: 4, column: 0 }, end: { line: 4, column: 40 } },
              range: [30, 70],
              ruleId: "@secretlint/secretlint-rule-aws",
            },
          ],
        },
        {
          filePath: ".env.production",
          messages: [
            {
              message: "found another secret",
              loc: { start: { line: 1, column: 2 }, end: { line: 1, column: 9 } },
            },
          ],
        },
      ]),
    )

    const result = await createSecuritySecretsCheck().policy(fakeContext(fakeCheckEvidence()))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toBe(
      [
        "Secretlint found 2 potential secret(s):",
        "- .env:4:1 [@secretlint/secretlint-rule-aws]",
        "- .env.production:1:3",
        "Potential secret values are intentionally omitted. Remove the secret, replace it with an appropriate secret-management mechanism, and rotate any credential that may already have been exposed.",
      ].join("\n"),
    )
    expect(result.rationale).not.toContain("found a secret")
    expect(result.rationale).not.toContain("found another secret")
  })
})
