import { describe, expect, it } from "vitest"
import { recordRunTrace } from "../../../src/report/trace-run.js"
import type { TraceSpan, TraceTracer } from "../../../src/report/trace-run.js"
import { createHiddenMembers, runWithPollutedPrototype } from "../../helpers/polluted-prototype.js"
import type { CheckEvidence, Evidence, PolicyResult, Verdict } from "../../../src/types.js"

interface Recorded {
  name: string
  kind: number | undefined
  startTime: Date | undefined
  attributes: Record<string, string | number | boolean>
  context: unknown
  status?: { code: number; message?: string }
  endTime?: Date
}

/** A tracer that records every span it starts, standing in for `@opentelemetry/api`. */
function recorder() {
  const spans: Recorded[] = []
  const tracer: TraceTracer = {
    startSpan(name, options = {}, context) {
      const span: Recorded = {
        name,
        kind: options.kind,
        startTime: options.startTime,
        attributes: { ...options.attributes },
        context,
      }
      spans.push(span)
      const handle: TraceSpan = {
        setAttribute: (key, value) => {
          span.attributes[key] = value
        },
        setStatus: (status) => {
          span.status = status
        },
        end: (endTime) => {
          span.endTime = endTime
        },
      }
      return handle
    },
  }
  return { spans, tracer }
}

const at = (second: number) => `2026-12-23T10:00:${String(second).padStart(2, "0")}.000Z`

function check(
  status: CheckEvidence["status"],
  start: number,
  extra: Partial<CheckEvidence> = {},
): CheckEvidence {
  return {
    command: "node",
    args: ["-e", "secret-arg"],
    startedAt: at(start),
    completedAt: at(start + 1),
    durationMs: 1000,
    exitCode: status === "completed" ? 0 : null,
    signal: null,
    stdout: "tool output with a token",
    stderr: "",
    status,
    ...extra,
  }
}

function runOf(
  checks: Record<string, CheckEvidence>,
  results: Record<string, PolicyResult>,
  extra: { unfinished?: string[] } = {},
) {
  const passed = Object.values(results).every((result) => result.outcome !== "fail")
  const evidence = {
    version: 1,
    startedAt: at(0),
    completedAt: at(30),
    durationMs: 30000,
    checks,
  } as Evidence
  const verdict = {
    version: 2,
    passed: passed && extra.unfinished === undefined,
    checks: results,
    ...extra,
  } as Verdict
  return { evidence, verdict }
}

