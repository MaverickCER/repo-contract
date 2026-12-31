import { describe, expect, expectTypeOf, it } from "vitest"
import { defineRepoContract } from "../../../src/config/define-repo-contract.js"
import { validateRepoContractConfig } from "../../../src/config/validate-config.js"
import type { CheckEvidence, PolicyResult } from "../../../src/types.js"
import { testEnv } from "../../helpers/test-env.js"
import { testSpawn } from "../../helpers/test-spawn.js"

const okPolicy = (): PolicyResult => ({ outcome: "pass", rationale: "ok" })

describe("defineRepoContract", () => {
  it("returns the config unchanged (identity function, no validation, no cloning)", () => {
    const config = {
      checks: { tests: { run: "npm test", policy: okPolicy } },
      spawn: testSpawn,
      env: testEnv,
    }
    expect(defineRepoContract(config)).toBe(config)
  })

  it("does not throw for a structurally invalid config: validation happens in runRepoContract, not here", () => {
    // Cast to defineRepoContract's own parameter type (rather than a
    // hand-named one) so this stays a pure runtime-behavior test even as
    // that type gains compile-time constraints (e.g. ValidatedCheckSchema's
    // dependsOn checking): this test is deliberately bypassing them, not
    // exercising them.
    const malformed = {
      checks: { tests: { run: 5, policy: okPolicy } },
    } as unknown as Parameters<typeof defineRepoContract>[0]
    expect(() => {
      defineRepoContract(malformed)
    }).not.toThrow()
  })

  describe("dependsOn beside a policy that reads its context", () => {
    // A policy written as `({ result }) => ...` is context-sensitive: TypeScript types it after it
    // has inferred the checks. The dependsOn check must still see every sibling id then.
    it("accepts a sibling id when the dependent policy destructures result and dependencies", () => {
      const config = defineRepoContract({
        checks: {
          tests: {
            run: "npm test",
            policy: ({ result }) =>
              result.exitCode === 0
                ? { outcome: "pass", rationale: "ok" }
                : { outcome: "fail", rationale: "tests failed" },
          },
          mutation: {
            run: "npm run mutation",
            dependsOn: ["tests"],
            policy: ({ result, dependencies }) => {
              expectTypeOf(dependencies.tests).toEqualTypeOf<CheckEvidence | undefined>()
              return dependencies.tests?.exitCode === 0 && result.exitCode === 0
                ? { outcome: "pass", rationale: "ok" }
                : { outcome: "fail", rationale: "mutation or its tests failed" }
            },
          },
        },
        spawn: testSpawn,
        env: testEnv,
      })
      expect(config.checks.mutation.dependsOn).toEqual(["tests"])
    })

    it("leaves a self id to runRepoContract's validation, which refuses it", () => {
      const config = defineRepoContract({
        checks: {
          tests: {
            run: "npm test",
            dependsOn: ["tests"],
            policy: ({ result }) => ({
              outcome: result.exitCode === 0 ? "pass" : "fail",
              rationale: "x",
            }),
          },
        },
        spawn: testSpawn,
        env: testEnv,
      })
      expect(() => {
        validateRepoContractConfig(config)
      }).toThrow("dependsOn must not include the check's own id.")
    })
  })
})
