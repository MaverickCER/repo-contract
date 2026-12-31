import { describe, expect, it } from "vitest"
import {
  DEFAULT_CHECK_MEMORY_BYTES,
  getDefaultConcurrency,
  machineConcurrency,
} from "../../../src/execution/default-concurrency.js"

const GIB = 1024 ** 3

describe("getDefaultConcurrency", () => {
  it("uses every core when memory is plentiful", () => {
    expect(getDefaultConcurrency({ cores: 4, memoryBytes: 64 * GIB })).toBe(4)
    expect(getDefaultConcurrency({ cores: 16, memoryBytes: 64 * GIB })).toBe(16)
    expect(getDefaultConcurrency({ cores: 2, memoryBytes: 64 * GIB })).toBe(2)
  })

  it("is limited by memory when each check is given the default share", () => {
    expect(getDefaultConcurrency({ cores: 16, memoryBytes: 3 * DEFAULT_CHECK_MEMORY_BYTES })).toBe(
      3,
    )
  })

  it("rounds the memory limit down", () => {
    expect(
      getDefaultConcurrency({ cores: 16, memoryBytes: 3.9 * DEFAULT_CHECK_MEMORY_BYTES }),
    ).toBe(3)
  })

  it("honours a memory share per check", () => {
    expect(
      getDefaultConcurrency({ cores: 16, memoryBytes: 8 * GIB, checkMemoryBytes: 2 * GIB }),
    ).toBe(4)
  })

  it("never goes below one", () => {
    expect(getDefaultConcurrency({ cores: 8, memoryBytes: 0 })).toBe(1)
    expect(getDefaultConcurrency({ cores: 0, memoryBytes: 64 * GIB })).toBe(1)
  })

  it("rounds a fractional core count down", () => {
    expect(getDefaultConcurrency({ cores: 3.7, memoryBytes: 64 * GIB })).toBe(3)
  })

  it.each([
    { cores: Number.NaN, memoryBytes: GIB },
    { cores: 4, memoryBytes: Number.NaN },
    { cores: 4, memoryBytes: 8 * GIB, checkMemoryBytes: 0 },
    { cores: -1, memoryBytes: GIB },
  ])("refuses the unusable input %j", (input) => {
    expect(() => getDefaultConcurrency(input)).toThrow(RangeError)
  })

  it("names the input to fix", () => {
    expect(() => getDefaultConcurrency({ cores: Number.NaN, memoryBytes: GIB })).toThrow(
      "cores must be a number of at least 0",
    )
    expect(() => getDefaultConcurrency({ cores: 4, memoryBytes: -1 })).toThrow(
      "memoryBytes must be a number of at least 0",
    )
    expect(() =>
      getDefaultConcurrency({ cores: 4, memoryBytes: GIB, checkMemoryBytes: 0 }),
    ).toThrow("checkMemoryBytes must be a number above 0")
  })
})

describe("machineConcurrency", () => {
  const refused = (name: string) => () => {
    const error = new Error('Requires sys access to "systemMemoryInfo"')
    error.name = name
    throw error
  }

  it("reads the cores and total memory the system reports", () => {
    expect(machineConcurrency({ availableParallelism: () => 16, totalmem: () => 64 * GIB })).toBe(
      16,
    )
    expect(machineConcurrency({ availableParallelism: () => 16, totalmem: () => 2 * GIB })).toBe(4)
  })

  it.each(["NotCapable", "PermissionDenied"])(
    "runs one check per core when the runtime refuses the memory read with %s",
    (name) => {
      expect(machineConcurrency({ availableParallelism: () => 12, totalmem: refused(name) })).toBe(
        12,
      )
    },
  )

  it("throws any other error from the memory read unchanged", () => {
    const broken = new TypeError("totalmem is not a function")
    expect(() =>
      machineConcurrency({
        availableParallelism: () => 4,
        totalmem: () => {
          throw broken
        },
      }),
    ).toThrow(broken)
    expect(() =>
      machineConcurrency({ availableParallelism: () => 4, totalmem: refused("Error") }),
    ).toThrow('Requires sys access to "systemMemoryInfo"')
  })
})
