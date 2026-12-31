import {
  evaluateExceptionRecord,
  validateExceptionPolicyConfig,
} from "../../helpers/exception-policy.js"
import type {
  ExceptionCategoryGroup,
  ExceptionClassification,
  ExceptionPolicy,
  ExceptionPolicyConfig,
} from "../../helpers/exception-policy.js"
import { validateExceptionRegistry } from "../../helpers/exception-record.js"
import { SUPPRESSION_EXCEPTION_SCHEMA } from "../../helpers/suppression-scan.js"
import type {
  SuppressionExceptionRecord,
  SuppressionFinding,
  SuppressionGovernanceEvidence,
} from "../../helpers/suppression-scan.js"
import type { PolicyResult } from "../../types.js"
import { getIsObject } from "../../parsing/get-is-object.js"

/**
 * The suppression policy, in the shapes of `repo-contract/helpers`' exception policy. A
 * suppression's `domain` (`"eslint"`, `"typescript"`, `"coverage"`, `"stryker"`) is the policy
 * group and each entry of its `rule` is a category.
 *
 * A scaffolded record starts with `justification`, `category` and `verificationMethod` empty. A
 * person fills them in. The next run keeps them while the directive is found at the same line.
 * Moving a directive makes its record stale and adds a blank one, so a person carries the
 * justification across. The scan never guesses at a move.
 */

/**
 * One of the fixed, named fields a `SuppressionPolicy`'s `"exception"` mode can require.
 * `"justification"` is free-prose and hand-authored. `"category"`/`"verificationMethod"` are
 * hand-authored the
 * same way but are closed enumerations rather than free prose. For them, "filled in" means "one
 * of a fixed, reviewable set of classifications", not "some prose exists". `"reason"` is
 * different in kind. A domain's recognizer (recognizers.ts) derives it mechanically from the
 * directive comment's text, and it lives on the *finding*, not the record. Requiring it
 * forces the author to write inline rationale at the suppression site. Any domain may require any
 * of these; today only `stryker` requires `"reason"`.
 */
export type SuppressionRequirement = "justification" | "category" | "verificationMethod" | "reason"

/**
 * The three hand-authored record fields every non-`stryker` `"exception"` policy requires.
 */
const BASE_EXCEPTION_REQUIREMENTS: readonly SuppressionRequirement[] = [
  "justification",
  "category",
  "verificationMethod",
]

/** `BASE_EXCEPTION_REQUIREMENTS` plus `"reason"`: the `stryker` domain additionally requires the mechanically-derived reason text on the finding. Derived, not re-listed, so the two can never silently diverge. */
const STRYKER_EXCEPTION_REQUIREMENTS: readonly SuppressionRequirement[] = [
  ...BASE_EXCEPTION_REQUIREMENTS,
  "reason",
]

/**
 * `"forbidden"`: the suppression is never permitted, regardless of justification.
 * `"allowed"`: the suppression is permitted unconditionally; no justification required.
 * `"exception"`: the suppression is permitted only once every field named in `requirements` is a
 * non-empty string on the record.
 *
 * Deliberately not a numeric "how many details are required" threshold.
 * Generic filler entries satisfy a plain count without doing the underlying work.
 * Naming which fields must be filled in makes each one reviewable against a specific question.
 *
 * An alias of `repo-contract/helpers`'s `ExceptionPolicy`: see this file's module doc
 * comment above for why aliasing rather than redeclaring.
 */
export type SuppressionPolicy = ExceptionPolicy

/**
 * `default` is this domain's fallback policy for any rule with no exact or pattern match in
 * `rules`. `repo-contract/helpers`'s `resolveExceptionPolicy` has the full exact > pattern >
 * domain-default > global-default precedence. Omit `default` to fall through to
 * `GLOBAL_DEFAULT_POLICY` instead.
 *
 * An alias of `repo-contract/helpers`'s `ExceptionCategoryGroup`.
 */
export type SuppressionDomainPolicy = ExceptionCategoryGroup

/** An alias of `repo-contract/helpers`'s `ExceptionPolicyConfig`. */
export type SuppressionPolicyConfig = ExceptionPolicyConfig

