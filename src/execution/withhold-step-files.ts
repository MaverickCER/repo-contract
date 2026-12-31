/**
 * The files a GitHub Actions step writes to change the workflow. Each variable names a file:
 * `GITHUB_ENV` sets environment variables for later steps, `GITHUB_PATH` adds to their `PATH`,
 * `GITHUB_OUTPUT` sets step outputs, `GITHUB_STATE` passes state to an action's post step, and
 * `GITHUB_STEP_SUMMARY` is the step's summary page. A check that can write one can change what
 * later steps run, or fill the summary past GitHub's 1,048,576-byte limit.
 * @public
 */
export const STEP_FILE_NAMES = [
  "GITHUB_ENV",
  "GITHUB_OUTPUT",
  "GITHUB_PATH",
  "GITHUB_STATE",
  "GITHUB_STEP_SUMMARY",
] as const

/**
 * One of {@link STEP_FILE_NAMES}.
 * @public
 */
export type StepFileName = (typeof STEP_FILE_NAMES)[number]

/**
 * Options for {@link withholdStepFiles}.
 * @public
 */
export interface WithholdStepFilesOptions {
  /**
   * Step files to pass through, for a check that really writes one. Each must be one of
   * {@link STEP_FILE_NAMES}.
   * @defaultValue `[]`
   */
  readonly stepFiles?: readonly StepFileName[]
}

const OPTION_NAMES = new Set(["stepFiles"])
const STEP_FILES: ReadonlySet<string> = new Set(STEP_FILE_NAMES)

/**
 * A copy of an environment without GitHub Actions' step files, for a config's `env`. Checks then
 * cannot set variables, `PATH`, outputs or state for later workflow steps, or write the step
 * summary. Everything else, `GITHUB_ACTIONS` included, is kept. Name a step file in `stepFiles` to
 * pass it to a check that needs it. Outside GitHub Actions none of these variables is set, so the
 * copy equals the environment.
 * @param env - The environment, normally `process.env`, which only the consumer's config reads.
 * @param options - The step files to pass through.
 * @returns A new object; `env` is not changed.
 * @throws {TypeError} When `options` has a key other than `stepFiles`.
 * @throws {RangeError} When `stepFiles` names something that is not a step file.
 * @example
 * ```ts
 * import { spawn } from "node:child_process"
 * import { defineRepoContract, withholdStepFiles } from "repo-contract"
 * import { createTypecheckCheck } from "repo-contract/presets"
 *
 * export default defineRepoContract({
 *   spawn,
 *   // A check here writes a step output, so GITHUB_OUTPUT is passed; the other step files are not.
 *   env: withholdStepFiles(process.env, { stepFiles: ["GITHUB_OUTPUT"] }),
 *   checks: { typecheck: createTypecheckCheck() },
 * })
 * ```
 * @public
 */
export function withholdStepFiles(
  env: Readonly<Record<string, string | undefined>>,
  options: WithholdStepFilesOptions = {},
): Record<string, string | undefined> {
  const unknown = Object.keys(options).find((key) => !OPTION_NAMES.has(key))
  if (unknown !== undefined) {
    throw new TypeError(
      `withholdStepFiles: unknown option "${unknown}". The only option is stepFiles.`,
    )
  }
  const passed = new Set<string>()
  for (const name of options.stepFiles ?? []) {
    if (!STEP_FILES.has(name)) {
      throw new RangeError(
        `stepFiles: "${name}" is not a step file. Name one of ${STEP_FILE_NAMES.join(", ")}.`,
      )
    }
    passed.add(name)
  }
  const withheld = new Set<string>(STEP_FILE_NAMES.filter((name) => !passed.has(name)))
  return Object.fromEntries(Object.entries(env).filter(([name]) => !withheld.has(name)))
}
