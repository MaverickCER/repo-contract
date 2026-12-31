import { readFileSync } from "node:fs"
import Ajv from "ajv-draft-04"
import addFormats from "ajv-formats"
import { describe, expect, it } from "vitest"
import { renderSarif } from "../../../src/report/render-sarif.js"
import type { Verdict } from "../../../src/types.js"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

const schema = JSON.parse(
  readFileSync(
    new URL("../../fixtures/standards/sarif-schema-2.1.0.json", import.meta.url),
    "utf8",
  ),
) as object
const ajv = new Ajv({ allErrors: true, strict: false })
addFormats(ajv)
const validate = ajv.compile(schema)

const verdict: Verdict = {
  version: 2,
  passed: false,
  checks: {
    tests: {
      outcome: "fail",
      rationale: "2 failing\nfoo.test.ts",
      fix: { command: "npm test", docs: "https://example.com/tests" },
    },
    lint: { outcome: "pass", rationale: "0 errors." },
    docs: { outcome: "warn", rationale: "1 link unreachable", fix: { docs: "GUIDE.md#docs" } },
  },
}

const parse = (text: string) =>
  JSON.parse(text) as {
    version: string
    $schema: string
    runs: {
      tool: {
        driver: {
          name: string
          version?: string
          informationUri: string
          rules: { id: string; helpUri?: string; shortDescription: { text: string } }[]
        }
      }
      results: {
        ruleId: string
        ruleIndex: number
        level: string
        kind: string
        message: { text: string }
        locations: {
          physicalLocation: { artifactLocation: { uri: string }; region: { startLine: number } }
        }[]
      }[]
    }[]
  }

