import type { CheckSchema, RepoContractConfig, ValidatedCheckSchema } from "../types.js"

/**
 * Declares a contract with full type inference, and returns it unchanged. Each check's `output`
 * (present or absent, and its format) flows into that check's `policy` parameter type, so a config
 * needs no type annotations. It also checks every `dependsOn` against the sibling check ids at
 * compile time (see `ValidatedCheckSchema`), so a mistyped id fails to compile. A check that
 * depends on itself is refused when `runRepoContract` validates the config.
 *
 * It does no other validation and no cloning. `runRepoContract` validates whatever config it is
 * given, whether or not it passed through this function.
 *
 * `const TChecks` (TypeScript 5.0's `const` type parameter modifier) keeps each check's
 * configuration from being widened during inference, notably whether `output` is present.
 * Without it, TypeScript's inference for a `Record` of heterogeneous generic entries does not
 * reliably preserve that per-check shape once a callback property (`policy`) is present. See
 * `InferParsedValue` in types.ts for the related limitation this does not fully solve.
 *
 * `TChecks` is inferred from the plain `RepoContractConfig<TChecks>` position only. The
 * `ValidatedCheckSchema` constraint on `checks` reads it through `NoInfer`, so TypeScript never
 * infers the checks from that constraint, and every `policy` keeps its contextual typing.
 * @param config - the config to type-check and return unchanged.
 * @returns the same `config` object, untouched and uncloned.
 * @example
 * ```ts
 * import { spawn } from "node:child_process"
 * import { defineRepoContract } from "repo-contract"
 * import { createLintCheck, createTypecheckCheck } from "repo-contract/presets"
 *
 * export default defineRepoContract({
 *   spawn,
 *   env: process.env,
 *   checks: {
 *     typecheck: createTypecheckCheck(),
 *     lint: createLintCheck(),
 *     tests: {
 *       run: ["npm", "test"],
 *       dependsOn: ["typecheck"],
 *       policy: ({ result }) =>
 *         result.exitCode === 0
 *           ? { outcome: "pass", rationale: "The tests passed." }
 *           : { outcome: "fail", rationale: "The tests failed; run npm test to see which." },
 *     },
 *   },
 * })
 * ```
 * @public
 */
export function defineRepoContract<const TChecks extends CheckSchema>(
  config: RepoContractConfig<TChecks> & {
    readonly checks: ValidatedCheckSchema<NoInfer<TChecks>>
  },
): RepoContractConfig<TChecks> {
  return config
}
