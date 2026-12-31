import type { CheckSchema, PolicyOutcome, Verdict } from "../types.js"
import { getShownOutcome, sortedChecks } from "./format-common.js"

/**
 * An in-toto ResourceDescriptor: an artifact named by its digests, its URI, or both.
 * @public
 */
export interface AttestationResource {
  /**
   * The artifact's name, such as a file path. Absent by default.
   * @defaultValue `undefined`
   */
  readonly name?: string
  /**
   * Where the artifact can be fetched. Absent by default.
   * @defaultValue `undefined`
   */
  readonly uri?: string
  /**
   * Digests by algorithm, such as `{ gitCommit: "d20a..." }` or `{ sha256: "..." }`, each in lowercase hex. Absent by
   * default.
   * @defaultValue `undefined`
   */
  readonly digest?: Readonly<Record<string, string>>
}

/**
 * Options for {@link renderTestResultAttestation}.
 * @public
 */
export interface RenderTestResultAttestationOptions {
  /** What was checked, such as the commit: in-toto requires a `digest` on each. */
  readonly subject: readonly AttestationResource[]
  /** The configuration the run used, such as the config file and its digest. */
  readonly configuration: readonly AttestationResource[]
  /**
   * A link to the run, such as the CI job. Absent by default.
   * @defaultValue `undefined`
   */
  readonly url?: string
}

const RESULT: Readonly<Record<PolicyOutcome, string>> = {
  pass: "PASSED",
  warn: "WARNED",
  fail: "FAILED",
}

/**
 * @param field - The option's name.
 * @param problem - What is wrong with it.
 * @throws {TypeError} Always.
 */
function refuse(field: string, problem: string): never {
  throw new TypeError(`renderTestResultAttestation: ${field} ${problem}`)
}

/**
 * @param resource - A ResourceDescriptor.
 * @returns Whether it has at least one digest, and every digest is lowercase hex.
 */
function getHasHexDigest(resource: AttestationResource): boolean {
  const values = Object.values(resource.digest ?? {})
  return values.length > 0 && values.every((value) => /^[0-9a-f]+$/.test(value))
}

/**
 * Turns a run's verdict into an in-toto Statement (v1) with the test-result predicate (v0.1), so a release can prove
 * which checks passed for which commit. Each check id is listed under `passedTests`, `warnedTests` or `failedTests`,
 * sorted. A skipped check judged nothing, so it is listed under none. The result is `FAILED` when any check fails, else `WARNED` when any warns, else `PASSED`. Sign the
 * statement in CI, for example with GitHub's `actions/attest`, which uses Sigstore. The function writes no file.
 * @example
 * ```ts
 * import { createHash } from "node:crypto"
 * import { readFileSync, writeFileSync } from "node:fs"
 * import { renderTestResultAttestation, runRepoContract } from "repo-contract"
 * import config from "./repo-contract.config.mjs"
 *
 * const run = await runRepoContract(config)
 * const sha256 = createHash("sha256").update(readFileSync("repo-contract.config.mjs")).digest("hex")
 * const statement = renderTestResultAttestation(run.verdict, {
 *   subject: [{ name: "_", digest: { gitCommit: "d20ace7968ba43c0219f62d71334c1095bab1602" } }],
 *   configuration: [{ name: "repo-contract.config.mjs", digest: { sha256 } }],
 * })
 * writeFileSync("contract.intoto.json", statement)
 * ```
 * @param verdict - The run's verdict.
 * @param options - The subject, the configuration and the run's URL.
 * @returns The statement as JSON text.
 * @throws {TypeError} When `subject` is empty or one lacks a lowercase hex digest, `configuration` is empty or one has
 * neither `uri` nor a digest, or `url` is not an `https:` URL.
 * @public
 */
export function renderTestResultAttestation<TChecks extends CheckSchema>(
  verdict: Verdict<TChecks>,
  options: RenderTestResultAttestationOptions,
): string {
  if (options.subject.length === 0 || !options.subject.every(getHasHexDigest)) {
    refuse("subject", "needs at least one artifact, each with a digest in lowercase hex.")
  }
  if (
    options.configuration.length === 0 ||
    !options.configuration.every(
      (resource) => resource.uri !== undefined || getHasHexDigest(resource),
    )
  ) {
    refuse(
      "configuration",
      "needs at least one resource, each with a uri or a digest in lowercase hex.",
    )
  }
  if (options.url !== undefined && !options.url.startsWith("https://")) {
    refuse("url", `must be an https: link to the run, got ${JSON.stringify(options.url)}.`)
  }
  const checks = sortedChecks(verdict)
  const named = (outcome: PolicyOutcome) =>
    checks.filter(([, result]) => getShownOutcome(result) === outcome).map(([id]) => id)
  const failedTests = named("fail")
  const warnedTests = named("warn")
  const result = RESULT[failedTests.length > 0 ? "fail" : warnedTests.length > 0 ? "warn" : "pass"]
  return `${JSON.stringify(
    {
      _type: "https://in-toto.io/Statement/v1",
      subject: options.subject,
      predicateType: "https://in-toto.io/attestation/test-result/v0.1",
      predicate: {
        result,
        configuration: options.configuration,
        // JSON.stringify drops a key whose value is undefined, so an absent url leaves no key.
        url: options.url,
        passedTests: named("pass"),
        warnedTests,
        failedTests,
      },
    },
    undefined,
    2,
  )}\n`
}
