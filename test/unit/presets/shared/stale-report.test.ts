// A report that is not there is left to the read that follows; one that is there but cannot be inspected fails now,
// naming the file and the code, instead of passing as "this run's report".
import { describe, expect, it } from "vitest"
import { staleReportFailure } from "../../../../src/presets/shared/tool-run.js"
import { fakeCheckEvidence } from "../fixtures.js"

const DOCS = "https://maverickcer.github.io/repo-contract/errors/REPO_CONTRACT.FS_UNREADABLE/"
const result = fakeCheckEvidence({ startedAt: "2026-01-01T00:00:10.000Z" })

/**
 * @param code - the own `code` the stat rejects with.
 * @returns a stat that rejects with it.
 */
const rejecting = (code?: string) => () =>
  Promise.reject(Object.assign(new Error("stat failed"), code === undefined ? {} : { code }))

describe("staleReportFailure", () => {
  it.each(["ENOENT", "ENOTDIR"])(
    "leaves a report that is not there (%s) to the read",
    async (code) => {
      expect(await staleReportFailure(rejecting(code), result, "Tool", "r.json")).toBeUndefined()
    },
  )

  it.each(["EACCES", "EIO", "ELOOP"])("fails, naming the file and code, on %s", async (code) => {
    expect(await staleReportFailure(rejecting(code), result, "Tool", "r.json")).toEqual({
      outcome: "fail",
      rationale:
        `REPO_CONTRACT_FS_UNREADABLE: cannot read r.json (${code}). It is there, but this run may not read it, so ` +
        `the check cannot judge it. Fix the file's permissions, then run again. ${DOCS}`,
    })
  })

  it("names a failure without its own code UNKNOWN", async () => {
    const verdict = await staleReportFailure(rejecting(), result, "Tool", "r.json")
    expect(verdict?.rationale).toContain("cannot read r.json (UNKNOWN)")
  })

  it("fails a report written before the run and passes one written during it", async () => {
    const before = Date.parse("2026-01-01T00:00:00.000Z")
    const during = Date.parse("2026-01-01T00:00:10.500Z")
    const stale = await staleReportFailure(
      async () => ({ mtimeMs: before }),
      result,
      "Tool",
      "r.json",
    )
    expect(stale?.rationale).toMatch(
      /^Tool wrote no report in this run: r\.json is from an earlier run\./,
    )
    expect(
      await staleReportFailure(async () => ({ mtimeMs: during }), result, "Tool", "r.json"),
    ).toBeUndefined()
  })
})
