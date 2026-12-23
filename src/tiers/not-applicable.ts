import { readCheckFile } from "../presets/shared/check-files.js"
import type { CheckDefinitionConfig, CheckEvidence, PolicyResult } from "../types.js"

/**
 * @param id - the check id, for the rationale.
 * @param result - the check's evidence: package.json is read where its command ran.
 * @returns the not-applicable pass when that package.json sets
 * `"private": true`; nothing otherwise. A missing or unreadable manifest counts as public, so the
 * wrapped check still judges.
 */
async function notApplicable(id: string, result: CheckEvidence): Promise<PolicyResult | undefined> {
  try {
    // A manifest of `null` throws on `.private` and lands in the catch, as unreadable JSON does.
    const manifest = JSON.parse(await readCheckFile(result, "package.json")) as {
      readonly private?: unknown
    }
    if (manifest.private !== true) return undefined
  } catch {
    return undefined
  }
  return {
    outcome: "pass",
    rationale: `${id} is not applicable: package.json sets "private": true, so the package is never published.`,
  }
}

/**
 * Wraps a library-only check so it passes as not applicable on a `private: true` package. A
 * private app can then run `strict`, which sits on `library`. The policy reads `package.json`
 * where the check ran: its `cwd` when it sets one, as the report-reading presets do. The check's own
 * policy runs when the package is not private. Its process runs either way; only the verdict
 * changes.
 * @param id - the check id, for the rationale.
 * @param check - the library-only check.
 * @returns the wrapped check.
 */
export function passWhenPrivate<Check extends CheckDefinitionConfig>(
  id: string,
  check: Check,
): Check {
  return {
    ...check,
    policy: async (context): Promise<PolicyResult> =>
      (await notApplicable(id, context.result)) ?? check.policy(context),
  }
}