/** Used when a suppression's `domain` has no entry in `suppressionPolicy` at all: the strictest non-forbidding policy. Requires the three hand-authored record fields (not `reason`, which is a `stryker`-only mechanically-derived finding field). */
const GLOBAL_DEFAULT_POLICY: SuppressionPolicy = {
  mode: "exception",
  requirements: BASE_EXCEPTION_REQUIREMENTS,
}

export const suppressionPolicy: SuppressionPolicyConfig = {
  eslint: {
    default: {
      mode: "exception",
      requirements: BASE_EXCEPTION_REQUIREMENTS,
    },
    rules: {
      "security/*": {
        mode: "forbidden",
      },
      // Every disable needs a written record, like the rest.
      "no-console": {
        mode: "exception",
        requirements: BASE_EXCEPTION_REQUIREMENTS,
      },
      "react-hooks/exhaustive-deps": {
        mode: "exception",
        requirements: BASE_EXCEPTION_REQUIREMENTS,
      },
    },
  },

  typescript: {
    default: {
      mode: "exception",
      requirements: BASE_EXCEPTION_REQUIREMENTS,
    },
    rules: {
      "@ts-ignore": {
        mode: "forbidden",
      },
      // Whole-file type-checking opt-out: strictly broader than `@ts-ignore`,
      // which is already forbidden, so this is too.
      "@ts-nocheck": {
        mode: "forbidden",
      },
      // An expected type error is a deliberate hole in the type-check, so it gets a record.
      "@ts-expect-error": {
        mode: "exception",
        requirements: BASE_EXCEPTION_REQUIREMENTS,
      },
    },
  },

  // Code hidden from the coverage report escapes the `coverage` thresholds. Each directive carries
  // a record saying why the lines cannot run in-process (today: Windows-only and OS-signal paths).
  coverage: {
    default: {
      mode: "exception",
      requirements: BASE_EXCEPTION_REQUIREMENTS,
    },
    rules: {
      // Hiding a whole file from coverage is never acceptable.
      "*-ignore-file": {
        mode: "forbidden",
      },
    },
  },

  stryker: {
    default: {
      mode: "exception",
      requirements: STRYKER_EXCEPTION_REQUIREMENTS,
    },
    rules: {
      // Stryker's literal "disable all mutators" token, not a glob. This must stay the exact
      // string ("all"), never "*", which would glob-match every mutator name.
      // The `STRYKER_DIRECTIVE` comment in recognizers.ts explains why.
      all: {
        mode: "forbidden",
      },
    },
  },
}

export type SuppressionFindingVerdict = "forbidden" | "insufficient" | "permitted" | "unmatched"

export interface SuppressionFindingDeterminant {
  readonly finding: SuppressionFinding
  readonly verdict: SuppressionFindingVerdict
  readonly missing: readonly SuppressionRequirement[]
}

/**
 * The subject `evaluateExceptionRecord`'s `getFieldValue` reads from: the reconciled record's
 * fields, plus the finding's mechanically-derived `reason`. The reason is never stored on a
 * record; it is recomputed from source every run. A policy that read it off the record would be
 * trusting stale text.
 */
type EvaluationSubject = SuppressionExceptionRecord & { readonly reason: string }

/**
 * Reads one required field's current string value off the combined record+reason subject.
 * @param subject - The record augmented with the finding's `reason`.
 * @param requirement - The field name to resolve.
 * @returns That field's current string value (`""` if absent or non-string).
 */
function getFieldValue(subject: EvaluationSubject, requirement: string): string {
  // Own fields only: a required field another library put on Object.prototype must not fill a record.
  const value: unknown = Object.hasOwn(subject, requirement)
    ? Reflect.get(subject, requirement)
    : undefined
  return typeof value === "string" ? value : ""
}

/**
 * Evaluates one finding against `policyConfig`, taking the strictest (`stricterOf`) of the
 * per-rule resolved policies. A finding naming both a forbidden rule and an otherwise-fine rule
 * is forbidden overall. A required field only counts as satisfied once it is a non-empty
 * (post-trim) string.
 * @param finding - The raw suppression finding.
 * @param record - The reconciled live record for this finding (from `evidence.activeExceptions[finding.id]`), or `undefined` if the bijection is somehow broken.
 * @param policyConfig - The suppression policy configuration.
 * @returns The finding's verdict, and which required record fields (if any) are still missing.
 */
