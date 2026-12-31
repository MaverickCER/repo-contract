// A run log and a manifest hold what the caller names and measures, never who ran the change: no
// user name, no email address, no home directory. Unknown fields are dropped, and the sources read
// no identity from the machine.
import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  buildEvidenceManifest,
  createRunRecord,
  parseRunLog,
  serializeRunRecord,
  summarizeRuns,
} from "../../../src/metrics/index.js"
import type { RunRecordInput } from "../../../src/metrics/index.js"
import { removeStrykerPrelude } from "../../helpers/original-source.js"

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/

const withIdentity = {
  startedAt: "2026-12-01T10:00:00.000Z",
  durationMs: 1200,
  scope: "full",
  actor: "human",
  checks: [
    {
      id: "lint",
      durationMs: 400,
      verdict: "pass",
      pillar: "maintainability",
      user: "jo",
      author: "Jo Doe <jo@example.com>",
      email: "jo@example.com",
    },
  ],
  user: "jo",
  username: "jo",
  author: "Jo Doe",
  email: "jo@example.com",
  committer: "jo@example.com",
  home: "/Users/jo",
} as unknown as RunRecordInput

describe("a run record", () => {
  it("drops identity fields from the run and from each check", () => {
    const line = serializeRunRecord(createRunRecord(withIdentity))
    expect(line).not.toMatch(EMAIL)
    expect(line).not.toMatch(/"(?:user|username|author|email|committer|home)"/)
    expect(line).not.toContain("Jo Doe")
    expect(line).not.toContain("/Users")
  })

  it("keeps only the fields the schema names", () => {
    const record = createRunRecord(withIdentity)
    expect(Object.keys(record).sort()).toEqual(
      ["actor", "checks", "durationMs", "schemaVersion", "scope", "startedAt"].sort(),
    )
    expect(Object.keys(record.checks[0] ?? {}).sort()).toEqual(
      ["durationMs", "id", "pillar", "verdict"].sort(),
    )
  })

  it("drops identity fields when it reads a log line back", () => {
    const line = JSON.stringify({ ...withIdentity, schemaVersion: 1 })
    const { records, errors } = parseRunLog(line)
    expect(errors).toEqual([])
    expect(serializeRunRecord(records[0]!)).not.toMatch(EMAIL)
  })

  it("names who made the change only as human or agent", () => {
    expect(() => createRunRecord({ ...withIdentity, actor: "jo@example.com" as "human" })).toThrow(
      /actor must be human or agent/,
    )
  })
})

describe("a summary", () => {
  it("holds counts and check ids, no field that could carry a person", () => {
    const run = createRunRecord(withIdentity)
    const summary = JSON.stringify(summarizeRuns([run]))
    expect(summary).not.toMatch(EMAIL)
    expect(summary).not.toContain("Jo Doe")
    expect(summary).not.toContain("/Users")
  })
})

describe("an evidence manifest", () => {
  it("keeps the hash of evidence, not the evidence", () => {
    const manifest = buildEvidenceManifest({
      package: { name: "p", version: "1.0.0" },
      createdAt: "2026-12-01T10:00:00.000Z",
      scope: "full",
      cache: "bypassed",
      inputHash: "abc",
      tools: { node: "22.0.0" },
      checks: [
        { id: "lint", verdict: "pass", evidence: { stdout: "Author: jo@example.com", user: "jo" } },
      ],
    })
    const text = JSON.stringify(manifest)
    expect(text).not.toMatch(EMAIL)
    expect(text).not.toContain('"jo"')
  })
})

describe("the metrics sources", () => {
  const folder = fileURLToPath(new URL("../../../src/metrics", import.meta.url))
  const sources = readdirSync(folder).filter((name) => name.endsWith(".ts"))

  it("covers every source file", () => {
    expect(sources).toEqual(
      expect.arrayContaining(["manifest.ts", "record.ts", "summary.ts", "index.ts"]),
    )
  })

  it.each(sources)("%s reads no identity from the machine", (name) => {
    // Under mutation the file is Stryker's instrumented copy, whose own helpers read the env.
    const code = removeStrykerPrelude(readFileSync(path.join(folder, name), "utf8"))
    expect(code).not.toMatch(
      /userInfo|homedir|process\.env|\.USER\b|USERNAME|git config|user\.email/,
    )
    expect(code).not.toMatch(/from "node:(?:os|child_process)"/)
  })
})
