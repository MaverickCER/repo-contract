// Compile-time tests: tsc checks this file (tsconfig.json includes test/); vitest does not run it.
import { describe, expectTypeOf, it } from "vitest"
import {
  type ExceptionRegistryRecord,
  serializeExceptionRegistry,
} from "../../../src/helpers/reconcile-exceptions.js"
import { updateExceptionRegistry } from "../../../src/helpers/update-exception-registry.js"
import { writeExceptionRegistry } from "../../../src/helpers/write-exception-registry.js"
import type { StandardSchemaV1 } from "../../../src/standard-schema/types.js"

// An `interface` has no implicit index signature, so it is not assignable to `Record<string, unknown>`.
interface Waiver {
  readonly id: string
  readonly owner: string
}

declare const schema: StandardSchemaV1<unknown, readonly Waiver[]>
declare const waivers: readonly Waiver[]

describe("exception registry record types", () => {
  it("accept a record typed with an interface", () => {
    expectTypeOf(
      updateExceptionRegistry({
        path: "x.json",
        schema,
        update: (records): readonly Waiver[] => records,
      }),
    ).toExtend<Promise<unknown>>()
    expectTypeOf(writeExceptionRegistry).toBeCallableWith({ path: "x.json", records: waivers })
    expectTypeOf(serializeExceptionRegistry).toBeCallableWith(waivers)
  })

  it("still refuses a record without a string id", () => {
    expectTypeOf<{ readonly owner: string }>().not.toExtend<ExceptionRegistryRecord>()
    expectTypeOf<{ readonly id: number }>().not.toExtend<ExceptionRegistryRecord>()
    expectTypeOf<Waiver>().toExtend<ExceptionRegistryRecord>()
  })
})