describe("recordRunTrace", () => {
  it("records the run as a SERVER span and each check as an INTERNAL child, at the evidence's times", () => {
    const { spans, tracer } = recorder()
    const parent = Symbol("context")
    const seen: TraceSpan[] = []
    recordRunTrace(
      runOf({ lint: check("completed", 1) }, { lint: { outcome: "pass", rationale: "clean" } }),
      {
        tracer,
        runId: "123",
        url: "https://ci.example/job/9",
        getSpanContext: (span) => (seen.push(span), parent),
      },
    )
    const [root, lint] = spans
    expect(seen).toHaveLength(1)
    expect(root).toMatchObject({
      name: "RUN repo-contract",
      kind: 1,
      startTime: new Date(at(0)),
      endTime: new Date(at(30)),
      context: undefined,
      attributes: {
        "cicd.pipeline.name": "repo-contract",
        "cicd.pipeline.action.name": "RUN",
        "cicd.pipeline.result": "success",
        "cicd.pipeline.run.id": "123",
      },
    })
    expect(root?.attributes).toStrictEqual({
      "cicd.pipeline.name": "repo-contract",
      "cicd.pipeline.action.name": "RUN",
      "cicd.pipeline.result": "success",
      "cicd.pipeline.run.id": "123",
    })
    expect(root?.status).toBeUndefined()
    expect(lint).toStrictEqual({
      name: "lint",
      kind: 0,
      startTime: new Date(at(1)),
      endTime: new Date(at(2)),
      context: parent,
      attributes: {
        "cicd.pipeline.task.name": "lint",
        "cicd.pipeline.task.run.id": "lint",
        "cicd.pipeline.task.run.result": "success",
        "cicd.pipeline.task.run.url.full": "https://ci.example/job/9",
      },
    })
  })

  it.each([
    [
      "a passing policy",
      check("completed", 1),
      { outcome: "pass", rationale: "ok" },
      "success",
      undefined,
    ],
    [
      "a warning",
      check("completed", 1),
      { outcome: "warn", rationale: "ok" },
      "success",
      undefined,
    ],
    [
      "a failing policy",
      check("completed", 1),
      { outcome: "fail", rationale: "bad" },
      "failure",
      "fail",
    ],
    [
      "a timeout",
      check("timed_out", 1),
      { outcome: "fail", rationale: "slow" },
      "timeout",
      "timed_out",
    ],
    [
      "a missing binary",
      check("spawn_error", 1),
      { outcome: "fail", rationale: "x" },
      "error",
      "spawn_error",
    ],
    [
      "a host kill",
      check("host_terminated", 1),
      { outcome: "fail", rationale: "x" },
      "error",
      "host_terminated",
    ],
    [
      "a fail-fast skip",
      check("aborted", 1, { skipReason: "fail-fast" }),
      { outcome: "fail", rationale: "x" },
      "skip",
      undefined,
    ],
    [
      "an interruption",
      check("aborted", 1),
      { outcome: "fail", rationale: "x" },
      "cancellation",
      undefined,
    ],
  ] as const)("maps %s to %s", (_label, evidence, result, expected, errorType) => {
    const { spans, tracer } = recorder()
    recordRunTrace(runOf({ one: evidence }, { one: result }), { tracer })
    const span = spans[1]
    expect(span?.attributes["cicd.pipeline.task.run.result"]).toBe(expected)
    expect(span?.attributes["error.type"]).toBe(errorType)
    expect(span?.status).toStrictEqual(
      errorType === undefined ? undefined : { code: 2, message: `one: ${expected}` },
    )
  })

  it("counts a check the run never judged as cancelled, and the run as cancelled", () => {
    const { spans, tracer } = recorder()
    recordRunTrace(runOf({ one: check("completed", 1) }, {}, { unfinished: ["one"] }), {
      tracer,
      pipelineName: "gate",
    })
    expect(spans[0]?.name).toBe("RUN gate")
    expect(spans[0]?.attributes["cicd.pipeline.result"]).toBe("cancellation")
    expect(spans[1]?.attributes["cicd.pipeline.task.run.result"]).toBe("cancellation")
  })

  it("marks a failed run as an error and writes no output, rationale or command line", () => {
    const { spans, tracer } = recorder()
    recordRunTrace(
      runOf({ one: check("completed", 1) }, { one: { outcome: "fail", rationale: "token=abc" } }),
      { tracer },
    )
    expect(spans[0]?.attributes["cicd.pipeline.result"]).toBe("failure")
    expect(spans[0]?.attributes["error.type"]).toBe("fail")
    expect(spans[0]?.status).toStrictEqual({ code: 2, message: "the verdict failed" })
    const text = JSON.stringify(spans)
    for (const leak of ["token=abc", "tool output", "secret-arg", "node"])
      expect(text).not.toContain(leak)
  })

  it("leaves the run span without a parent when no getSpanContext is given", () => {
    const { spans, tracer } = recorder()
    recordRunTrace(
      runOf({ one: check("completed", 1) }, { one: { outcome: "pass", rationale: "ok" } }),
      {
        tracer,
      },
    )
    expect(spans.map((span) => span.context)).toStrictEqual([undefined, undefined])
  })

  it("writes no run id or url attribute when none is given", () => {
    const { spans, tracer } = recorder()
    recordRunTrace(
      runOf({ one: check("completed", 1) }, { one: { outcome: "pass", rationale: "ok" } }),
      {
        tracer,
      },
    )
    expect(spans.map((span) => Object.keys(span.attributes))).toStrictEqual([
      ["cicd.pipeline.name", "cicd.pipeline.action.name", "cicd.pipeline.result"],
      ["cicd.pipeline.task.name", "cicd.pipeline.task.run.id", "cicd.pipeline.task.run.result"],
    ])
  })

  it.each([undefined, {}, { tracer: {} }])("refuses %j without a tracer", (options) => {
    expect(() => {
      recordRunTrace(runOf({}, {}), options as never)
    }).toThrow(new TypeError("recordRunTrace: options.tracer must have a startSpan function."))
  })

  it("takes a tracer whose startSpan lives on its class prototype", () => {
    const names: string[] = []
    class ClassTracer {
      startSpan(name: string): TraceSpan {
        names.push(name)
        return { setAttribute: () => undefined, setStatus: () => undefined, end: () => undefined }
      }
    }
    recordRunTrace(runOf({}, {}), { tracer: new ClassTracer() })
    expect(names).toEqual(["RUN repo-contract"])
  })

  it("takes no tracer from a polluted Object.prototype", () => {
    const { tracer } = recorder()
    const outcome = runWithPollutedPrototype(createHiddenMembers("tracer", tracer), () => {
      recordRunTrace(runOf({}, {}), {} as never)
    })
    expect(outcome.ok ? "no error" : String(outcome.error)).toBe(
      "TypeError: recordRunTrace: options.tracer must have a startSpan function.",
    )
  })
})
