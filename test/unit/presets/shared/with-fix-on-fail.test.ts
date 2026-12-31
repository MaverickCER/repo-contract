import { describe, expect, it } from "vitest"
import { guideFix, withFixOnFail } from "../../../../src/presets/shared/with-fix-on-fail.js"
import type { CheckDefinitionConfig, PolicyResult } from "../../../../src/types.js"
import { fakeCheckEvidence, fakeContext } from "../fixtures.js"

const FIX = { docs: "https://example.test/guide#x" }
const context = fakeContext(fakeCheckEvidence())
const checkWith = (policy: CheckDefinitionConfig["policy"]): CheckDefinitionConfig => ({
  run: ["tool"],
  policy,
})

describe("withFixOnFail", () => {
  it("adds the fix to a failure that names none", async () => {
    const check = withFixOnFail(
      checkWith(() => ({ outcome: "fail", rationale: "bad" })),
      FIX,
    )
    expect(await check.policy(context)).toEqual({ outcome: "fail", rationale: "bad", fix: FIX })
  })

  it("adds the fix to an async failure", async () => {
    const check = withFixOnFail(
      checkWith(() => Promise.resolve({ outcome: "fail", rationale: "bad" })),
      FIX,
    )
    expect((await check.policy(context)).fix).toEqual(FIX)
  })

  it("keeps a fix the failure already names", async () => {
    const own: PolicyResult = { outcome: "fail", rationale: "bad", fix: { command: "npm run x" } }
    const check = withFixOnFail(
      checkWith(() => own),
      FIX,
    )
    expect(await check.policy(context)).toBe(own)
  })

  it.each(["pass", "warn"] as const)("leaves a %s result alone", async (outcome) => {
    const check = withFixOnFail(
      checkWith(() => ({ outcome, rationale: "fine" })),
      FIX,
    )
    expect(await check.policy(context)).toEqual({ outcome, rationale: "fine" })
  })

  it("keeps the rest of the check", () => {
    const check = withFixOnFail(
      { run: ["tool"], timeoutMs: 5, policy: () => ({ outcome: "pass", rationale: "ok" }) },
      FIX,
    )
    expect(check.run).toEqual(["tool"])
    expect(check.timeoutMs).toBe(5)
  })
})

describe("guideFix", () => {
  it("links the Guide heading", () => {
    expect(guideFix("presets")).toEqual({
      docs: "https://github.com/MaverickCER/repo-contract/blob/main/GUIDE.md#presets",
    })
  })
})
