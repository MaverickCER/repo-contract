import { describe, expect, it } from "vitest"
import { createSecurityNetworkCheck } from "../../../src/presets/security-network.js"
import type { NetworkScanEvidence } from "../../../src/helpers/index.js"
import type { CheckEvidence } from "../../../src/types.js"
import { fakeCheckEvidence, fakeContext } from "./fixtures.js"
import {
  createAssignedMembers,
  runWithPollutedPrototype,
} from "../../helpers/polluted-prototype.js"

const REGISTRY = ".repo-contract/exceptions/security-network.json"

const record = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  version: 1 as const,
  justification: "Reviewed.",
  alternatives: "None fit.",
  remediation: "Remove when X lands.",
  method: "policy-rule" as const,
  exceptionType: "accepted-risk" as const,
  capability: "restricted-module-import" as const,
  file: "src/a.ts",
  line: 1,
  column: 1,
  ...extra,
})

const finding = (id = "security-network:restricted-module-import:src/a.ts:1:1") => ({
  id,
  file: "src/a.ts",
  line: 1,
  column: 1,
  capability: "restricted-module-import" as const,
  detail: 'Imports "node:http", which performs network I/O.',
})

function evidence(overrides: Partial<NetworkScanEvidence> = {}): NetworkScanEvidence {
  return {
    registryPath: REGISTRY,
    filesScanned: 3,
    findings: [],
    activeExceptions: {},
    staleExceptions: [],
    scaffoldedIds: [],
    ...overrides,
  }
}

function runWith(
  value: unknown,
  overrides: Partial<CheckEvidence> = {},
  options: Parameters<typeof createSecurityNetworkCheck>[0] = {},
) {
  const check = createSecurityNetworkCheck(options)
  const result = fakeCheckEvidence({
    exitCode: 0,
    output: { success: true, value, format: "json", raw: "" } as never,
    ...overrides,
  })
  return check.policy(fakeContext(result))
}

describe("createSecurityNetworkCheck options", () => {
  it("runs `repo-contract security-network` with its default folder and registry", () => {
    expect(createSecurityNetworkCheck().run).toEqual([
      "repo-contract",
      "security-network",
      "--source",
      "src",
      "--registry",
      REGISTRY,
    ])
  })

  it("passes each folder and the registry it is given", () => {
    expect(
      createSecurityNetworkCheck({ sources: ["src", "bin"], registry: "r/n.json" }).run,
    ).toEqual([
      "repo-contract",
      "security-network",
      "--source",
      "src",
      "--source",
      "bin",
      "--registry",
      "r/n.json",
    ])
  })

  it("reads JSON output", () => {
    expect(createSecurityNetworkCheck().output).toEqual({ format: "json" })
  })

  it.each([null, "x", 3, []])("throws a TypeError naming the preset for options %j", (bad) => {
    expect(() => createSecurityNetworkCheck(bad as never)).toThrow(
      new TypeError(
        `createSecurityNetworkCheck: options must be an object, got ${Array.isArray(bad) ? "a list" : bad === null ? "null" : typeof bad === "string" ? JSON.stringify(bad) : String(bad)}.`,
      ),
    )
  })

  it.each([
    [{ sources: [] }, "createSecurityNetworkCheck: sources must be a list of folders, got a list."],
    [
      { sources: "src" },
      'createSecurityNetworkCheck: sources must be a list of folders, got "src".',
    ],
    [{ sources: [""] }, 'createSecurityNetworkCheck: sources[0] must be a non-empty path, got "".'],
    [
      { sources: ["src", 3] },
      "createSecurityNetworkCheck: sources[1] must be a non-empty path, got 3.",
    ],
    [
      { sources: ["../x"] },
      'createSecurityNetworkCheck: sources[0] must be a path inside the repository, got "../x".',
    ],
    [
      { sources: ["/abs"] },
      'createSecurityNetworkCheck: sources[0] must be a path inside the repository, got "/abs".',
    ],
    [{ registry: "" }, 'createSecurityNetworkCheck: registry must be a non-empty path, got "".'],
    [
      { registry: "a/../../b.json" },
      'createSecurityNetworkCheck: registry must be a path inside the repository, got "a/../../b.json".',
    ],
  ])("throws a RangeError for %j", (options, message) => {
    expect(() => createSecurityNetworkCheck(options as never)).toThrow(new RangeError(message))
  })
})

