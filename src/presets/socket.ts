import type { CheckDefinitionConfig, PolicyResult } from "../types.js"
import { getIsObject } from "../parsing/get-is-object.js"
import { ownFields } from "../parsing/own-fields.js"
import { checkDependencyInstalled } from "./shared/missing-dependency.js"
import { checkTerminatedAbnormally } from "./shared/terminal-status.js"
import { reportOf, requiringExit } from "./shared/tool-run.js"
import { guideFix, withFixOnFail } from "./shared/with-fix-on-fail.js"

/** One alert in a `socket ci --json` report, with the keys above it in the report's tree. */
interface SocketAlert {
  /** The keys from the ecosystem down to the alert, as many as the report's `fold` kept. */
  readonly path: readonly string[]
  /** The alert type, such as `malware` or `criticalCVE`. */
  readonly type: string
  /** The package's page on socket.dev. */
  readonly url: string
}

const MAX_LISTED = 20

/** Node's network error codes, which the CLI prints on stderr when the Socket API cannot be reached. */
const NETWORK_ERROR = /\b(ENOTFOUND|ETIMEDOUT|ECONNREFUSED|ECONNRESET)\b/

/**
 * Collects every alert in the report's tree. `@socketsecurity/cli` 1.26.0 nests alerts by
 * ecosystem, package, version, file and alert key, and its `fold` setting can stop the nesting
 * early, so a leaf is any object with text `type`, `policy` and `url`, kept with its own path.
 * @param node - A node of `data.alerts`, untrusted.
 * @param path - The keys above `node`.
 * @returns The alerts under `node`, or `undefined` when the tree holds something else.
 */
function readAlerts(node: unknown, path: readonly string[]): SocketAlert[] | undefined {
  if (!getIsObject(node) || Array.isArray(node)) return undefined
  const fields = ownFields(node)
  const { type, policy, url } = fields
  if (typeof type === "string" && typeof policy === "string" && typeof url === "string") {
    return [{ path, type, url }]
  }
  const alerts: SocketAlert[] = []
  for (const [key, child] of Object.entries(fields)) {
    const found = readAlerts(child, [...path, key])
    if (found === undefined) return undefined
    alerts.push(...found)
  }
  return alerts
}

/**
 * The alert's path for a reader. Unfolded, the last key is already `<type> at <start>:<end>`, so the
 * type is added only when a fold cut the path above it.
 * @param alert - One alert.
 * @returns The path, joined with " > ".
 */
function alertName(alert: SocketAlert): string {
  const last = alert.path.at(-1) ?? ""
  const named = last === alert.type || last.startsWith(`${alert.type} at `)
  return (named ? alert.path : [...alert.path, alert.type]).join(" > ")
}

/**
 * Judges a failed run's envelope, `{ ok: false, message, cause }`.
 * @param report - The envelope's own fields.
 * @param stderr - The CLI's stderr, where Node prints a network error code.
 * @returns A warning when nothing was scanned (no token, no network), a failure otherwise.
 */
function judgeFailure(report: Readonly<Record<string, unknown>>, stderr: string): PolicyResult {
  const message = typeof report.message === "string" ? report.message : ""
  const cause = typeof report.cause === "string" ? report.cause : ""
  if (message === "Auth Error") {
    return {
      outcome: "warn",
      rationale: `Socket did not scan, so nothing is known: ${cause || "no API token."} Set SOCKET_CLI_API_TOKEN for this check, or remove it.`,
    }
  }
  if (
    NETWORK_ERROR.test(stderr) ||
    /network|unreachable|could not connect/i.test(`${message} ${cause}`)
  ) {
    return {
      outcome: "warn",
      rationale: `Socket could not be reached, so nothing is known: ${message || "no message"}. Run the check again when the network is back.`,
    }
  }
  return {
    outcome: "fail",
    rationale: `Socket reported a failure: ${message || "no message"}${cause ? ` (${cause})` : ""}.`,
  }
}

