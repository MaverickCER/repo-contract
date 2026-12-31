import os from "node:os"
import { describe, expect, it } from "vitest"
import { systemConcurrency } from "../../../bin/system-concurrency.mjs"
import { getDefaultConcurrency } from "../../../src/execution/default-concurrency.js"

const GIB = 1024 ** 3

describe("systemConcurrency", () => {
  it("passes the machine's cores and total memory to the library, as runRepoContract does", () => {
    const seen: unknown[] = []
    const engine = {
      getDefaultConcurrency: (resources: { cores: number; memoryBytes: number }) => {
        seen.push(resources)
        return 7
      },
    }
    const result = systemConcurrency(engine, {
      availableParallelism: () => 4,
      totalmem: () => 123,
      freemem: () => 1,
    } as Parameters<typeof systemConcurrency>[1])
    expect(result).toBe(7)
    expect(seen).toEqual([{ cores: 4, memoryBytes: 123 }])
  })

  it.each([
    [2, 64 * GIB, 2],
    [4, 64 * GIB, 4],
    [16, 64 * GIB, 16],
    [16, 2 * GIB, 4],
  ])("on %i cores with %i bytes of memory it picks %i", (cores, memory, expected) => {
    const system = { availableParallelism: () => cores, totalmem: () => memory }
    expect(systemConcurrency({ getDefaultConcurrency }, system)).toBe(expected)
  })

  it("reads this machine by default", () => {
    const picked = systemConcurrency({ getDefaultConcurrency })
    expect(picked).toBeGreaterThanOrEqual(1)
    expect(picked).toBeLessThanOrEqual(os.availableParallelism())
  })
})
