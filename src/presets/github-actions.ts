import type { CheckDefinitionConfig } from "../types.js"
import { checkBoolean, ownOptions, checkPaths, shownValue } from "./rules/option-checks.js"
import { HARDENING_DOCS, evaluateWorkflowEvidence } from "./rules/github-actions-evidence.js"
import type {
  UnpinnedAllowEntry,
  WorkflowEvidence,
  WorkflowFinding,
} from "./rules/github-actions-evidence.js"
import { requiringExit } from "./shared/tool-run.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { getIsStringList } from "../parsing/get-is-string-list.js"
import { ownFields } from "../parsing/own-fields.js"

export type { UnpinnedAllowEntry } from "./rules/github-actions-evidence.js"

/** How a companion tool is used: `"auto"` runs it when installed, `"require"` fails when it is missing, `"off"` never runs it. */
export type GitHubActionsToolMode = "auto" | "require" | "off"

/** Options accepted by {@link createGithubActionsCheck}. */
export interface GitHubActionsOptions {
  /**
   * Folders that hold workflow files, relative to the working directory.
   * @defaultValue `[".github/workflows"]`
   */
  readonly dirs?: readonly string[]
  /**
   * Fail an action that is not pinned to a full commit SHA.
   * @defaultValue `true`
   */
  readonly pinned?: boolean
  /**
   * Fail a workflow whose job gets the default token: no top-level `permissions`, a job without its
   * own, or `write-all`.
   * @defaultValue `true`
   */
  readonly permissions?: boolean
  /**
   * Fail a `pull_request_target` workflow that checks out the pull request head.
   * @defaultValue `true`
   */
  readonly pullRequestTarget?: boolean
  /**
   * `uses` values (or globs) allowed to stay unpinned, each with a reason.
   * @defaultValue `[]`
   */
  readonly allowUnpinned?: readonly UnpinnedAllowEntry[]
  /**
   * Whether to run actionlint over the workflow files.
   * @defaultValue `"auto"`
   */
  readonly actionlint?: GitHubActionsToolMode
  /**
   * The command that starts actionlint, for an install that is not on the path.
   * @defaultValue `["actionlint"]`
   */
  readonly actionlintCommand?: readonly string[]
  /**
   * Whether to run zizmor over the workflow files.
   * @defaultValue `"auto"`
   */
  readonly zizmor?: GitHubActionsToolMode
}

const MODES: readonly string[] = ["auto", "require", "off"]

/**
 * @param value - one printed finding, untrusted.
 * @returns whether it has every field the verdict prints, and a text `uses` when it has one.
 */
function getIsWorkflowFinding(value: unknown): value is WorkflowFinding {
  return (
    getIsObject(value) &&
    typeof value.message === "string" &&
    typeof value.file === "string" &&
    typeof value.line === "number" &&
    typeof value.column === "number" &&
    typeof value.kind === "string" &&
    (value.uses === undefined || typeof value.uses === "string")
  )
}

/**
 * Reads what the workflow scan printed. Each finding and the skipped list are checked, so a
 * report the verdict cannot read fails cleanly instead of throwing out of the policy.
 * @param value - the parsed output, untrusted.
 * @returns the evidence, or `undefined` when it is not well formed.
 */
function readWorkflowEvidence(value: unknown): WorkflowEvidence | undefined {
  if (!getIsObject(value)) return undefined
  const { ok, error, filesScanned, findings, skipped } = value
  if (ok === false) return typeof error === "string" ? { ok, error } : undefined
  if (
    ok !== true ||
    typeof filesScanned !== "number" ||
    !Array.isArray(findings) ||
    !(skipped === undefined || getIsStringList(skipped))
  ) {
    return undefined
  }
  const listed: readonly unknown[] = findings
  const checked: WorkflowFinding[] = []
  for (const finding of listed) {
    if (!getIsWorkflowFinding(finding)) return undefined
    checked.push(finding)
  }
  return {
    ok,
    filesScanned,
    findings: checked,
    ...(skipped === undefined ? {} : { skipped }),
  }
}

/**
 * @param option - the option's name.
 * @param value - the option's value.
 * @throws {RangeError} when it is not `"auto"`, `"require"` or `"off"`.
 */