/**
 * Judges the parsed `socket ci --json` output: `{ ok: true, data: { healthy, alerts, ... } }` from
 * the CLI's `toJsonReport`, or `{ ok: false, message, cause }` when the run failed.
 * @param value - The parsed stdout, untrusted.
 * @param stderr - The CLI's stderr.
 * @returns The verdict.
 */
function judgeSocketReport(value: unknown, stderr: string): PolicyResult {
  const report = getIsObject(value) && !Array.isArray(value) ? ownFields(value) : {}
  if (report.ok === false) return judgeFailure(report, stderr)
  const data = report.ok === true && getIsObject(report.data) ? ownFields(report.data) : undefined
  if (data === undefined || typeof data.healthy !== "boolean") {
    return {
      outcome: "fail",
      rationale:
        'socket ci --json printed a report without "ok": true and a boolean "data.healthy".',
    }
  }
  const alerts = readAlerts(data.alerts ?? {}, [])
  if (alerts === undefined) {
    return {
      outcome: "fail",
      rationale: "socket ci --json printed an alerts tree this preset cannot read.",
    }
  }
  if (data.healthy) {
    return {
      outcome: "pass",
      rationale: "Socket reported no alert that your organization's policy blocks.",
    }
  }
  const lines = alerts.slice(0, MAX_LISTED).map((alert) => `- ${alertName(alert)} (${alert.url})`)
  const more =
    alerts.length > MAX_LISTED ? [`...and ${String(alerts.length - MAX_LISTED)} more.`] : []
  return {
    outcome: "fail",
    rationale: [
      `Socket reported ${String(alerts.length)} alert(s) that your organization's policy blocks:`,
      ...lines,
      ...more,
    ].join("\n"),
  }
}

/**
 * Runs `socket ci --json`, Socket's scan of the dependency manifests, and fails when Socket reports
 * the scan unhealthy: an alert your organization's Socket policy sets to `error`. Socket's policy
 * decides which alerts block, and Socket's own ignore commands waive one; this preset keeps no
 * second list. Without an API token, or with the Socket API unreachable, the check warns, since
 * nothing was scanned. The scan uploads the manifests to Socket and waits for the result, so it
 * needs network access, the `@socketsecurity/cli` package and a token in `SOCKET_CLI_API_TOKEN`.
 * It is opt-in: `init` never adds it.
 * @returns a new check definition on every call, so a config can spread it and override any field.
 * @beta
 * @example
 * ```ts
 * import { spawn } from "node:child_process"
 * import { defineRepoContract } from "repo-contract"
 * import { createSocketCheck } from "repo-contract/presets"
 *
 * export default defineRepoContract({ spawn, env: process.env, checks: { socket: createSocketCheck() } })
 * ```
 */
export function createSocketCheck(): CheckDefinitionConfig {
  return withFixOnFail(
    {
      run: ["socket", "ci", "--json"],
      output: { format: "json" },
      // A pass needs exit 0, so a CLI that died after printing a healthy report fails. A failure
      // envelope exits with the API's code, Socket's configured code or 3 (dist/utils.js
      // setCiExitCode), and it only ever warns or fails, so any finished exit is taken with it.
      policy: requiringExit(
        "Socket",
        ({ result }) =>
          reportOf(result).ok === true || result.exitCode === null ? [0] : [result.exitCode],
        ({ result }) => {
          const missing = checkDependencyInstalled(result, "@socketsecurity/cli")
          if (missing) return missing
          const terminated = checkTerminatedAbnormally(result, "Socket")
          if (terminated) return terminated
          if (result.output?.success !== true) {
            return {
              outcome: "fail",
              rationale: "socket ci --json printed output that is not JSON.",
            }
          }
          return judgeSocketReport(result.output.value, result.stderr)
        },
      ),
    },
    guideFix("presets"),
  )
}
