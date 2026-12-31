import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { parse as parseYaml } from "yaml"
import { auditCiJobs, readCiJobsOptions } from "../../_ipc/ci-jobs.js"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

/**
 * The default branch's ruleset requires three status checks: `contract`, `lint` and `required`. GitHub
 * counts a skipped or cancelled required job as passing and cannot name a matrix job as one context,
 * so `required` is an aggregator that needs every other gate job and fails unless each finished
 * `success`. This test keeps that list complete: a job added to ci.yml that is not in
 * `jobs.required.needs` would otherwise become advisory without anyone deciding so.
 */

interface Job {
  readonly needs?: string | readonly string[]
  readonly if?: string
  readonly "continue-on-error"?: boolean | string
  readonly steps?: readonly {
    readonly name?: string
    readonly if?: string
    readonly run?: string
    readonly uses?: string
    readonly with?: Readonly<Record<string, string>>
    readonly env?: Readonly<Record<string, string>>
  }[]
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const workflowText = readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8")
const workflow = parseYaml(workflowText) as { jobs: Record<string, Job> }

/** Jobs that are required directly, the aggregator itself, or that run only after a merge to main. */
const NOT_AGGREGATED = new Set([
  "contract",
  "lint",
  "required",
  "pages-content",
  "deploy",
  "pr-title",
  // Node "current" is informational: a new Node release must not block a merge (see its comment).
  "verify-current",
])

const needsOf = (job: Job | undefined): readonly string[] =>
  job?.needs === undefined ? [] : typeof job.needs === "string" ? [job.needs] : job.needs

describe("ci.yml: the `required` aggregator stands for every gate job", () => {
  const required = workflow.jobs.required

  it("exists, runs whatever happened upstream, and fails on anything but success", () => {
    expect(required).toBeDefined()
    expect(required?.if).toBe("always()")
    const script = required?.steps?.[0]
    expect(script?.name).toBe("Every gate job succeeded")
  })

  it("needs every job that is neither required directly nor a post-merge job", () => {
    const expected = Object.keys(workflow.jobs).filter((id) => !NOT_AGGREGATED.has(id))
    const needs = needsOf(required)
    for (const id of expectNonEmpty(expected, "expected")) {
      expect(needs, `${id} must be in jobs.required.needs`).toContain(id)
    }
    expect(
      needs.filter((id) => NOT_AGGREGATED.has(id) && id !== "contract" && id !== "lint"),
    ).toEqual([])
  })

  // The standard's own audit (test/_ipc/ci-jobs.ts, the managed copy every package in the fleet enrols)
  // reads the same workflow. This repository keeps its test under test/unit/ because its Vitest categories
  // run only there, so the shared audit is called from here instead of from the template's location.
  it("passes the fleet's shared audit of the aggregator", () => {
    const manifest: unknown = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"))
    expect(auditCiJobs(workflowText, readCiJobsOptions(manifest))).toEqual([])
  })

  it("keeps `lint`, `contract` and `required`, the jobs the ruleset names", () => {
    expect(workflow.jobs.lint).toBeDefined()
    expect(workflow.jobs.contract).toBeDefined()
    expect(workflow.jobs.required).toBeDefined()
  })

  it("lets only the informational Node-current job continue on error", () => {
    for (const [id, job] of expectNonEmpty(
      Object.entries(workflow.jobs),
      "Object.entries(workflow.jobs)",
    )) {
      const tolerated = job["continue-on-error"] === true
      expect(tolerated, `${id} continue-on-error`).toBe(id === "verify-current")
    }
  })

  it("makes `contract` fail, not skip, when benchmark-pr, verify or lint fails", () => {
    const contract = workflow.jobs.contract
    expect(contract?.if).toBe("always()")
    const guard = contract?.steps?.[0]
    expect(guard?.name).toBe("benchmark-pr, verify and lint passed")
    expect(guard?.if).toContain("needs.verify.result != 'success'")
    expect(guard?.if).toContain("needs.lint.result != 'success'")
    expect(guard?.if).toContain(
      "(needs.benchmark-pr.result != 'success' && needs.benchmark-pr.result != 'skipped')",
    )
  })
})

/**
 * Names each job that runs on a runner but sets no positive whole `timeout-minutes`. A job that calls a
 * reusable workflow (`uses:`) cannot set one; the called workflow's jobs do.
 */
function listJobsWithoutTimeout(jobs: Readonly<Record<string, unknown>>): readonly string[] {
  return Object.entries(jobs)
    .filter(([, job]) => typeof job === "object" && job !== null && "runs-on" in job)
    .filter(([, job]) => {
      const minutes = (job as { readonly "timeout-minutes"?: unknown })["timeout-minutes"]
      return !(typeof minutes === "number" && Number.isInteger(minutes) && minutes > 0)
    })
    .map(([id]) => id)
}

describe("workflows: every job on a runner has a timeout", () => {
  const files = readdirSync(path.join(root, ".github/workflows")).filter((file) =>
    file.endsWith(".yml"),
  )

  it.each(expectNonEmpty(files, "files"))("%s", (file) => {
    const parsed = parseYaml(readFileSync(path.join(root, ".github/workflows", file), "utf8")) as {
      readonly jobs: Readonly<Record<string, unknown>>
    }
    expect(listJobsWithoutTimeout(parsed.jobs)).toEqual([])
  })

  it("names a job with no timeout, a zero, a fraction or a string, and skips a reusable call", () => {
    const jobs = {
      timed: { "runs-on": "ubuntu-latest", "timeout-minutes": 10 },
      untimed: { "runs-on": "ubuntu-latest" },
      zero: { "runs-on": "ubuntu-latest", "timeout-minutes": 0 },
      fraction: { "runs-on": "ubuntu-latest", "timeout-minutes": 1.5 },
      text: { "runs-on": "ubuntu-latest", "timeout-minutes": "10" },
      reusable: {
        uses: "owner/repo/.github/workflows/x.yml@0000000000000000000000000000000000000000",
      },
    }
    expect(listJobsWithoutTimeout(jobs)).toEqual(["untimed", "zero", "fraction", "text"])
  })
})

// Every error's `docs` link is a page the deploy writes; without this step the links would 404.
describe("ci.yml: pages-content publishes the error pages", () => {
  const steps = workflow.jobs["pages-content"]?.steps ?? []
  const render = steps.findIndex(
    (step) => step.run === "node scripts/render-error-catalog.mjs --pages docs",
  )
  const upload = steps.findIndex(
    (step) =>
      step.uses?.startsWith("actions/upload-artifact@") === true &&
      step.with?.name === "pages-content",
  )

  it("renders the pages, then uploads docs/errors/ with the rest of the Pages content", () => {
    expect(render).toBeGreaterThanOrEqual(0)
    expect(upload).toBeGreaterThan(render)
    expect((steps[upload]?.with?.path ?? "").split("\n").map((line) => line.trim())).toContain(
      "docs/errors/",
    )
  })
})
