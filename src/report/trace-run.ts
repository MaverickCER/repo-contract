import type { CheckEvidence, CheckSchema, Evidence, PolicyResult } from "../types.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { ownEntry, ownFields } from "../parsing/own-fields.js"
import type { RunVerdict } from "../run-repo-contract.js"

/**
 * The part of an OpenTelemetry `Span` that {@link recordRunTrace} calls. A span from `@opentelemetry/api` fits it.
 * @public
 */
export interface TraceSpan {
  /** Sets one attribute. */
  setAttribute(key: string, value: string | number | boolean): unknown
  /** Sets the status: `2` is `SpanStatusCode.ERROR`. */
  setStatus(status: { code: number; message?: string }): unknown
  /** Ends the span at the given time. */
  end(endTime?: Date): void
}

/**
 * The part of an OpenTelemetry `Tracer` that {@link recordRunTrace} calls. `trace.getTracer("repo-contract")` from
 * `@opentelemetry/api` fits it. repo-contract does not depend on OpenTelemetry: you pass the tracer in.
 * @public
 */
export interface TraceTracer {
  /** Starts a span: the OpenTelemetry `Tracer.startSpan(name, options, context)` signature. */
  startSpan(
    name: string,
    options?: {
      kind?: number
      startTime?: Date
      attributes?: Record<string, string | number | boolean>
    },
    context?: unknown,
  ): TraceSpan
}

/**
 * Options for {@link recordRunTrace}.
 * @public
 */
export interface TraceRunOptions {
  /** The tracer that records the spans. */
  readonly tracer: TraceTracer
  /**
   * Makes the context that sets a span as the parent, so each check's span sits under the run's span. With
   * `@opentelemetry/api`: `(span) => trace.setSpan(context.active(), span)`. Without it, the check spans have no
   * parent.
   * @defaultValue `undefined`
   */
  readonly getSpanContext?: (parent: TraceSpan) => unknown
  /**
   * `cicd.pipeline.name`, also the second word of the run span's name. Keep it low-cardinality.
   * @defaultValue `"repo-contract"`
   */
  readonly pipelineName?: string
  /**
   * `cicd.pipeline.run.id`, such as the CI provider's run id. Absent by default.
   * @defaultValue `undefined`
   */
  readonly runId?: string
  /**
   * `cicd.pipeline.task.run.url.full` for every check span, such as the CI job's URL. The convention requires it,
   * and repo-contract has no URL of its own to give. Absent by default.
   * @defaultValue `undefined`
   */
  readonly url?: string
}

/** `SpanKind` values from `@opentelemetry/api`. */
const KIND = { internal: 0, server: 1 } as const
/** `SpanStatusCode.ERROR` from `@opentelemetry/api`. */
const STATUS_ERROR = 2

/** Results the convention counts as errors, whose span gets an `ERROR` status and an `error.type`. */
const FAILED = new Set(["failure", "error", "timeout"])

/**
 * The `cicd.pipeline.task.run.result` value for one check.
 * @param result - the check's evidence.
 * @param judged - the check's policy result, absent when the run stopped first.
 * @returns the well-known value that applies.
 */
function taskResult(result: CheckEvidence, judged: PolicyResult | undefined): string {
  switch (result.status) {
    case "timed_out":
      return "timeout"
    case "aborted":
      return result.skipReason === "fail-fast" ? "skip" : "cancellation"
    case "spawn_error":
    case "host_terminated":
      return "error"
    default:
      return judged === undefined
        ? "cancellation"
        : judged.outcome === "fail"
          ? "failure"
          : judged.skipped === true
            ? "skip"
            : "success"
  }
}

