import { describe, expect, it } from "vitest"
import { sortedChecks } from "../../../src/report/format-common.js"
import type { PolicyResult, Verdict } from "../../../src/types.js"

const result = (rationale: string): PolicyResult =>
  ({ outcome: "pass", rationale }) as unknown as PolicyResult

describe("sortedChecks", () => {
  it("orders checks by id in UTF-16 code unit order, whatever order they were added in", () => {
    const ids = ["b", "a+", "é", "a", "B"]
    const verdict = {
      checks: Object.fromEntries(ids.map((id) => [id, result(id)])),
    } as unknown as Verdict
    const sorted = sortedChecks(verdict)
    expect(sorted.map(([id]) => id)).toEqual(["B", "a", "a+", "b", "é"])
    expect(sorted.map(([id, check]) => [id, check.rationale])).toEqual(
      sorted.map(([id]) => [id, id]),
    )
  })
})
