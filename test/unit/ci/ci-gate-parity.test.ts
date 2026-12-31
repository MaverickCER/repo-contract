import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { parse as parseYaml } from "yaml"
import config from "../../../repo-contract.config.js"
import { CI_JOB_CHECKS, listChecksLeftToCiJobs } from "../../../scripts/ci-job-checks.mjs"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

/**
 * Every command a required CI job runs must also run in the local gate (`npm run contract`, which the
 * pre-push hook runs), or be named below with the reason it can only run in CI. Otherwise a pull request
 * can pass every local check and still fail a required job, as a script CI runs and the gate never
 * builds drifts from the API.
 *
 * Required jobs: `contract` and `lint`, which the ruleset requires directly, and every job the
 * `required` aggregator needs. An invocation is an npm script (`npm run x`, `npm test`), a script run
 * with node or tsx (`node scripts/x.mjs`), or an npx tool. The gate runs one when a contract check's
 * command runs it, or, for an npm script, when the script is `npm run contract -- <ids>` and every id
 * is a contract check, or the script's own command is one the gate runs.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")

/** Commands a required job runs that the gate covers with a different command, and how. */
const GATE_EQUIVALENTS: Readonly<
  Record<string, { readonly check: string; readonly reason: string }>
> = {
  "npm:format:check": {
    check: "format",
    reason:
      "the gate's format check writes the formatting (prettier --write .), so a tree that passed it passes prettier --check",
  },
  "npx:typescript@7 tsc": {
    check: "typescript-7",
    reason:
      "the gate runs the TypeScript 7 the lockfile pins (devDependency typescript-7) rather than a shared npx cache",
  },
}

/** Commands a required job runs that only CI can run, and why. */
const CI_ONLY: Readonly<Record<string, string>> = {
  "npm:test:runtimes": "needs Bun/Deno installed by CI",
  "npm:benchmark":
    "benchmark-pr measures on the CI runner: the committed figures must come from CI's machine, not a contributor's",
  "node:node_modules/@maverickcer/internal-package-contract/scripts/benchmark/render-summary.mjs":
    "benchmark-pr gates against the main branch's figures measured in the same CI run and posts the result to the pull request through the GitHub API",
  "node:node_modules/@maverickcer/internal-package-contract/scripts/benchmark/run-suite.mjs":
    "benchmark-pr measures the main branch in a CI-only worktree to compare against",
  "node:node_modules/@maverickcer/internal-package-contract/scripts/benchmark/append-history.mjs":
    "benchmark-pr appends CI's figures to the history and pushes them to the pull request branch",
}

interface Step {
  readonly run: string
}

/**
 * The run steps of one job, narrowed from parsed YAML.
 * @param job - a parsed job.
 * @returns its steps that have a run command.
 */
function runSteps(job: unknown): Step[] {
  if (typeof job !== "object" || job === null || !("steps" in job) || !Array.isArray(job.steps)) {
    return []
  }
  return job.steps.flatMap((step: unknown) =>
    typeof step === "object" && step !== null && "run" in step && typeof step.run === "string"
      ? [{ run: step.run }]
      : [],
  )
}

/**
 * The names of the jobs a job needs.
 * @param job - a parsed job.
 * @returns the needed job names.
 */
function needsOf(job: unknown): string[] {
  if (typeof job !== "object" || job === null || !("needs" in job)) return []
  const needs: unknown = job.needs
  if (typeof needs === "string") return [needs]
  return Array.isArray(needs)
    ? needs.filter((need): need is string => typeof need === "string")
    : []
}

/**
 * The invocations in a run command, as "npm:<script>", "node:<path>" or "npx:<tool>".
 * @param run - a step's run text.
 * @returns each invocation once.
 */
function invocationsIn(run: string): string[] {
  const text = run.replace(/\\\n\s*/g, " ")
  const found = new Set<string>()
  for (const match of text.matchAll(/\bnpm\s+(?:run(?:-script)?\s+([\w:.-]+)|(test)\b)/g)) {
    found.add(`npm:${match[1] ?? match[2] ?? ""}`)
  }
  for (const match of text.matchAll(
    /\b(?:node|tsx)\s+((?:scripts|bin|node_modules|benchmarks)\/[\w@./-]+)/g,
  )) {
    found.add(`node:${match[1] ?? ""}`)
  }
  for (const match of text.matchAll(/\bnpx\s+((?:--?[\w-]+(?:\s+[^\s-]\S*)?\s+)*)([\w@./-]+)/g)) {
    const tool = match[2] ?? ""
    if (tool === "node" || tool === "tsx") continue
    const pkg = /-p\s+(\S+)/.exec(match[1] ?? "")?.[1]
    found.add(`npx:${pkg === undefined ? tool : `${pkg} ${tool}`}`)
  }
  return [...found]
}

const workflow: unknown = parseYaml(
  readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8"),
)
const jobs: Record<string, unknown> =
  typeof workflow === "object" &&
  workflow !== null &&
  "jobs" in workflow &&
  typeof workflow.jobs === "object" &&
  workflow.jobs !== null
    ? Object.fromEntries(Object.entries(workflow.jobs))
    : {}
const requiredJobs = ["contract", "lint", ...needsOf(jobs.required)]

const manifest: unknown = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"))
const scripts: Record<string, string> =
  typeof manifest === "object" &&
  manifest !== null &&
  "scripts" in manifest &&
  typeof manifest.scripts === "object" &&
  manifest.scripts !== null
    ? Object.fromEntries(
        Object.entries(manifest.scripts).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      )
    : {}

const commandOf = new Map(
  Object.entries(config.checks).map(([id, check]) => [
    id,
    typeof check.run === "string" ? check.run : check.run.join(" "),
  ]),
)
const checkIds = new Set(commandOf.keys())
const gateCommands = [...commandOf.values()]

