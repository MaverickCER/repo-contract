import { describe, expect, it } from "vitest"
import { createSuppressionGovernanceCheck } from "../../../src/presets/suppression-governance.js"
import {
  evaluateFinding,
  suppressionPolicy,
} from "../../../src/presets/rules/suppression-governance-evidence.js"
import type { SuppressionGovernanceEvidence } from "../../../src/helpers/index.js"
import type { CheckEvidence } from "../../../src/types.js"
import { fakeCheckEvidence, fakeContext } from "./fixtures.js"
import {
  createAssignedMembers,
  runWithPollutedPrototype,
} from "../../helpers/polluted-prototype.js"

const REGISTRY = ".repo-contract/exceptions/disable-comments.json"
const GUIDE =
  "https://github.com/MaverickCER/repo-contract/blob/main/GUIDE.md#govern-suppression-comments"

const finding = (extra: Record<string, unknown> = {}) => ({
  id: "suppression:eslint:no-console:a.ts:1",
  domain: "eslint",
  rule: ["no-console"],
  file: "a.ts",
  line: 1,
  content: "eslint-disable-next-line no-console -- why",
  reason: "why",
  ...extra,
})

const record = (extra: Record<string, unknown> = {}) => ({
  id: "suppression:eslint:no-console:a.ts:1",
  version: 1 as const,
  justification: "The CLI prints to the terminal.",
  category: "intentional-deviation" as const,
  domain: "eslint",
  file: "a.ts",
  line: 1,
  rule: ["no-console"],
  verificationMethod: "static-reasoning" as const,
  ...extra,
})