export function evaluateFinding(
  finding: SuppressionFinding,
  record: SuppressionExceptionRecord | undefined,
  policyConfig: SuppressionPolicyConfig,
): SuppressionFindingDeterminant {
  if (record === undefined) {
    return { finding, verdict: "unmatched", missing: [] }
  }

  // `finding.rule` is a non-empty array by the registry validator's invariant and by every
  // recognizer (recognizers.ts). `evaluateExceptionRecord` reduces `classifications` with no
  // seed, so an empty array would throw rather than return a verdict. Guard it anyway. An empty
  // rule list is a malformed finding, treated the same as a missing record. That is an integrity
  // failure the policy fails on, never a runtime exception out of a pure function.
  const [firstRule, ...laterRules] = finding.rule
  if (firstRule === undefined) {
    return { finding, verdict: "unmatched", missing: [] }
  }

  const classify = (rule: string): ExceptionClassification => ({
    group: finding.domain,
    category: rule,
  })
  const classifications: readonly [ExceptionClassification, ...ExceptionClassification[]] = [
    classify(firstRule),
    ...laterRules.map(classify),
  ]

  const determinant = evaluateExceptionRecord<EvaluationSubject>({
    record: { ...record, reason: finding.reason },
    classifications,
    config: policyConfig,
    globalDefault: GLOBAL_DEFAULT_POLICY,
    getFieldValue,
  })

  return {
    finding,
    verdict: determinant.verdict,
    missing: determinant.missing as readonly SuppressionRequirement[],
  }
}

/**
 * A one-line, actionable identification of a finding: its file, line, domain, rule(s), and the
 * canonicalized directive text. Internal to `formatOffender`; callers render an offender through
 * that, so verdict-specific detail is never dropped.
 * @param finding - The finding to describe.
 * @returns A one-line description of `finding`.
 */
function describeFinding(finding: SuppressionFinding): string {
  return `${finding.file}:${String(finding.line)} [${finding.domain}: ${finding.rule.join(", ")}] "${finding.content}"`
}

/**
 * Renders one non-permitted finding's determinant as a rationale line.
 * @param determinant - The finding's evaluated verdict and (if insufficient) missing fields.
 * @returns A one-line, actionable description of why `determinant.finding` failed policy.
 */
export function formatOffender(determinant: SuppressionFindingDeterminant): string {
  const { finding, verdict, missing } = determinant

  if (verdict === "forbidden") {
    return `${describeFinding(finding)}: forbidden by policy.`
  }
  if (verdict === "unmatched") {
    return `${describeFinding(finding)}: no reconciled exception record (registry integrity failure).`
  }
  return `${describeFinding(finding)}: insufficient justification (missing: ${missing.join(", ")}).`
}

/**
 * Every field name an `"exception"` mode may require. A policy that names anything else is a
 * configuration error, not a silently ignored requirement.
 */
const VALID_REQUIREMENTS: readonly SuppressionRequirement[] = [
  "justification",
  "category",
  "verificationMethod",
  "reason",
]

/**
 * Evaluates the check's emitted evidence against `suppressionPolicy`: a pure
 * evidence->verdict function that never re-parses or re-scans source . It is
 * finding-centric: every raw finding gets exactly one decision. A stale exception record (its
 * finding gone) fails. A scaffolded stub (blank `justification`) fails whenever its rule resolves
 * to `"exception"` mode. An `"allowed"`-mode rule permits a blank stub, and `"forbidden"` fails a
 * stub regardless of what is in it.
 *
 * The reconciled records are re-validated here (`validateExceptionRegistry`) as defense in depth,
 * even though the check already validated them once. This policy must never trust a registry
 * blindly because it arrived as evidence. The `findings <-> activeExceptions` bijection the check
 * promises is likewise asserted, not assumed.
 * @param evidence - The evidence to evaluate.
 * @param policyConfig - The policy to judge it against.
 * @returns The check's `PolicyResult`.
 */