function checkMode(option: string, value: unknown): void {
  if (typeof value !== "string" || !MODES.includes(value)) {
    throw new RangeError(
      `createGithubActionsCheck: ${option} must be "auto", "require" or "off", got ${shownValue(value)}.`,
    )
  }
}

/**
 * Checks GitHub Actions workflows for the mistakes that cost a repository its token. Every action
 * must be pinned to a commit SHA, every job must have a least-privilege `permissions`, and a
 * `pull_request_target` workflow must not check out the pull request head. It then runs actionlint
 * and zizmor when they are installed, and reports each as skipped when they are not. The
 * line-based rules need no YAML parser and no network.
 * The scan runs as `repo-contract github-actions`, the command this package installs.
 * @param options - configuration for this check; see {@link GitHubActionsOptions}.
 * @returns the configured check.
 * @throws {TypeError} when `options` is not an object.
 * @throws {RangeError} when an option is malformed.
 * @example
 * ```ts
 * import { createGithubActionsCheck } from "repo-contract/presets"
 *
 * export const checks = {
 *   "github-actions": createGithubActionsCheck(),
 * }
 * ```
 * @beta
 */
export function createGithubActionsCheck(
  options: GitHubActionsOptions = {},
): CheckDefinitionConfig {
  options = ownOptions("createGithubActionsCheck", options)
  const {
    dirs = [".github/workflows"],
    pinned = true,
    permissions = true,
    pullRequestTarget = true,
    allowUnpinned = [],
    actionlint = "auto",
    actionlintCommand = ["actionlint"],
    zizmor = "auto",
  } = options

  if (!Array.isArray(dirs) || dirs.length === 0) {
    throw new RangeError(
      `createGithubActionsCheck: dirs must be a list of folders, got ${shownValue(dirs)}.`,
    )
  }
  checkPaths(
    "createGithubActionsCheck",
    Object.fromEntries(dirs.map((dir, index) => [`dirs[${String(index)}]`, dir])),
  )
  checkBoolean("createGithubActionsCheck", "pinned", pinned)
  checkBoolean("createGithubActionsCheck", "permissions", permissions)
  checkBoolean("createGithubActionsCheck", "pullRequestTarget", pullRequestTarget)
  checkMode("actionlint", actionlint)
  checkMode("zizmor", zizmor)
  if (
    !Array.isArray(actionlintCommand) ||
    actionlintCommand.length === 0 ||
    actionlintCommand.some((word) => typeof word !== "string" || word === "")
  ) {
    throw new RangeError(
      `createGithubActionsCheck: actionlintCommand must be a command and its arguments, got ${shownValue(actionlintCommand)}.`,
    )
  }
  if (!Array.isArray(allowUnpinned)) {
    throw new RangeError(
      `createGithubActionsCheck: allowUnpinned must be a list, got ${shownValue(allowUnpinned)}.`,
    )
  }
  const entries: readonly Partial<UnpinnedAllowEntry>[] = allowUnpinned
  entries.forEach((entry, index) => {
    if (typeof entry.uses !== "string" || entry.uses === "") {
      throw new RangeError(
        `createGithubActionsCheck: allowUnpinned[${String(index)}].uses must be a non-empty string.`,
      )
    }
    if (typeof entry.reason !== "string" || entry.reason.trim() === "") {
      throw new RangeError(
        `createGithubActionsCheck: allowUnpinned[${String(index)}].reason must explain why ${JSON.stringify(entry.uses)} may stay unpinned.`,
      )
    }
  })

  return {
    run: [
      "repo-contract",
      "github-actions",
      JSON.stringify({
        dirs,
        pinned,
        permissions,
        pullRequestTarget,
        actionlint,
        actionlintCommand,
        zizmor,
      }),
    ],
    output: { format: "json" },
    policy: requiringExit("The workflow scan", [0], ({ result }) => {
      const terminated = checkTerminatedAbnormally(result, "The workflow scan")
      if (terminated) return terminated

      const value: unknown =
        result.output?.success === true ? ownFields(result.output.value) : undefined
      const evidence = readWorkflowEvidence(value)
      if (evidence === undefined) {
        return {
          outcome: "fail",
          rationale: "The workflow scan did not print a valid JSON report. Run it again.",
          fix: { docs: HARDENING_DOCS },
        }
      }
      return evaluateWorkflowEvidence(evidence, allowUnpinned, dirs)
    }),
  }
}