describe("renderSarif", () => {
  it("writes a log the official SARIF 2.1.0 schema accepts", () => {
    const log: unknown = JSON.parse(renderSarif(verdict, { location: "repo-contract.config.mts" }))
    expect(validate(log), JSON.stringify(validate.errors)).toBe(true)
  })

  it("stays valid with passes included and a tool version", () => {
    const log: unknown = JSON.parse(
      renderSarif(verdict, { location: "a.ts", includePassed: true, toolVersion: "0.18.0" }),
    )
    expect(validate(log), JSON.stringify(validate.errors)).toBe(true)
  })

  it("names the format version and schema", () => {
    const log = parse(renderSarif(verdict, { location: "a.ts" }))
    expect(log.version).toBe("2.1.0")
    expect(log.$schema).toBe("https://json.schemastore.org/sarif-2.1.0.json")
  })

  it("reports a fail as an error and a warn as a warning, sorted by check id, and leaves passes out", () => {
    const [run] = parse(renderSarif(verdict, { location: "a.ts" })).runs
    expect(run?.results.map((result) => [result.ruleId, result.level, result.kind])).toEqual([
      ["docs", "warning", "fail"],
      ["tests", "error", "fail"],
    ])
  })

  it("adds passes as kind pass with level none when asked", () => {
    const [run] = parse(renderSarif(verdict, { location: "a.ts", includePassed: true })).runs
    expect(run?.results.map((result) => [result.ruleId, result.level, result.kind])).toEqual([
      ["docs", "warning", "fail"],
      ["lint", "none", "pass"],
      ["tests", "error", "fail"],
    ])
  })

  it("puts the rationale first and the fix after it", () => {
    const [run] = parse(renderSarif(verdict, { location: "a.ts" })).runs
    expect(run?.results.map((result) => result.message.text)).toEqual([
      "1 link unreachable\n\nDocs: GUIDE.md#docs",
      "2 failing\nfoo.test.ts\n\nFix: npm test\nDocs: https://example.com/tests",
    ])
  })

  it("describes one rule per reported check, with the short and full descriptions code scanning requires and a help link only for an https docs link", () => {
    const [run] = parse(renderSarif(verdict, { location: "a.ts" })).runs
    expect(run?.tool.driver.rules).toEqual([
      {
        id: "docs",
        name: "docs",
        shortDescription: { text: "repo-contract check docs" },
        fullDescription: {
          text: 'Results of the repo-contract check "docs". Each message holds the check\'s rationale, then its fix command and docs link when it has them.',
        },
      },
      {
        id: "tests",
        name: "tests",
        shortDescription: { text: "repo-contract check tests" },
        fullDescription: {
          text: 'Results of the repo-contract check "tests". Each message holds the check\'s rationale, then its fix command and docs link when it has them.',
        },
        helpUri: "https://example.com/tests",
      },
    ])
    expect(run?.results.map((result) => result.ruleIndex)).toEqual([0, 1])
  })

  it("anchors every result at line 1 of the given file", () => {
    const [run] = parse(renderSarif(verdict, { location: "config/contract.mts" })).runs
    for (const result of expectNonEmpty(run?.results ?? [], "run?.results ?? []")) {
      expect(result.locations).toEqual([
        {
          physicalLocation: {
            artifactLocation: { uri: "config/contract.mts" },
            region: { startLine: 1 },
          },
        },
      ])
    }
  })

  it("names the tool, its home page and the version it is given", () => {
    const { driver } = parse(renderSarif(verdict, { location: "a.ts", toolVersion: "1.2.3" }))
      .runs[0]!.tool
    expect([driver.name, driver.informationUri, driver.version]).toEqual([
      "repo-contract",
      "https://maverickcer.github.io/repo-contract/",
      "1.2.3",
    ])
  })

  it("leaves the version out when none is given", () => {
    const { driver } = parse(renderSarif(verdict, { location: "a.ts" })).runs[0]!.tool
    expect("version" in driver).toBe(false)
  })

  it("writes an empty result list for a run with nothing to report", () => {
    const clean: Verdict = {
      version: 2,
      passed: true,
      checks: { lint: { outcome: "pass", rationale: "ok" } },
    }
    const log = parse(renderSarif(clean, { location: "a.ts" }))
    expect([log.runs[0]?.results, log.runs[0]?.tool.driver.rules]).toEqual([[], []])
    expect(validate(log), JSON.stringify(validate.errors)).toBe(true)
  })

  it.each([
    "",
    "/etc/passwd",
    "../outside.ts",
    "a/../../b.ts",
    "C:\\config.ts",
    "a\\b.ts",
    "file:///x",
  ])("refuses a location that is not a relative path inside the repository: %j", (location) => {
    expect(() => renderSarif(verdict, { location })).toThrow(
      new TypeError(
        `renderSarif: location must be a relative path inside the repository, written with "/", got ${JSON.stringify(location)}.`,
      ),
    )
  })

  describe("waived findings", () => {
    const waived = [
      {
        check: "SecurityDeps",
        id: "GHSA-aaaa-bbbb-cccc",
        justification: "Dev tool only; never shipped.",
        expires: "2027-03-01",
      },
      { check: "tests", id: "flaky-1", justification: "Quarantined until the fix lands." },
    ]
    const log = (extra = {}) =>
      JSON.parse(renderSarif(verdict, { location: "a.ts", waived, ...extra })) as {
        runs: {
          tool: { driver: { rules: { id: string }[] } }
          results: {
            ruleId: string
            ruleIndex: number
            level: string
            message: { text: string }
            suppressions?: { kind: string; status: string; justification: string }[]
            properties?: { exceptionId: string; expires?: string }
          }[]
        }[]
      }

    it("stays valid against the SARIF schema", () => {
      expect(validate(log()), JSON.stringify(validate.errors)).toBe(true)
    })

    it("writes each as an accepted external suppression with its justification", () => {
      const run = log().runs[0]
      const suppressed = run?.results.filter((r) => r.suppressions !== undefined)
      expect(suppressed?.map((r) => [r.ruleId, r.level, r.suppressions, r.properties])).toEqual([
        [
          "SecurityDeps",
          "warning",
          [
            {
              kind: "external",
              status: "accepted",
              justification: "Dev tool only; never shipped.",
            },
          ],
          { exceptionId: "GHSA-aaaa-bbbb-cccc", expires: "2027-03-01" },
        ],
        [
          "tests",
          "warning",
          [
            {
              kind: "external",
              status: "accepted",
              justification: "Quarantined until the fix lands.",
            },
          ],
          { exceptionId: "flaky-1" },
        ],
      ])
      expect(suppressed?.map((r) => r.message.text)).toEqual([
        "Waived by exception GHSA-aaaa-bbbb-cccc.",
        "Waived by exception flaky-1.",
      ])
    })

    it("points each at its check's rule, adding a rule for a check that reported nothing", () => {
      const run = log().runs[0]
      const rules = run?.tool.driver.rules.map((r) => r.id)
      expect(rules).toEqual(["docs", "tests", "SecurityDeps"])
      for (const result of expectNonEmpty(run?.results ?? [], "run?.results ?? []")) {
        expect(rules?.[result.ruleIndex]).toBe(result.ruleId)
      }
    })

    it("keeps the unsuppressed results unchanged", () => {
      const plain = JSON.parse(renderSarif(verdict, { location: "a.ts" })) as {
        runs: { results: unknown[] }[]
      }
      expect(log().runs[0]?.results.slice(0, 2)).toEqual(plain.runs[0]?.results)
    })

    it("rejects a waived finding with an empty id or justification", () => {
      for (const bad of [
        { check: "tests", id: "", justification: "x" },
        { check: "tests", id: "x", justification: "" },
        { check: "", id: "x", justification: "x" },
      ]) {
        expect(() => renderSarif(verdict, { location: "a.ts", waived: [bad] })).toThrow(
          new TypeError(
            "renderSarif: each waived finding needs a non-empty check, id and justification, got " +
              `${JSON.stringify(bad)}.`,
          ),
        )
      }
    })
  })

  describe("CWE weaknesses", () => {
    const risky: Verdict = {
      version: 2,
      passed: false,
      checks: {
        SecuritySecrets: { outcome: "fail", rationale: "1 secret" },
        SecurityDeps: { outcome: "warn", rationale: "1 advisory" },
        custom: { outcome: "fail", rationale: "bad" },
        lint: { outcome: "fail", rationale: "1 error" },
      },
    }
    interface Log {
      runs: {
        taxonomies?: { name: string; informationUri: string; taxa: { id: string }[] }[]
        tool: {
          driver: {
            rules: {
              id: string
              relationships?: {
                target: { id: string; toolComponent: { name: string } }
                kinds: string[]
              }[]
            }[]
          }
        }
      }[]
    }
    const read = (extra = {}) =>
      JSON.parse(renderSarif(risky, { location: "a.ts", ...extra })) as Log

    it("links the secrets and dependency checks to CWE-798 and CWE-1395 by default", () => {
      const run = read().runs[0]
      const links = Object.fromEntries(
        (run?.tool.driver.rules ?? []).map((r) => [
          r.id,
          r.relationships?.map((x) => [x.target.id, x.target.toolComponent.name, x.kinds]),
        ]),
      )
      expect(links).toEqual({
        SecurityDeps: [["1395", "CWE", ["superset"]]],
        SecuritySecrets: [["798", "CWE", ["superset"]]],
        custom: undefined,
        lint: undefined,
      })
      expect(run?.taxonomies).toEqual([
        {
          name: "CWE",
          organization: "MITRE",
          informationUri: "https://cwe.mitre.org/",
          taxa: [{ id: "1395" }, { id: "798" }],
        },
      ])
    })

    it("takes more mappings, and replaces a default, from the weaknesses option", () => {
      const run = read({ weaknesses: { custom: [89, 79], SecuritySecrets: [259] } }).runs[0]
      const ids = Object.fromEntries(
        (run?.tool.driver.rules ?? []).map((r) => [r.id, r.relationships?.map((x) => x.target.id)]),
      )
      expect(ids).toEqual({
        SecurityDeps: ["1395"],
        SecuritySecrets: ["259"],
        custom: ["89", "79"],
        lint: undefined,
      })
      expect(run?.taxonomies?.[0]?.taxa).toEqual([
        { id: "1395" },
        { id: "259" },
        { id: "79" },
        { id: "89" },
      ])
    })

    it("stays valid against the SARIF schema", () => {
      expect(
        validate(read({ weaknesses: { custom: [79] } })),
        JSON.stringify(validate.errors),
      ).toBe(true)
    })

    it("writes no taxonomy when no reported check has a weakness", () => {
      const run = JSON.parse(renderSarif(verdict, { location: "a.ts" })) as Log
      expect(run.runs[0]?.taxonomies).toBeUndefined()
    })

    it("takes CWE-1, the lowest id", () => {
      const text = renderSarif(risky, { location: "a.ts", weaknesses: { custom: [1] } })
      expect((JSON.parse(text) as Log).runs).toHaveLength(1)
    })

    it("rejects a weakness id that is not a positive whole number", () => {
      for (const id of [0, -1, 1.5, Number.NaN]) {
        expect(() =>
          renderSarif(risky, { location: "a.ts", weaknesses: { custom: [id] } }),
        ).toThrow(
          new TypeError(
            `renderSarif: a CWE id is a positive whole number, such as 798, got ${String(id)} for check "custom".`,
          ),
        )
      }
    })
  })
})
