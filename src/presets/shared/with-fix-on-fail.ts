import type { CheckDefinitionConfig, PolicyFix, PolicyResult } from "../../types.js"

/**
 * Gives every failing result of a preset's policy a next step. A result that already names one
 * keeps it, and a result that does not fail is left alone.
 * @param check - the preset's check.
 * @param fix - the next step to give a failure that names none, such as a link to its Guide section.
 * @returns the check, with a policy that returns `fix` on each failure that has no `fix` of its own.
 */
export function withFixOnFail(check: CheckDefinitionConfig, fix: PolicyFix): CheckDefinitionConfig {
  const named = (result: PolicyResult): PolicyResult =>
    result.outcome === "fail" && result.fix === undefined ? { ...result, fix } : result
  return {
    ...check,
    policy: (context) => {
      const judged = check.policy(context)
      return judged instanceof Promise ? judged.then(named) : named(judged)
    },
  }
}

/**
 * @param anchor - a heading's anchor in the Guide.
 * @returns the fix that links that Guide section.
 */
export function guideFix(anchor: string): PolicyFix {
  return { docs: `https://github.com/MaverickCER/repo-contract/blob/main/GUIDE.md#${anchor}` }
}
