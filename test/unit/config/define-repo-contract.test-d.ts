// Compile-time tests: tsc checks every expectTypeOf below (tsconfig.json includes test/), and vitest does not run
// this file at runtime (the unit config runs *.test.ts only), so a type test is never counted as a runtime test that
// asserted nothing (expect.requireAssertions).
import { describe, expectTypeOf, it } from "vitest"
import { defineRepoContract } from "../../../src/config/define-repo-contract.js"
import type {
  CheckDefinition,
  PolicyResult,
  RepoContractConfig,
  ValidatedCheckSchema,
} from "../../../src/types.js"
import { testEnv } from "../../helpers/test-env.js"
import { testSpawn } from "../../helpers/test-spawn.js"

const okPolicy = (): PolicyResult => ({ outcome: "pass", rationale: "ok" })

describe("defineRepoContract", () => {
  describe("dependsOn beside a policy that reads its context", () => {
    it("still types dependsOn as the config's own check ids, so an unknown id fails to compile", () => {
      interface Checks {
        readonly tests: CheckDefinition
        readonly mutation: CheckDefinition
      }
      type DependsOn = ValidatedCheckSchema<Checks>[string]["dependsOn"]
      expectTypeOf<DependsOn>().toEqualTypeOf<readonly ("tests" | "mutation")[] | undefined>()
      expectTypeOf<"test">().not.toExtend<NonNullable<DependsOn>[number]>()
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

  describe("env", () => {
    it("takes process.env with no cast", () => {
      expectTypeOf(process.env).toExtend<RepoContractConfig["env"]>()
    })

    it("takes a plain object, an undefined value included, for tests and hosts without process", () => {
      expectTypeOf<{ PATH: string; HOME: undefined }>().toExtend<RepoContractConfig["env"]>()
      expectTypeOf<{ COUNT: number }>().not.toExtend<RepoContractConfig["env"]>()
    })
  })
})
