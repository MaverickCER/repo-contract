import type { CheckSchema, Verdict } from "../types.js"

/**
 * Turns a run's verdict into a shields.io endpoint JSON document, so a README badge can read "contract: passing".
 * The message is `failing` (red) when any check fails, else `N warnings` (yellow) when any warn, else `passing`
 * (green). Publish the file and point a `https://img.shields.io/endpoint?url=` badge at it. The function writes
 * no file.
 * @example
 * ```ts
 * import { writeFileSync } from "node:fs"
 * import { renderBadge, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * const run = await runRepoContract(config)
 * writeFileSync("contract-badge.json", renderBadge(run.verdict))
 * ```
 * @param verdict - The run's verdict.
 * @returns The endpoint document as JSON text.
 * @public
 */
export function renderBadge<TChecks extends CheckSchema>(verdict: Verdict<TChecks>): string {
  const outcomes = Object.values(verdict.checks).map((result) => result.outcome)
  const warnings = outcomes.filter((outcome) => outcome === "warn").length
  const [message, color] = outcomes.includes("fail")
    ? ["failing", "red"]
    : warnings > 0
      ? [`${warnings} ${warnings === 1 ? "warning" : "warnings"}`, "yellow"]
      : ["passing", "green"]
  return `${JSON.stringify({ schemaVersion: 1, label: "contract", message, color }, undefined, 2)}\n`
}
