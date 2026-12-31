import { parse } from "yaml"

/** One container image reference in a workflow that is not pinned by digest. */
export interface ImageProblem {
  /** Where it sits, such as `jobs.test.services.postgres.image` or `jobs.e2e.steps[2].run`. */
  readonly at: string
  readonly value: string
  readonly reason: string
}

const PINNED = /^[^\s$]+@sha256:[0-9a-f]{64}$/
const WHOLE_EXPRESSION = /^\$\{\{\s*([^}]*?)\s*\}\}$/
// Docker flags that take a value, so the image is the first argument after them.
const VALUE_FLAGS = new Set([
  "--name",
  "--publish",
  "-p",
  "--env",
  "-e",
  "--volume",
  "-v",
  "--network",
  "--entrypoint",
  "--workdir",
  "-w",
  "--user",
  "-u",
  "--platform",
  "--mount",
  "--label",
  "-l",
  "--hostname",
  "-h",
  "--env-file",
  "--add-host",
  "--health-cmd",
])

type Record_ = Record<string, unknown>
const convertToRecord = (value: unknown): Record_ =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record_) : {}
const convertToList = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value])

interface Scope {
  readonly workflow: Record_
  readonly jobId: string
  readonly job: Record_
  /** env entries visible here, innermost last: workflow, job, step. */
  readonly env: readonly Record_[]
  /** services and container positions get no env context from GitHub. */
  readonly envAllowed: boolean
}

/** The values of `key` in this job's own matrix, include entries too; undefined when the key is absent. */
function listMatrixValues(job: Record_, key: string): unknown[] | undefined {
  const matrix = convertToRecord(convertToRecord(job.strategy).matrix)
  const values: unknown[] = []
  let found = false
  if (key in matrix) {
    found = true
    values.push(...convertToList(matrix[key]))
  }
  for (const entry of convertToList(matrix.include ?? [])) {
    const row = convertToRecord(entry)
    if (key in row) {
      found = true
      values.push(row[key])
    }
  }
  return found ? values : undefined
}

/**
 * Form (d), the one IPC's managed template uses: `needs.ci-options.outputs.<name>-image`, whose chain must be
 * provable in this file: ci-options' output reads `steps.read.outputs.<name>-image`, and every value in the read
 * step's `SERVICES` object literal is pinned.
 */
function checkCiOptionsChain(
  workflow: Record_,
  output: string,
): { readonly broken?: string; readonly unpinned: readonly string[] } {
  const producer = convertToRecord(convertToRecord(workflow.jobs)["ci-options"])
  const declared = convertToRecord(producer.outputs)[output]
  const expected = new RegExp(`^\\$\\{\\{\\s*steps\\.read\\.outputs\\.${output}\\s*\\}\\}$`)
  if (typeof declared !== "string" || !expected.test(declared)) {
    return {
      broken: `ci-options' output ${output} is not steps.read.outputs.${output}`,
      unpinned: [],
    }
  }
  const read = convertToList(producer.steps)
    .map(convertToRecord)
    .find((step) => step.id === "read")
  const script = typeof read?.run === "string" ? read.run : ""
  const services = /const SERVICES = \{([^}]*)\}/.exec(script)?.[1]
  if (services === undefined)
    return { broken: "the read step has no SERVICES object literal", unpinned: [] }
  const values = [...services.matchAll(/:\s*'([^']*)'/g)].map((match) => match[1] ?? "")
  if (values.length === 0)
    return { broken: "the SERVICES object literal names no image", unpinned: [] }
  return { unpinned: values.filter((value) => !PINNED.test(value)) }
}

/** Problems for one value in an image position: literal pinned, or one of the accepted whole expressions. */
function checkValue(value: unknown, at: string, scope: Scope): ImageProblem[] {
  if (Array.isArray(value))
    return value.flatMap((item, index) => checkValue(item, `${at}[${String(index)}]`, scope))
  const text = typeof value === "string" ? value.trim() : String(value)
  if (PINNED.test(text)) return []
  const expression = WHOLE_EXPRESSION.exec(text)?.[1]
  const refuse = (reason: string): ImageProblem[] => [{ at, value: text, reason }]
  if (expression === undefined) {
    return refuse(
      text.includes("${{")
        ? "a partial expression cannot be proved pinned"
        : "not pinned by @sha256 digest",
    )
  }
  const env = /^env\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(expression)?.[1]
  if (env !== undefined) {
    if (!scope.envAllowed) return refuse("GitHub gives services and container no env context")
    if (!env.endsWith("_IMAGE")) return refuse("an env image must be named *_IMAGE")
    const entry = [...scope.env].reverse().find((layer) => env in layer)?.[env]
    if (entry === undefined) return refuse(`env.${env} is not set in this file`)
    return checkValue(entry, `${at} -> env.${env}`, { ...scope, envAllowed: false })
  }
  const matrixKey = /^matrix\.([A-Za-z_][A-Za-z0-9_-]*)$/.exec(expression)?.[1]
  if (matrixKey !== undefined) {
    const values = listMatrixValues(scope.job, matrixKey)
    if (values === undefined) return refuse(`job ${scope.jobId} has no matrix key ${matrixKey}`)
    return values.flatMap((item) =>
      PINNED.test(String(item))
        ? []
        : [
            {
              at: `${at} -> matrix.${matrixKey}`,
              value: String(item),
              reason: "not pinned by @sha256 digest",
            },
          ],
    )
  }
  const output = /^needs\.ci-options\.outputs\.([a-z0-9-]+-image)$/.exec(expression)?.[1]
  if (output !== undefined) {
    const chain = checkCiOptionsChain(scope.workflow, output)
    if (chain.broken !== undefined) return refuse(chain.broken)
    return chain.unpinned.map((value) => ({
      at: `${at} -> ci-options SERVICES`,
      value,
      reason: "a SERVICES value is not pinned by @sha256 digest",
    }))
  }
  return refuse(
    `only a literal, env.*_IMAGE, matrix.* or needs.ci-options.outputs.*-image is accepted, not ${expression}`,
  )
}