function evidence(overrides: Record<string, unknown> = {}): SuppressionGovernanceEvidence {
  return {
    ok: true,
    registryPath: REGISTRY,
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
  options: Parameters<typeof createSuppressionGovernanceCheck>[0] = {},
) {
  const check = createSuppressionGovernanceCheck(options)
  const result = fakeCheckEvidence({
    exitCode: 0,
    output: { success: true, value, format: "json", raw: "" } as never,
    ...overrides,
  })
  return check.policy(fakeContext(result))
}

describe("createSuppressionGovernanceCheck options", () => {
  it("runs `repo-contract suppression-governance` over the whole project by default", () => {
    expect(createSuppressionGovernanceCheck().run).toEqual([
      "repo-contract",
      "suppression-governance",
      "--source",
      ".",
      "--registry",
      REGISTRY,
    ])
  })

  it("passes each folder and the registry it is given", () => {
    expect(
      createSuppressionGovernanceCheck({ sources: ["src", "test"], registry: "r/d.json" }).run,
    ).toEqual([
      "repo-contract",
      "suppression-governance",
      "--source",
      "src",
      "--source",
      "test",
      "--registry",
      "r/d.json",
    ])
  })

  it("reads JSON output", () => {
    expect(createSuppressionGovernanceCheck().output).toEqual({ format: "json" })
  })

  it("throws a TypeError naming the preset for a null options argument", () => {
    expect(() => createSuppressionGovernanceCheck(null as never)).toThrow(
      new TypeError("createSuppressionGovernanceCheck: options must be an object, got null."),
    )
  })

  it.each([
    [
      { sources: [] },
      "createSuppressionGovernanceCheck: sources must be a list of folders, got a list.",
    ],
    [
      { sources: "." },
      'createSuppressionGovernanceCheck: sources must be a list of folders, got ".".',
    ],
    [
      { sources: [""] },
      'createSuppressionGovernanceCheck: sources[0] must be a non-empty path, got "".',
    ],
    [
      { sources: ["../x"] },
      'createSuppressionGovernanceCheck: sources[0] must be a path inside the repository, got "../x".',
    ],
    [
      { registry: "" },
      'createSuppressionGovernanceCheck: registry must be a non-empty path, got "".',
    ],
    [
      { registry: "/etc/r.json" },
      'createSuppressionGovernanceCheck: registry must be a path inside the repository, got "/etc/r.json".',
    ],
    [
      { policy: null },
      "createSuppressionGovernanceCheck: policy must be an object of tools, got null.",
    ],
    [
      { policy: [] },
      "createSuppressionGovernanceCheck: policy must be an object of tools, got a list.",
    ],
    [
      { policy: "x" },
      'createSuppressionGovernanceCheck: policy must be an object of tools, got "x".',
    ],
  ])("throws a RangeError for %j", (options, message) => {
    expect(() => createSuppressionGovernanceCheck(options as never)).toThrow(
      new RangeError(message),
    )
  })
})

describe("createSuppressionGovernanceCheck policy", () => {
  it("passes when there are no suppressions", async () => {
    expect(await runWith(evidence())).toEqual({
      outcome: "pass",
      rationale:
        "0 suppression(s) tracked (0 newly scaffolded, 0 stale); 0 forbidden or under-justified.",
    })
  })

  it("passes a suppression whose record meets the policy", async () => {
    const f = finding()
    const result = await runWith(
      evidence({ findings: [f], activeExceptions: { [f.id]: record() } }),
    )
    expect(result.outcome).toBe("pass")
  })

  it("fails a scaffolded stub, naming the fields to fill in, with a fix", async () => {
    const f = finding()
    const stub = record({ justification: "", category: "", verificationMethod: "" })
    const result = await runWith(
      evidence({ findings: [f], activeExceptions: { [f.id]: stub }, scaffoldedIds: [f.id] }),
    )
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain(
      `Scaffolded 1 stub(s) in ${REGISTRY}: fill in "justification" (and "category"/"verificationMethod").`,
    )
    expect(result.rationale).toContain("missing: justification, category, verificationMethod")
    expect(result.fix).toEqual({ docs: GUIDE })
  })

  it("takes no required field from a polluted Object.prototype", () => {
    const bare = record()
    Reflect.deleteProperty(bare, "justification")
    const f = finding()
    const outcome = runWithPollutedPrototype(
      createAssignedMembers({ justification: "Planted by another library." }),
      () => evaluateFinding(f, bare, suppressionPolicy),
    )
    expect(outcome).toMatchObject({
      ok: true,
      value: { verdict: "insufficient", missing: ["justification"] },
    })
  })

  it("fails a forbidden suppression whatever its record says", async () => {
    const f = finding({
      id: "suppression:typescript:@ts-ignore:a.ts:1",
      domain: "typescript",
      rule: ["@ts-ignore"],
    })
    const r = record({ id: f.id, domain: "typescript", rule: ["@ts-ignore"] })
    const result = await runWith(evidence({ findings: [f], activeExceptions: { [f.id]: r } }))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("forbidden by policy")
    expect(result.fix).toEqual({ docs: GUIDE })
  })

  it("fails a stale record", async () => {
    const result = await runWith(evidence({ staleExceptions: [record()] }))
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("Stale exception")
    expect(result.fix).toEqual({ docs: GUIDE })
  })

  it("fails when the scan could not finish, listing the registry errors", async () => {
    const result = await runWith({
      ok: false,
      error: `${REGISTRY} failed to load and was left unchanged.`,
      registryValidationErrors: ["exceptions[0].line must be a positive integer"],
    })
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toBe(
      `${REGISTRY} failed to load and was left unchanged.\n- exceptions[0].line must be a positive integer`,
    )
    expect(result.fix).toEqual({ docs: GUIDE })
  })

  it("judges against the policy it is given", async () => {
    const f = finding()
    const stub = record({ justification: "", category: "", verificationMethod: "" })
    const lenient = { eslint: { default: { mode: "allowed" as const } } }
    const value = evidence({ findings: [f], activeExceptions: { [f.id]: stub } })
    expect((await runWith(value, {}, { policy: lenient })).outcome).toBe("pass")
    expect((await runWith(value)).outcome).toBe("fail")
  })

  it("uses the documented default policy", () => {
    expect(suppressionPolicy.typescript?.rules?.["@ts-ignore"]).toEqual({ mode: "forbidden" })
    expect(suppressionPolicy.typescript?.rules?.["@ts-nocheck"]).toEqual({ mode: "forbidden" })
    expect(suppressionPolicy.coverage?.rules?.["*-ignore-file"]).toEqual({ mode: "forbidden" })
    expect(suppressionPolicy.stryker?.rules?.all).toEqual({ mode: "forbidden" })
    expect(suppressionPolicy.eslint?.rules?.["security/*"]).toEqual({ mode: "forbidden" })
  })

  it("fails on output that is not the scan's evidence, quoting what the command printed", async () => {
    const result = await runWith(undefined, {
      output: { success: false, error: "bad" } as never,
      exitCode: 1,
      stderr: "no typescript",
    })
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toBe(
      "The suppression scan did not print valid JSON evidence. Run `repo-contract suppression-governance` and read its error. It needs typescript 6 or earlier installed:\nno typescript",
    )
    expect(result.fix).toEqual({ docs: GUIDE })
  })

  it.each([
    [null],
    ["text"],
    [{ ok: "yes" }],
    [{ ok: false }],
    [{ ok: false, error: 1 }],
    [
      {
        ok: true,
        registryPath: 1,
        findings: [],
        activeExceptions: {},
        staleExceptions: [],
        scaffoldedIds: [],
      },
    ],
    [
      {
        ok: true,
        registryPath: "r",
        findings: {},
        activeExceptions: {},
        staleExceptions: [],
        scaffoldedIds: [],
      },
    ],
    [
      {
        ok: true,
        registryPath: "r",
        findings: [],
        activeExceptions: null,
        staleExceptions: [],
        scaffoldedIds: [],
      },
    ],
    [
      {
        ok: true,
        registryPath: "r",
        findings: [],
        activeExceptions: {},
        staleExceptions: {},
        scaffoldedIds: [],
      },
    ],
    [
      {
        ok: true,
        registryPath: "r",
        findings: [],
        activeExceptions: {},
        staleExceptions: [],
        scaffoldedIds: "",
      },
    ],
  ])("rejects evidence with a wrong shape %j", async (bad) => {
    const result = await runWith(bad)
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("did not print valid JSON evidence")
  })

  it("fails when the process was killed, without reading its output", async () => {
    const result = await runWith(evidence(), { status: "signaled", signal: "SIGKILL" })
    expect(result.outcome).toBe("fail")
    expect(result.rationale).toContain("The suppression scan was terminated by signal SIGKILL")
    expect(result.fix).toEqual({ docs: GUIDE })
  })
})
