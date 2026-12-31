import { readCheckFile } from "../presets/shared/check-files.js"
import type { CheckDefinitionConfig, CheckEvidence, PolicyResult } from "../types.js"
import { parseOwnJson } from "../parsing/own-fields.js"
import { getIsObject } from "../parsing/get-is-object.js"

/**
 * @param id - the check id, for the rationale.
 * @param result - the check's evidence: package.json is read where its command ran.
 * @returns the skipped result when that package.json sets
 * `"private": true`; nothing otherwise. A missing or unreadable manifest counts as public, so the
 * wrapped check still judges.
 */
async function notApplicable(id: string, result: CheckEvidence): Promise<PolicyResult | undefined> {
  try {
    const manifest: unknown = parseOwnJson(await readCheckFile(result, "package.json"))
    if (!getIsObject(manifest) || manifest.private !== true) return undefined
  } catch {
    return undefined
  }
  return {
    outcome: "pass",
    skipped: true,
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
