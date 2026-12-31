import { readFileSync } from "node:fs"
import { Ajv2020 } from "ajv/dist/2020.js"
import addFormats from "ajv-formats"
import { describe, expect, it } from "vitest"
import { renderOpenVex } from "../../../src/report/render-openvex.js"
import type { OpenVexWaiver } from "../../../src/report/render-openvex.js"

// The published OpenVEX 0.2.0 schema (JSON Schema 2020-12, CC0), copied from github.com/openvex/spec.
const schema = JSON.parse(
  readFileSync(
    new URL("../../fixtures/openvex/openvex-0.2.0.schema.json", import.meta.url),
    "utf8",
  ),
) as object
const ajv = new Ajv2020({ allErrors: true, strict: false })
addFormats(ajv)
const validate = ajv.compile(schema)

const options = {
  id: "https://example.com/vex/repo-contract-1.2.3",
  author: "Example Maintainers",
  timestamp: "2026-12-23T00:00:00.000Z",
  product: "pkg:npm/repo-contract@1.2.3",
}

const devOnly: OpenVexWaiver = {
  advisory: "GHSA-aaaa-bbbb-cccc",
  package: "@scope/dev-tool",
  exceptionType: "dev-only-not-shipped",
  justification: "Runs only in CI; not in the published tarball.",
  remediation: "",
}
const falsePositive: OpenVexWaiver = {
  advisory: "GHSA-dddd-eeee-ffff",
  package: "parser",
  exceptionType: "validated-false-positive",
  justification: "The vulnerable option is never set.",
  remediation: "",
}
const accepted: OpenVexWaiver = {
  advisory: "GHSA-gggg-hhhh-iiii",
  package: "minimatch",
  exceptionType: "accepted-risk",
  justification: "No compatible fix yet.",
  remediation: "Upgrade when typedoc accepts minimatch 11.",
}

interface Doc {
  "@context": string
  "@id": string
  author: string
  timestamp: string
  version: number
  tooling: string
  statements: {
    vulnerability: { name: string }
    products: { "@id": string; subcomponents: { "@id": string }[] }[]
    status: string
    justification?: string
    impact_statement?: string
    action_statement?: string
  }[]
}
const read = (waivers: readonly OpenVexWaiver[], extra = {}) =>
  JSON.parse(renderOpenVex(waivers, { ...options, ...extra })) as Doc

describe("renderOpenVex", () => {
  it("writes a document the published OpenVEX 0.2.0 schema accepts", () => {
    expect(
      validate(read([devOnly, falsePositive, accepted])),
      JSON.stringify(validate.errors),
    ).toBe(true)
  })

  it("fills the required document fields", () => {
    const doc = read([devOnly])
    expect([
      doc["@context"],
      doc["@id"],
      doc.author,
      doc.timestamp,
      doc.version,
      doc.tooling,
    ]).toEqual([
      "https://openvex.dev/ns/v0.2.0",
      options.id,
      options.author,
      options.timestamp,
      1,
      "repo-contract",
    ])
  })

  it("takes the document version when given", () => {
    expect(read([devOnly], { version: 3 }).version).toBe(3)
  })

  it("marks a dev-only waiver not_affected with component_not_present", () => {
    expect(read([devOnly]).statements).toEqual([
      {
        vulnerability: { name: "GHSA-aaaa-bbbb-cccc" },
        products: [
          { "@id": options.product, subcomponents: [{ "@id": "pkg:npm/%40scope/dev-tool" }] },
        ],
        status: "not_affected",
        justification: "component_not_present",
        impact_statement: "Runs only in CI; not in the published tarball.",
      },
    ])
  })

  it("marks a validated false positive not_affected with the record's reason as the impact statement", () => {
    const [statement] = read([falsePositive]).statements
    expect(statement).toEqual({
      vulnerability: { name: "GHSA-dddd-eeee-ffff" },
      products: [{ "@id": options.product, subcomponents: [{ "@id": "pkg:npm/parser" }] }],
      status: "not_affected",
      impact_statement: "The vulnerable option is never set.",
    })
  })

  it("marks every other waiver affected, with the remediation as the action statement", () => {
    const [statement] = read([accepted]).statements
    expect([statement?.status, statement?.action_statement, statement?.justification]).toEqual([
      "affected",
      "Upgrade when typedoc accepts minimatch 11.",
      undefined,
    ])
  })

  it("falls back to the justification when an affected waiver names no remediation", () => {
    const [statement] = read([{ ...accepted, remediation: "" }]).statements
    expect(statement?.action_statement).toBe("No compatible fix yet.")
  })

  it("leaves out records that waive nothing: a blank justification, or an advisory known only by package", () => {
    const doc = read([
      { ...devOnly, justification: "" },
      { ...accepted, advisory: "via:glob" },
      falsePositive,
    ])
    expect(doc.statements.map((s) => s.vulnerability.name)).toEqual(["GHSA-dddd-eeee-ffff"])
  })

  it("sorts statements by advisory, so the same records always write the same document", () => {
    expect(
      read([accepted, devOnly, falsePositive]).statements.map((s) => s.vulnerability.name),
    ).toEqual(["GHSA-aaaa-bbbb-cccc", "GHSA-dddd-eeee-ffff", "GHSA-gggg-hhhh-iiii"])
    expect(
      read(["b", "a", "c"].map((name) => ({ ...devOnly, package: name }))).statements.map(
        (s) => s.products[0]?.subcomponents[0]?.["@id"],
      ),
    ).toEqual(["pkg:npm/a", "pkg:npm/b", "pkg:npm/c"])
  })

  it.each([
    [{ id: "" }, "id must be the document's IRI, got an empty string."],
    [{ author: "" }, "author must name a person or organization, got an empty string."],
    [
      { product: "repo-contract" },
      'product must be a package URL such as pkg:npm/name@1.0.0, got "repo-contract".',
    ],
    [{ timestamp: "yesterday" }, 'timestamp must be an ISO 8601 date and time, got "yesterday".'],
    [{ timestamp: "2026-12-23" }, 'timestamp must be an ISO 8601 date and time, got "2026-12-23".'],
    [{ timestamp: "Today" }, 'timestamp must be an ISO 8601 date and time, got "Today".'],
    [{ version: 0 }, "version must be a whole number of at least 1, got 0."],
    [{ version: 1.5 }, "version must be a whole number of at least 1, got 1.5."],
  ])("refuses %j and says why", (extra, problem) => {
    expect(() => renderOpenVex([devOnly], { ...options, ...extra })).toThrow(
      new TypeError(`renderOpenVex: ${problem}`),
    )
  })
})
