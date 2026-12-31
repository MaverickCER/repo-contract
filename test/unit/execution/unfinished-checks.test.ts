import { describe, expect, it } from "vitest"
import { unfinishedChecks } from "../../../src/execution/unfinished-checks.js"
import type { CheckExecutionEntry } from "../../../src/execution/run-checks.js"
import type { CheckDefinition, CheckEvidence, CheckStatus } from "../../../src/types.js"

const definition: CheckDefinition = {
  run: ["x"],
  policy: () => ({ outcome: "pass", rationale: "" }),
}

function entry(
  id: string,
  status: CheckStatus,
  extra?: Partial<CheckEvidence>,
): CheckExecutionEntry {
  return [
    id,
    definition,
    {
      command: "x",
      args: [],
      startedAt: "",
      completedAt: "",
      durationMs: 0,
      exitCode: null,
      signal: null,
      stdout: "",
      stderr: "",
      status,
      ...extra,
    },
  ]
}

describe("unfinishedChecks", () => {
  it("names a check that was aborted or killed with the host", () => {
    const entries = [
      entry("done", "completed"),
      entry("cancelled", "aborted"),
      entry("killed", "host_terminated"),
    ]
    expect(unfinishedChecks(entries)).toEqual(["cancelled", "killed"])
  })

  it("keeps declaration order", () => {
    const entries = [entry("z", "aborted"), entry("a", "aborted")]
    expect(unfinishedChecks(entries)).toEqual(["z", "a"])
  })

  it("leaves out a check skipped by fail-fast, which was a choice", () => {
    expect(unfinishedChecks([entry("slow", "aborted", { skipReason: "fail-fast" })])).toEqual([])
  })

  it.each<CheckStatus>(["completed", "timed_out", "signaled", "spawn_error"])(
    "leaves out a %s check, which reached its own end",
    (status) => {
      expect(unfinishedChecks([entry("c", status)])).toEqual([])
    },
  )
})
