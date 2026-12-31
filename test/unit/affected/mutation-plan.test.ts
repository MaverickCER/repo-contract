import { describe, expect, it } from "vitest"
import {
  MAX_MUTATION_SHARDS,
  MUTATION_SHARD_BYTES,
  getMeasuredFileCosts,
  getMutationShardCount,
  planMutationShards,
  createShardMatrix,
} from "../../../src/affected/index.js"
import type { MutatedFile } from "../../../src/affected/index.js"

const KIB = 1024

describe("getMutationShardCount", () => {
  it("sizes one shard per 64 KiB of mutated source", () => {
    expect(MUTATION_SHARD_BYTES).toBe(65_536)
    expect(MAX_MUTATION_SHARDS).toBe(256)
    expect(getMutationShardCount({ bytes: 1, files: 10 })).toBe(1)
    expect(getMutationShardCount({ bytes: 65_536, files: 10 })).toBe(1)
    expect(getMutationShardCount({ bytes: 65_537, files: 10 })).toBe(2)
    expect(getMutationShardCount({ bytes: 5 * 65_536, files: 10 })).toBe(5)
  })

  it("plans one shard for files that are all empty", () => {
    expect(getMutationShardCount({ bytes: 0, files: 3 })).toBe(1)
  })

  it("is 0 with no files", () => {
    expect(getMutationShardCount({ bytes: 0, files: 0 })).toBe(0)
  })

  it("never plans more shards than files", () => {
    expect(getMutationShardCount({ bytes: 100 * 65_536, files: 3 })).toBe(3)
  })

  it("never plans more than 256 shards", () => {
    expect(getMutationShardCount({ bytes: 1000 * 65_536, files: 1000 })).toBe(256)
    expect(getMutationShardCount({ bytes: 256 * 65_536 + 1, files: 300 })).toBe(256)
  })

  it.each([
    [{ bytes: -1, files: 1 }, "bytes"],
    [{ bytes: 1.5, files: 1 }, "bytes"],
    [{ bytes: Number.NaN, files: 1 }, "bytes"],
    [{ bytes: Number.POSITIVE_INFINITY, files: 1 }, "bytes"],
    [{ bytes: 1, files: -1 }, "files"],
    [{ bytes: 1, files: 0.5 }, "files"],
    [{ bytes: 1, files: 0 }, "files"],
  ])("rejects %j", (input, name) => {
    expect(() => getMutationShardCount(input)).toThrow(RangeError)
    expect(() => getMutationShardCount(input)).toThrow(name)
  })
})

describe("planMutationShards", () => {
  const files: MutatedFile[] = [
    { path: "src/big.ts", bytes: 100 * KIB },
    { path: "src/mid.ts", bytes: 60 * KIB },
    { path: "src/small.ts", bytes: 30 * KIB },
    { path: "src/tiny.ts", bytes: 2 * KIB },
  ]

  it("weights files by size and gives a matching matrix", () => {
    const plan = planMutationShards(files)
    expect(plan.files).toBe(4)
    expect(plan.bytes).toBe(192 * KIB)
    expect(plan.count).toBe(3)
    expect(plan.plan).toEqual({
      count: 3,
      shards: [["src/big.ts"], ["src/mid.ts"], ["src/small.ts", "src/tiny.ts"]],
      weightsMs: [100 * KIB, 60 * KIB, 32 * KIB],
    })
    expect(plan.matrix).toEqual(createShardMatrix(3))
  })

  it("plans nothing when nothing is mutated", () => {
    expect(planMutationShards([])).toEqual({
      files: 0,
      bytes: 0,
      count: 0,
      plan: { count: 0, shards: [], weightsMs: [] },
      matrix: { include: [] },
    })
  })

  it("plans one shard for one empty file", () => {
    expect(planMutationShards([{ path: "src/a.ts", bytes: 0 }])).toMatchObject({
      count: 1,
      plan: { shards: [["src/a.ts"]], weightsMs: [0] },
    })
  })

  it("rejects a file listed twice", () => {
    const twice = [...files, { path: "src/tiny.ts", bytes: 2 * KIB }]
    expect(() => planMutationShards(twice)).toThrow(RangeError)
    expect(() => planMutationShards(twice)).toThrow("src/tiny.ts")
  })

  it.each([[-1], [0.5], [Number.NaN]])("rejects a size of %d bytes", (bytes) => {
    expect(() => planMutationShards([{ path: "src/a.ts", bytes }])).toThrow(RangeError)
    expect(() => planMutationShards([{ path: "src/a.ts", bytes }])).toThrow("src/a.ts")
  })

  it("rejects an empty path", () => {
    expect(() => planMutationShards([{ path: "", bytes: 1 }])).toThrow(RangeError)
    expect(() => planMutationShards([{ path: "", bytes: 1 }])).toThrow(
      "A mutated file needs a path.",
    )
  })
})

