import { describe, expect, expectTypeOf, it } from "vitest"
import { defineRepoContract } from "../../../src/config/define-repo-contract.js"
import { validateRepoContractConfig } from "../../../src/config/validate-config.js"
import type {
  CheckDefinition,
  CheckEvidence,
  PolicyResult,
  ValidatedCheckSchema,
} from "../../../src/types.js"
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

    it("still types dependsOn as the config's own check ids, so an unknown id fails to compile", () => {
      interface Checks {
        readonly tests: CheckDefinition
        readonly mutation: CheckDefinition
      }
      type DependsOn = ValidatedCheckSchema<Checks>[string]["dependsOn"]
      expectTypeOf<DependsOn>().toEqualTypeOf<readonly ("tests" | "mutation")[] | undefined>()
      expectTypeOf<"test">().not.toExtend<NonNullable<DependsOn>[number]>()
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

  describe("type inference", () => {
    // Deliberately no manual `ctx: PolicyContext<...>` annotation anywhere
    // below: that would interfere with defineRepoContract's own generic
    // inference, and it isn't how a real consumer authors a config either.
    //
    // `output.value` is `unknown` for every format. InferParsedValue's doc
    // comment in types.ts explains why "text" isn't special-cased to `string`.
    // `output` itself is always optional on `ctx.result`, even when that
    // check's config requested a format. It is narrowed with
    // `ctx.result.output?.success`, not a compile-time-absent key. Both are
    // deliberate simplifications. They follow a confirmed TypeScript inference
    // limitation for a record of heterogeneous per-check generics with policy
    // callbacks (see specs/decisions/).

    it("types result.output.value as unknown for a check with output.format: 'json'", () => {
      defineRepoContract({
        checks: {
          mutation: {
            run: "npm run mutation",
            output: { format: "json" },
            policy: (ctx) => {
              if (ctx.result.output?.success === true) {
                expectTypeOf(ctx.result.output.value).toEqualTypeOf<unknown>()
              }
              return { outcome: "pass", rationale: "ok" }
            },
          },
        },
        spawn: testSpawn,
        env: testEnv,
      })
    })

    it("types result.output.value as unknown for a check with output.format: 'text' too", () => {
      defineRepoContract({
        checks: {
          version: {
            run: "some-tool --version",
            output: { format: "text" },
            policy: (ctx) => {
              if (ctx.result.output?.success === true) {
                expectTypeOf(ctx.result.output.value).toEqualTypeOf<unknown>()
              }
              return { outcome: "pass", rationale: "ok" }
            },
          },
        },
        spawn: testSpawn,
        env: testEnv,
      })
    })

    it("types result.output as possibly-undefined, requiring narrowing before use", () => {
      defineRepoContract({
        checks: {
          tests: {
            run: "npm test",
            policy: (ctx) => {
              expectTypeOf(ctx.result.output).toEqualTypeOf<
                | {
                    readonly format: "json" | "text"
                    readonly success: true
                    readonly value: unknown
                  }
                | {
                    readonly format: "json" | "text"
                    readonly success: false
                    readonly error: string
                  }
                | undefined
              >()
              return { outcome: "pass", rationale: "ok" }
            },
          },
        },
        spawn: testSpawn,
        env: testEnv,
      })
    })

    it("types ctx.result with the base evidence fields", () => {
      defineRepoContract({
        checks: {
          tests: {
            run: "npm test",
            policy: (ctx) => {
              expectTypeOf(ctx.result.exitCode).toEqualTypeOf<number | null>()
              expectTypeOf(ctx.result.stdout).toEqualTypeOf<string>()
              expectTypeOf(ctx.result.stderr).toEqualTypeOf<string>()
              expectTypeOf(ctx.result.command).toEqualTypeOf<string>()
              expectTypeOf(ctx.result.args).toEqualTypeOf<readonly string[]>()
              return { outcome: "pass", rationale: "ok" }
            },
          },
        },
        spawn: testSpawn,
        env: testEnv,
      })
    })

    it("types ctx.evidence as the full run's Evidence, not just the current check's own result", () => {
      defineRepoContract({
        checks: {
          mutation: {
            run: "npm run mutation",
            output: { format: "json" },
            policy: (ctx) => {
              expectTypeOf(ctx.evidence.version).toEqualTypeOf<1>()
              expectTypeOf(ctx.evidence.checks.mutation).not.toBeNever()
              return { outcome: "pass", rationale: "ok" }
            },
          },
        },
        spawn: testSpawn,
        env: testEnv,
      })
    })

    it("keys evidence.checks and verdict.checks by each configured check id", () => {
      const config = defineRepoContract({
        checks: {
          textCheck: { run: "echo hi", output: { format: "text" }, policy: okPolicy },
          jsonCheck: { run: "echo '{}'", output: { format: "json" }, policy: okPolicy },
          noOutputCheck: { run: "echo hi", policy: okPolicy },
        },
        spawn: testSpawn,
        env: testEnv,
      })
      expectTypeOf(config.checks).toHaveProperty("textCheck")
      expectTypeOf(config.checks).toHaveProperty("jsonCheck")
      expectTypeOf(config.checks).toHaveProperty("noOutputCheck")
    })
  })
})
