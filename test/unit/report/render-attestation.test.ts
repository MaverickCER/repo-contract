import { describe, expect, it } from "vitest"
import { renderTestResultAttestation } from "../../../src/report/render-attestation.js"
import type { Verdict } from "../../../src/types.js"
import { verdict } from "./_fixture.js"

const subject = [{ name: "_", digest: { gitCommit: "d20ace7968ba43c0219f62d71334c1095bab1602" } }]
const configuration = [{ name: "repo-contract.config.mts", digest: { sha256: "a".repeat(64) } }]
const read = (v: Verdict, extra = {}) =>
  JSON.parse(renderTestResultAttestation(v, { subject, configuration, ...extra })) as {
    _type: string
    subject: unknown
    predicateType: string
    predicate: {
      result: string
      configuration: unknown
      url?: string
      passedTests: string[]
      warnedTests: string[]
      failedTests: string[]
    }
  }

describe("renderTestResultAttestation", () => {
  it("writes an in-toto v1 Statement with the test-result v0.1 predicate", () => {
    const statement = read(verdict)
    expect([statement._type, statement.predicateType, statement.subject]).toEqual([
      "https://in-toto.io/Statement/v1",
      "https://in-toto.io/attestation/test-result/v0.1",
      subject,
    ])
    expect(statement.predicate.configuration).toEqual(configuration)
  })

  it("lists each check under its outcome, sorted, and fails the run when one fails", () => {
    expect(read(verdict).predicate).toMatchObject({
      result: "FAILED",
      passedTests: ["lint"],
      warnedTests: ["docs"],
      failedTests: ["tests"],
    })
  })

  it("is WARNED when nothing fails and something warns, and PASSED when everything passes", () => {
    const warned: Verdict = {
      version: 2,
      passed: true,
      checks: { b: { outcome: "warn", rationale: "w" }, a: { outcome: "pass", rationale: "p" } },
    }
    expect(read(warned).predicate.result).toBe("WARNED")
    const passed: Verdict = {
      version: 2,
      passed: true,
      checks: { a: { outcome: "pass", rationale: "p" } },
    }
    expect(read(passed).predicate).toMatchObject({
      result: "PASSED",
      warnedTests: [],
      failedTests: [],
    })
  })

  it("adds the run's URL when given, and leaves it out otherwise", () => {
    expect(read(verdict).predicate.url).toBeUndefined()
    expect(read(verdict, { url: "https://example.com/runs/1" }).predicate.url).toBe(
      "https://example.com/runs/1",
    )
  })

  it("accepts a configuration named by uri alone, and many resources when each is valid", () => {
    const statement = read(verdict, {
      subject: [...subject, { digest: { sha256: "0f", sha1: "a1" } }],
      configuration: [{ uri: "git+https://example.com/repo@abc" }, ...configuration],
    })
    expect(statement.subject).toHaveLength(2)
    expect(statement.predicate.configuration).toEqual([
      { uri: "git+https://example.com/repo@abc" },
      ...configuration,
    ])
  })

  it("leaves the url key out entirely when no url is given", () => {
    expect(Object.keys(read(verdict).predicate)).toEqual([
      "result",
      "configuration",
      "passedTests",
      "warnedTests",
      "failedTests",
    ])
  })

  const SUBJECT = "needs at least one artifact, each with a digest in lowercase hex."
  const CONFIGURATION = "needs at least one resource, each with a uri or a digest in lowercase hex."
  it.each([
    ["no subject", { subject: [] }, `subject ${SUBJECT}`],
    [
      "a hex prefix with a trailing non-hex",
      { subject: [{ digest: { sha256: "abcX" } }] },
      `subject ${SUBJECT}`,
    ],
    [
      "a non-hex start before hex",
      { subject: [{ digest: { sha256: "Xabc" } }] },
      `subject ${SUBJECT}`,
    ],
    [
      "one bad digest among good ones",
      { subject: [{ digest: { sha256: "ab", sha1: "XY" } }] },
      `subject ${SUBJECT}`,
    ],
    [
      "one bad subject after a good one",
      { subject: [...subject, { digest: {} }] },
      `subject ${SUBJECT}`,
    ],
    [
      "one bad resource after a good one",
      { configuration: [...configuration, { name: "x" }] },
      `configuration ${CONFIGURATION}`,
    ],
    [
      "an http url",
      { url: "http://example.com" },
      'url must be an https: link to the run, got "http://example.com".',
    ],
  ])("refuses %s with the exact message", (_, extra, message) => {
    expect(() => read(verdict, extra)).toThrow(
      new TypeError(`renderTestResultAttestation: ${message}`),
    )
  })

  it.each([
    ["an empty subject list", { subject: [] }, "subject"],
    ["a subject without a digest", { subject: [{ name: "x", digest: {} }] }, "subject"],
    ["a digest that is not lowercase hex", { subject: [{ digest: { sha256: "XYZ" } }] }, "subject"],
    ["an empty configuration list", { configuration: [] }, "configuration"],
    [
      "a configuration with neither uri nor digest",
      { configuration: [{ name: "x" }] },
      "configuration",
    ],
    ["a url that is not https", { url: "http://example.com" }, "url"],
  ])("rejects %s", (_, extra, field) => {
    expect(() => read(verdict, extra)).toThrow(TypeError)
    expect(() => read(verdict, extra)).toThrow(
      new RegExp(`^renderTestResultAttestation: ${field} `),
    )
  })
})