/** The image argument of each `docker run` / `docker pull` / `docker create` in a shell script. */
function listDockerTargets(script: string): string[] {
  const targets: string[] = []
  for (const line of script.split("\n")) {
    const match = /\bdocker\s+(?:container\s+)?(?:run|pull|create)\b(.*)$/.exec(line)
    if (match === null) continue
    const words = (match[1] ?? "").match(/"[^"]*"|'[^']*'|\S+/g) ?? []
    for (let index = 0; index < words.length; index += 1) {
      const word = words[index] ?? ""
      if (word.startsWith("-")) {
        if (VALUE_FLAGS.has(word)) index += 1
        continue
      }
      targets.push(word.replace(/^["']|["']$/g, ""))
      break
    }
  }
  return targets
}

/**
 * Lists every container image reference in one workflow file that is not pinned by digest: `container`,
 * `services.*.image`, `docker://` actions, `*_IMAGE` env values and `docker run` / `pull` targets. List values are
 * read item by item.
 * @param source - The workflow file's text.
 * @returns One problem per unpinned reference.
 */
export function findUnpinnedImages(source: string): ImageProblem[] {
  const workflow = convertToRecord(parse(source))
  const problems: ImageProblem[] = []
  const workflowEnv = convertToRecord(workflow.env)
  for (const [jobId, rawJob] of Object.entries(convertToRecord(workflow.jobs))) {
    const job = convertToRecord(rawJob)
    const jobEnv = convertToRecord(job.env)
    const base: Scope = { workflow, jobId, job, env: [workflowEnv, jobEnv], envAllowed: true }
    const noEnv = { ...base, envAllowed: false }
    const container = job.container
    if (container !== undefined) {
      const image = typeof container === "string" ? container : convertToRecord(container).image
      problems.push(...checkValue(image, `jobs.${jobId}.container`, noEnv))
    }
    for (const [name, service] of Object.entries(convertToRecord(job.services))) {
      problems.push(
        ...checkValue(
          convertToRecord(service).image,
          `jobs.${jobId}.services.${name}.image`,
          noEnv,
        ),
      )
    }
    for (const [layer, env] of [
      ["", workflowEnv],
      [`jobs.${jobId}.`, jobEnv],
    ] as const) {
      for (const [key, value] of Object.entries(env)) {
        if (key.endsWith("_IMAGE")) problems.push(...checkValue(value, `${layer}env.${key}`, base))
      }
    }
    for (const [index, rawStep] of convertToList(job.steps ?? []).entries()) {
      const step = convertToRecord(rawStep)
      const stepEnv = convertToRecord(step.env)
      const scope: Scope = { ...base, env: [workflowEnv, jobEnv, stepEnv] }
      const at = `jobs.${jobId}.steps[${String(index)}]`
      const uses = step.uses
      if (typeof uses === "string" && uses.startsWith("docker://")) {
        const image = uses.slice("docker://".length)
        // GitHub evaluates no expression in `uses`, so only a literal can name the image there.
        problems.push(
          ...(image.includes("${{")
            ? [{ at: `${at}.uses`, value: image, reason: "uses takes no expressions" }]
            : checkValue(image, `${at}.uses`, scope)),
        )
      }
      for (const [key, value] of Object.entries(stepEnv)) {
        if (key.endsWith("_IMAGE")) problems.push(...checkValue(value, `${at}.env.${key}`, scope))
      }
      if (typeof step.run === "string") {
        for (const target of listDockerTargets(step.run)) {
          const variable = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/.exec(target)?.[1]
          if (variable === undefined) {
            problems.push(...checkValue(target, `${at}.run`, scope))
            continue
          }
          // A shell variable must be an *_IMAGE env entry, which the loops above already judged.
          const defined = [workflowEnv, jobEnv, stepEnv].some((layer) => variable in layer)
          if (!variable.endsWith("_IMAGE") || !defined) {
            problems.push({
              at: `${at}.run`,
              value: target,
              reason: `$${variable} is not an *_IMAGE env entry in this file`,
            })
          }
        }
      }
    }
  }
  return problems
}