describe("getMeasuredFileCosts", () => {
  const report = {
    files: {
      "a.ts": {
        mutants: [
          { status: "Killed", testsCompleted: 5 },
          { status: "Killed", testsCompleted: 7 },
        ],
      },
      "b.ts": { mutants: [{ status: "NoCoverage", testsCompleted: 0 }, { status: "Survived" }] },
      "c.ts": { mutants: [] },
    },
  }

  it("sums the tests each file's mutants ran, counting one when the report does not say", () => {
    expect(getMeasuredFileCosts(report)).toEqual({
      ok: true,
      costs: { "a.ts": 12, "b.ts": 1, "c.ts": 0 },
    })
  })

  it("says why a report cannot be read", () => {
    const result = getMeasuredFileCosts({})
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain('"files" object')
  })
})

describe("planMutationShards with measured costs", () => {
  // Cost has nothing to do with size here: the biggest files are cheap and the small ones slow,
  // which is what splitting by bytes gets wrong. The sizes ask for 8 shards of about five files
  // each, so a measured plan has room to balance (measured: 1.02 of the mean, against 1.94 by bytes).
  const files: MutatedFile[] = Array.from({ length: 40 }, (_, index) => ({
    path: `src/f${String(index).padStart(2, "0")}.ts`,
    bytes: (40 - index) * 600,
  }))
  const costs = Object.fromEntries(
    files.map(({ path }, index) => [path, 1 + ((index * 37) % 23) * ((index % 5) + 1) * 3]),
  )
  const spread = (weights: readonly number[]): number =>
    Math.max(...weights) / (weights.reduce((a, b) => a + b, 0) / weights.length)
  const costOf = (shards: readonly (readonly string[])[]): number[] =>
    shards.map((shard) => shard.reduce((total, file) => total + (costs[file] ?? 0), 0))

  it("keeps the slowest shard within 20% of the mean", () => {
    const plan = planMutationShards(files, { costs })
    expect(plan.count).toBe(8)
    expect(spread(costOf(plan.plan.shards))).toBeLessThanOrEqual(1.2)
    expect(plan.plan.weightsMs).toEqual(costOf(plan.plan.shards))
  })

  it("beats splitting by bytes on the same report", () => {
    const measured = planMutationShards(files, { costs })
    const bySize = planMutationShards(files)
    expect(spread(costOf(measured.plan.shards))).toBeLessThan(spread(costOf(bySize.plan.shards)))
  })

  it("keeps the shard count the bytes ask for", () => {
    expect(planMutationShards(files, { costs }).count).toBe(planMutationShards(files).count)
  })

  it("splits by bytes when no file has a cost", () => {
    expect(planMutationShards(files, { costs: {} })).toEqual(planMutationShards(files))
  })

  it("weighs a file with no cost by its bytes at the measured cost per byte", () => {
    const plan = planMutationShards(
      [
        { path: "a.ts", bytes: 70_000 },
        { path: "b.ts", bytes: 70_000 },
        { path: "new.ts", bytes: 140_000 },
      ],
      { costs: { "a.ts": 10, "b.ts": 30, "gone.ts": 99 } },
    )
    // 40 over 140,000 measured bytes; new.ts has 140,000, so it weighs 40, not the mean of 20.
    expect([...plan.plan.weightsMs].sort((a, b) => a - b)).toEqual([10, 30, 40])
  })

  it("gives a file with no cost the mean of the others when the measured files hold no bytes", () => {
    const plan = planMutationShards(
      [
        { path: "a.ts", bytes: 0 },
        { path: "b.ts", bytes: 0 },
        { path: "new.ts", bytes: 140_000 },
      ],
      { costs: { "a.ts": 10, "b.ts": 30 } },
    )
    expect(plan.plan.weightsMs.reduce((a, b) => a + b, 0)).toBe(60)
  })
})