/**
 * Whether the gate runs an invocation.
 * @param invocation - an invocation from invocationsIn.
 * @param seen - npm scripts already followed, so a script that calls itself ends.
 * @returns true when a contract check runs it.
 */
function gateRuns(invocation: string, seen = new Set<string>()): boolean {
  const [kind, ...rest] = invocation.split(":")
  const name = rest.join(":")
  if (kind === "node") return gateCommands.some((command) => command.includes(name))
  if (kind !== "npm") return false
  // `npm run contract` is the gate itself; npm runs `precontract` (the build) before it.
  if (name === "contract" || name === "build") return true
  if (
    gateCommands.some((command) =>
      new RegExp(
        `(?:npm-script|npm run)\\s+${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s|$)`,
      ).test(command),
    )
  ) {
    return true
  }
  const body = scripts[name]
  if (body === undefined || seen.has(name)) return false
  seen.add(name)
  const viaContract = /^npm run contract -- ([\w\s-]+)$/.exec(body)
  if (viaContract)
    return (viaContract[1] ?? "")
      .trim()
      .split(/\s+/)
      .every((id) => checkIds.has(id))
  const inner = invocationsIn(body)
  return inner.length > 0 && inner.every((each) => gateRuns(each, seen))
}

const required = requiredJobs.flatMap((job) =>
  runSteps(jobs[job]).flatMap((step) =>
    invocationsIn(step.run).map((invocation) => ({ job, invocation })),
  ),
)

describe("every command a required CI job runs also runs in the local gate", () => {
  it("finds the required jobs and their commands", () => {
    expect(requiredJobs).toEqual(expect.arrayContaining(["contract", "lint", "verify", "examples"]))
    expectNonEmpty(required, "the required jobs' invocations")
  })

  it("has each one run by the gate, covered by an equivalent check, or named as CI-only", () => {
    const unmatched = required
      .filter(
        ({ invocation }) =>
          !gateRuns(invocation) && !(invocation in GATE_EQUIVALENTS) && !(invocation in CI_ONLY),
      )
      .map(({ job, invocation }) => `${job}: ${invocation}`)
    const listed = [...new Set(unmatched)]
    expect(listed, `not run by the gate:\n${listed.join("\n")}`).toEqual([])
  })

  it("names only real contract checks as equivalents", () => {
    const missing = Object.entries(GATE_EQUIVALENTS)
      .filter(([, { check }]) => !checkIds.has(check))
      .map(([invocation, { check }]) => `${invocation} -> ${check}`)
    expect(missing, `equivalents naming no check:\n${missing.join("\n")}`).toEqual([])
  })

  it("keeps no stale entry: each equivalent and CI-only command still runs in a required job", () => {
    const used = new Set(required.map(({ invocation }) => invocation))
    const stale = [...Object.keys(GATE_EQUIVALENTS), ...Object.keys(CI_ONLY)].filter(
      (invocation) => !used.has(invocation),
    )
    expect(stale, `stale entries:\n${stale.join("\n")}`).toEqual([])
  })
})

/**
 * Whether one check's command runs an invocation, directly or as its named equivalent.
 * @param id - the check id.
 * @param invocation - an invocation from invocationsIn.
 * @returns true when the check runs it.
 */
function checkRuns(id: string, invocation: string): boolean {
  const command = commandOf.get(id)
  if (command === undefined) return false
  if (GATE_EQUIVALENTS[invocation]?.check === id) return true
  const [kind, ...rest] = invocation.split(":")
  const name = rest.join(":")
  if (kind === "node") return command.includes(name)
  return kind === "npm" && new RegExp(`(?:npm-script|npm run) ${name}(?: |$)`).test(command)
}

describe("the checks CI leaves to a job of their own", () => {
  it("names real checks, each run by its required CI job", () => {
    const wrong = Object.entries(CI_JOB_CHECKS)
      .filter(
        ([id, job]) =>
          !requiredJobs.includes(job) ||
          !runSteps(jobs[job]).some((step) =>
            invocationsIn(step.run).some((invocation) => checkRuns(id, invocation)),
          ),
      )
      .map(([id, job]) => `${id} -> ${job}`)
    expect(Object.keys(CI_JOB_CHECKS).length).toBeGreaterThan(0)
    expect(wrong, `CI-job checks not run by their job:\n${wrong.join("\n")}`).toEqual([])
  })

  it("leaves them out only in GitHub Actions, and only when no check ids were asked for", () => {
    expect(listChecksLeftToCiJobs({ env: { GITHUB_ACTIONS: "true" }, requested: [] })).toEqual(
      Object.keys(CI_JOB_CHECKS),
    )
    expect(
      listChecksLeftToCiJobs({ env: { GITHUB_ACTIONS: "true" }, requested: ["examples"] }),
    ).toEqual([])
    expect(listChecksLeftToCiJobs({ env: {}, requested: [] })).toEqual([])
    expect(listChecksLeftToCiJobs({ env: { GITHUB_ACTIONS: "false" }, requested: [] })).toEqual([])
  })
})

describe("invocationsIn", () => {
  it("reads npm scripts, node and tsx scripts and npx tools, joining continued lines", () => {
    expect(
      invocationsIn(
        "npm ci\nnpm run build && npm test\nnpx node scripts/a.mjs unit\nnpx --yes -p typescript@7 tsc --noEmit\nnpx tsx node_modules/x/run.mjs \\\n  --out y",
      ).sort(),
    ).toEqual([
      "node:node_modules/x/run.mjs",
      "node:scripts/a.mjs",
      "npm:build",
      "npm:test",
      "npx:typescript@7 tsc",
    ])
  })
})