describe("createSecurityNetworkCheck policy", () => {
  it("passes when no source file has a finding", async () => {
    expect(await runWith(evidence())).toEqual({
      outcome: "pass",
      rationale: "No prohibited network capability found across 3 file(s) under src/.",
    })
  })

  it("names every scanned folder in its message", async () => {
    const result = await runWith(evidence(), {}, { sources: ["src", "bin"] })
    expect(result.rationale).toBe(
      "No prohibited network capability found across 3 file(s) under src/, bin/.",
    )
  })

  it("passes a finding that has a complete record", async () => {
    const f = finding()
    const result = await runWith(
      evidence({ findings: [f], activeExceptions: { [f.id]: record(f.id) } }),
    )
    expect(result.outcome).toBe("pass")
    expect(result.rationale).toContain("1 finding(s)")
  })

  it("takes no required field from a polluted Object.prototype", async () => {
    const f = finding()
    const bare: Record<string, unknown> = record(f.id)
    Reflect.deleteProperty(bare, "justification")
    const outcome = await runWithPollutedPrototype(
      createAssignedMembers({ justification: "Planted by another library." }),
      async () =>
        await runWith(evidence({ findings: [f], activeExceptions: { [f.id]: bare as never } })),
    )
    expect(outcome.ok).toBe(true)
    const result = outcome.ok ? outcome.value : undefined
    expect(result?.outcome).toBe("fail")
    // The registry is validated again before any field is read, and a record without its own
    // justification fails there.
    expect(result?.rationale).toContain(
      "security-network evidence failed independent registry validation:",
    )
    expect(result?.rationale).toContain("justification")
  })

  it("fails a finding whose record is blank, naming the missing fields, with a fix", async () => {
    const f = finding()
    const stub = record(f.id, {
      justification: "",
      alternatives: "",
      remediation: "",
      method: "",
      exceptionType: "",
    })
    const result = await runWith(
      evidence({ findings: [f], activeExceptions: { [f.id]: stub }, scaffoldedIds: [f.id] }),
    )
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain(
      'src/a.ts:1:1 [restricted-module-import] Imports "node:http", which performs network I/O.: exception incomplete (missing: justification, alternatives, remediation, method, exceptionType)',
    )
    expect(result.rationale).toContain(REGISTRY)
    expect(result.fix).toEqual({
      docs: "https://github.com/MaverickCER/repo-contract/blob/main/GUIDE.md#report-network-capability-in-shipped-source",
    })
  })

  it("fails a stale record, naming it", async () => {
    const result = await runWith(
      evidence({
        staleExceptions: [record("security-network:restricted-module-import:src/a.ts:1:1")],
      }),
    )
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain(
      'Stale exception in .repo-contract/exceptions/security-network.json: "security-network:restricted-module-import:src/a.ts:1:1". Its finding is gone; delete this entry.',
    )
    expect(result.fix).toBeDefined()
  })

  it("fails a scan that read no file", async () => {
    const result = await runWith(evidence({ filesScanned: 0 }))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("zero files scanned under src/")
    expect(result.fix).toBeDefined()
  })

  it("fails when the registry could not be used", async () => {
    const result = await runWith(evidence({ registryError: ["bad json"] }))
    expect(result).toMatchObject({ outcome: "fail" })
    expect(result.rationale).toBe(
      `${REGISTRY} failed to load or reconcile and was left unchanged:\n- bad json`,
    )
    expect(result.fix).toBeDefined()
  })

  it("fails a finding with no record at all", async () => {
    const result = await runWith(evidence({ findings: [finding()] }))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("bijection")
    expect(result.fix).toBeDefined()
  })

  const ID = "security-network:restricted-module-import:src/a.ts:1:1"
  const OTHER = "security-network:restricted-module-import:src/a.ts:2:1"
  const RULE = `src/ must never perform network I/O directly. A reviewed exception requires a complete record in ${REGISTRY} (justification, alternatives, remediation, method, exceptionType).`
  const stale = (id: string): string =>
    `- Stale exception in ${REGISTRY}: ${JSON.stringify(id)}. Its finding is gone; delete this entry.`

  it.each<[string, Partial<NetworkScanEvidence>, readonly string[]]>([
    [
      "a finding listed twice, one with no record and a record with no finding",
      {
        findings: [finding(ID), finding(ID)],
        activeExceptions: { [OTHER]: record(OTHER, { line: 2 }) },
      },
      [
        "security-network evidence broke the findings <-> activeExceptions bijection:",
        "- evidence.findings contains duplicate ids.",
        `- finding ${JSON.stringify(ID)} has no active exception record.`,
        `- finding ${JSON.stringify(ID)} has no active exception record.`,
        `- active exception ${JSON.stringify(OTHER)} matches no finding.`,
      ],
    ],
    [
      "a finding listed twice under one record",
      { findings: [finding(ID), finding(ID)], activeExceptions: { [ID]: record(ID) } },
      [
        "security-network evidence broke the findings <-> activeExceptions bijection:",
        "- evidence.findings contains duplicate ids.",
      ],
    ],
    [
      "a stale record when nothing is found",
      { staleExceptions: [record(ID)] },
      [
        "No prohibited network capability found across 3 file(s) under src/, but the registry has stale records:",
        stale(ID),
      ],
    ],
    [
      "a stale record beside a finding that is permitted",
      {
        findings: [finding(ID)],
        activeExceptions: { [ID]: record(ID) },
        staleExceptions: [record(OTHER, { line: 2 })],
      },
      [
        "1 prohibited/unverifiable network capability finding(s) or stale record(s) across 3 file(s) scanned under src/:",
        stale(OTHER),
        RULE,
      ],
    ],
    [
      "an incomplete record beside a stale one",
      {
        findings: [finding(ID)],
        activeExceptions: { [ID]: record(ID, { remediation: "", method: "" }) },
        staleExceptions: [record(OTHER, { line: 2 })],
      },
      [
        "2 prohibited/unverifiable network capability finding(s) or stale record(s) across 3 file(s) scanned under src/:",
        '- src/a.ts:1:1 [restricted-module-import] Imports "node:http", which performs network I/O.: exception incomplete (missing: remediation, method)',
        stale(OTHER),
        RULE,
      ],
    ],
    [
      "a finding of a kind the policy does not name, whatever its record says",
      {
        findings: [{ ...finding(ID), capability: "new-kind" as never }],
        activeExceptions: { [ID]: record(ID) },
      },
      [
        "1 prohibited/unverifiable network capability finding(s) or stale record(s) across 3 file(s) scanned under src/:",
        '- src/a.ts:1:1 [new-kind] Imports "node:http", which performs network I/O.: forbidden by policy (no waiver path for this capability kind)',
        RULE,
      ],
    ],
    [
      "a record with two broken fields",
      { staleExceptions: [record(ID, { line: 0, column: 0 })] },
      [
        "security-network evidence failed independent registry validation:",
        "- exceptions[0].line must be a positive integer (got 0).",
        "- exceptions[0].column must be a positive integer (got 0).",
      ],
    ],
  ])("fails %s, line by line", async (_what, overrides, lines) => {
    const result = await runWith(evidence(overrides))
    expect(result.outcome).toBe("fail")
    expect(result.rationale.split("\n")).toEqual(lines)
  })

  it("fails on output that is not the scan's evidence, quoting what the command printed", async () => {
    const result = await runWith(undefined, {
      output: { success: false, error: "bad" } as never,
      exitCode: 1,
      stderr: "no typescript",
    })
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toBe(
      "The network scan did not print valid JSON evidence. Run `repo-contract security-network` and read its error. It needs typescript 6 or earlier installed:\nno typescript",
    )
    expect(result.fix).toBeDefined()
  })

  it.each([
    [{ registryPath: 1 }],
    [{ filesScanned: "3" }],
    [{ findings: {} }],
    [{ activeExceptions: null }],
    [{ staleExceptions: {} }],
    [{ scaffoldedIds: "" }],
    [null],
    ["text"],
  ])("rejects evidence with a wrong field %j", async (bad) => {
    const value = bad === null || typeof bad === "string" ? bad : { ...evidence(), ...bad }
    const result = await runWith(value)
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("did not print valid JSON evidence")
  })

  it("fails when the process timed out, without reading its output", async () => {
    const result = await runWith(evidence(), { status: "timed_out" })
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("The network scan did not finish")
    expect(result.fix).toBeDefined()
  })
})