export function evaluateSuppressionEvidence(
  evidence: SuppressionGovernanceEvidence,
  policyConfig: SuppressionPolicyConfig = suppressionPolicy,
): PolicyResult {
  if (!evidence.ok) {
    const errors = evidence.registryValidationErrors
      ? `\n${evidence.registryValidationErrors.map((e) => `- ${e}`).join("\n")}`
      : ""
    return { outcome: "fail", rationale: `${evidence.error}${errors}` }
  }

  const activeRecords = Object.values(evidence.activeExceptions)
  const revalidated = validateExceptionRegistry(
    [...activeRecords, ...evidence.staleExceptions],
    SUPPRESSION_EXCEPTION_SCHEMA,
  )
  if (!revalidated.ok) {
    return {
      outcome: "fail",
      rationale: [
        "Suppression-governance evidence failed independent registry validation:",
        ...revalidated.errors.map((e) => `- ${e}`),
      ].join("\n"),
    }
  }

  const configErrors = validateExceptionPolicyConfig(policyConfig, VALID_REQUIREMENTS)
  if (configErrors.length > 0) {
    return {
      outcome: "fail",
      rationale: ["suppressionPolicy is misconfigured:", ...configErrors.map((e) => `- ${e}`)].join(
        "\n",
      ),
    }
  }

  const findingIds = evidence.findings.map((finding) => finding.id)
  const uniqueFindingIds = new Set(findingIds)
  const activeIds = new Set(Object.keys(evidence.activeExceptions))
  const bijectionErrors: string[] = []
  if (uniqueFindingIds.size !== findingIds.length) {
    bijectionErrors.push("evidence.findings contains duplicate ids.")
  }
  for (const id of uniqueFindingIds) {
    if (!activeIds.has(id))
      bijectionErrors.push(`finding ${JSON.stringify(id)} has no active exception record.`)
  }
  for (const id of activeIds) {
    if (!uniqueFindingIds.has(id)) {
      bijectionErrors.push(
        `active exception ${JSON.stringify(id)} matches no finding (should be stale, not active).`,
      )
    }
  }
  if (bijectionErrors.length > 0) {
    return {
      outcome: "fail",
      rationale: [
        "Suppression-governance evidence broke the findings <-> activeExceptions bijection:",
        ...bijectionErrors.map((e) => `- ${e}`),
      ].join("\n"),
    }
  }

  const determinants = evidence.findings.map((finding) =>
    evaluateFinding(finding, evidence.activeExceptions[finding.id], policyConfig),
  )
  const offenders = determinants.filter((d) => d.verdict !== "permitted")

  const staleLines = evidence.staleExceptions.map(
    (record) =>
      `- Stale exception in ${evidence.registryPath}: ${JSON.stringify(record.id)}. Its directive is gone; delete this entry (carry its justification to the new location first if the directive merely moved).`,
  )

  const summary =
    `${String(evidence.findings.length)} suppression(s) tracked ` +
    `(${String(evidence.scaffoldedIds.length)} newly scaffolded, ${String(evidence.staleExceptions.length)} stale); ` +
    `${String(offenders.length)} forbidden or under-justified.`

  if (offenders.length === 0 && staleLines.length === 0) {
    return { outcome: "pass", rationale: summary }
  }

  const scaffoldNote =
    evidence.scaffoldedIds.length > 0
      ? [
          `Scaffolded ${String(evidence.scaffoldedIds.length)} stub(s) in ${evidence.registryPath}: fill in "justification" (and "category"/"verificationMethod").`,
        ]
      : []

  return {
    outcome: "fail",
    rationale: [
      summary,
      ...scaffoldNote,
      ...offenders.map((d) => `- ${formatOffender(d)}`),
      ...staleLines,
    ].join("\n"),
  }
}

/**
 * @param value - the value the scan printed, untrusted.
 * @returns whether it has the fields the verdict reads.
 */
export function isSuppressionEvidence(value: unknown): value is SuppressionGovernanceEvidence {
  if (!getIsObject(value)) return false
  const { ok, error, registryPath, findings, activeExceptions, staleExceptions, scaffoldedIds } =
    value
  if (ok === false) return typeof error === "string"
  return (
    ok === true &&
    typeof registryPath === "string" &&
    Array.isArray(findings) &&
    getIsObject(activeExceptions) &&
    Array.isArray(staleExceptions) &&
    Array.isArray(scaffoldedIds)
  )
}