/**
 * Records a finished run as OpenTelemetry spans, following the semantic conventions for CI/CD: one span for the
 * run (`RUN <pipelineName>`, kind `SERVER`) and, under it, one span per check (its id, kind `INTERNAL`), each at
 * the times the evidence recorded. A `warn` counts as `success`, and a check that judged nothing as `skip`. A failed check's span gets an `ERROR` status and
 * an `error.type`: `fail` for a failing policy, otherwise the check's `status`. No rationale, output or command
 * line goes into a span, so telemetry holds check ids, results and times only.
 * @remarks
 * repo-contract has no dependency on OpenTelemetry. Pass `trace.getTracer("repo-contract")` from
 * `@opentelemetry/api` as `tracer`, and `(span) => trace.setSpan(context.active(), span)` as `getSpanContext` so each
 * check's span is a child of the run's. Call it after the run, once: spans carry the times the evidence recorded,
 * not the time of the call. An unfinished run records `cancellation` as its result.
 * @param run - What `runRepoContract` returned.
 * @param run.evidence - The run's evidence: each check's status, start and end times.
 * @param run.verdict - The run's verdict: each check's outcome, and which checks did not finish.
 * @param options - The tracer and the attributes only the caller knows.
 * @throws {TypeError} When `options.tracer` has no `startSpan` function.
 * @example
 * ```ts
 * import { runRepoContract, recordRunTrace } from "repo-contract"
 * import type { TraceTracer } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * // With @opentelemetry/api: const tracer = trace.getTracer("repo-contract"). This one prints each span.
 * const tracer: TraceTracer = {
 *   startSpan: (name) => ({
 *     setAttribute: () => undefined,
 *     setStatus: () => undefined,
 *     end: () => console.log(`span ${name} ended`),
 *   }),
 * }
 * recordRunTrace(await runRepoContract(config), { tracer, runId: "local-1" })
 * ```
 * @see {@link https://opentelemetry.io/docs/specs/semconv/cicd/cicd-spans/ | OpenTelemetry CI/CD spans}
 * @public
 */
export function recordRunTrace<TChecks extends CheckSchema>(
  run: { readonly evidence: Evidence<TChecks>; readonly verdict: RunVerdict<TChecks> },
  options: TraceRunOptions,
): void {
  options = ownFields(options)
  // A JavaScript caller can pass anything, so the tracer is checked as data before it is used. `startSpan` is read
  // through the prototype chain: a tracer is usually a class instance whose methods live on its prototype.
  const given: unknown = options
  const tracerGiven = getIsObject(given) ? ownEntry(given, "tracer") : undefined
  if (!getIsObject(tracerGiven) || typeof Reflect.get(tracerGiven, "startSpan") !== "function") {
    throw new TypeError("recordRunTrace: options.tracer must have a startSpan function.")
  }
  const { tracer, getSpanContext, pipelineName = "repo-contract", runId, url } = options
  const unfinished = run.verdict.unfinished ?? []
  const pipelineResult =
    unfinished.length > 0 ? "cancellation" : run.verdict.passed ? "success" : "failure"

  const attributes: Record<string, string> = {
    "cicd.pipeline.name": pipelineName,
    "cicd.pipeline.action.name": "RUN",
    "cicd.pipeline.result": pipelineResult,
  }
  if (runId !== undefined) attributes["cicd.pipeline.run.id"] = runId
  if (pipelineResult === "failure") attributes["error.type"] = "fail"
  const root = tracer.startSpan(`RUN ${pipelineName}`, {
    kind: KIND.server,
    startTime: new Date(run.evidence.startedAt),
    attributes,
  })
  const parent = getSpanContext?.(root)

  const checks: Readonly<Record<string, CheckEvidence>> = run.evidence.checks
  const verdicts: Readonly<Record<string, PolicyResult | undefined>> = run.verdict.checks
  for (const [id, result] of Object.entries(checks)) {
    const judged = verdicts[id]
    const outcome = taskResult(result, judged)
    const task: Record<string, string> = {
      "cicd.pipeline.task.name": id,
      "cicd.pipeline.task.run.id": id,
      "cicd.pipeline.task.run.result": outcome,
    }
    if (url !== undefined) task["cicd.pipeline.task.run.url.full"] = url
    if (FAILED.has(outcome)) task["error.type"] = outcome === "failure" ? "fail" : result.status
    const span = tracer.startSpan(
      id,
      { kind: KIND.internal, startTime: new Date(result.startedAt), attributes: task },
      parent,
    )
    // The message names the result only: a rationale can quote tool output, which stays out of telemetry.
    if (FAILED.has(outcome)) span.setStatus({ code: STATUS_ERROR, message: `${id}: ${outcome}` })
    span.end(new Date(result.completedAt))
  }

  if (pipelineResult === "failure")
    root.setStatus({ code: STATUS_ERROR, message: "the verdict failed" })
  root.end(new Date(run.evidence.completedAt))
}
