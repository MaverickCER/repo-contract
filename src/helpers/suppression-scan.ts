import { flattenExceptionRecords, validateExceptionRegistry } from "./exception-record.js"
import type { ExceptionRegistrySchema } from "./exception-record.js"
import { reconcileExceptions } from "./reconcile-exceptions.js"
import { checkOneOf, checkPositiveInteger, checkRepoPath } from "./record-fields.js"
import { listSourceFiles } from "./source-files.js"
import { getIsStringList } from "../parsing/get-is-string-list.js"
import type { ExceptionScanCapabilities, TypeScriptApi } from "./security-network-scan.js"
import { walkCommentTokens } from "./walk-comment-tokens.js"
import type { StandardSchemaV1 } from "../standard-schema/types.js"

export type CommentKind = "single" | "multi"

/**
 * Strips a block comment's decorative syntax line-by-line. A leading `*` used purely for
 * left-alignment (and the whitespace around it) is removed from every line. Any line that becomes
 * empty once decoration is stripped is dropped entirely, because it never carried semantic content
 * of its own. Typically that is the line that held only the closing delimiter. The remaining lines
 * are joined with a single space, not `\n`. The one-line and multi-line block forms of the *same*
 * directive canonicalize to the identical string. An example is
 * `eslint-disable-next-line` naming its rules on one line vs. one per continuation line. That
 * equivalence stops registry reconciliation from treating a purely cosmetic reformat as a removed
 * suppression plus a new one, which would discard its hand-authored justification.
 * @param body - The block comment's text with its outer delimiters already removed.
 * @returns The block comment's lines, decoration-stripped, joined by a single space.
 */
function stripBlockDecoration(body: string): string {
  return body
    .split("\n")
    .map((line) => {
      const trimmed = line.trim()
      return trimmed.startsWith("*") ? trimmed.slice(1).trim() : trimmed
    })
    .filter((line) => line.length > 0)
    .join(" ")
}

/**
 * Reduces a raw comment token's full source text (delimiters included) to its canonical semantic
 * content. Decorative comment syntax is removed: the single-line prefix, the block comment's
 * opening and closing delimiters, left-aligning `*` characters, and the whitespace around all of
 * those. The directive text itself is never otherwise altered. A multiline block directive
 * collapses back to one line, byte-identical to the same directive written on one line. Take
 * an `eslint-disable` block naming one rule per continuation line. It canonicalizes to those
 * rule tokens joined by a single space, with the delimiter-only closing line dropped. Purely
 * decorative reformatting of an unchanged directive produces identical canonical output. That
 * covers re-indenting, adding/removing alignment `*`s, and wrapping the rule list across lines.
 * This keeps registry reconciliation from treating a reformat as a new suppression.
 * @param rawText - The comment token's exact source text, including its delimiters.
 * @param kind - Whether the token is a single-line or block comment.
 * @returns The decoration-stripped canonical content.
 * @throws {TypeError} When `kind` is neither `"single"` nor `"multi"`, as a JavaScript caller can pass.
 */
export function canonicalizeComment(rawText: string, kind: CommentKind): string {
  // Both kinds of comment token start with a 2-character opening delimiter, `//` or `/*`.
  const OPEN_DELIMITER_LENGTH = 2
  const withoutOpen = rawText.slice(OPEN_DELIMITER_LENGTH)
  if (kind === "single") return withoutOpen.trim()
  // A JavaScript caller can pass anything; read it as `unknown` so the check stays.
  const given: unknown = kind
  if (given !== "multi") {
    throw new TypeError(
      `canonicalizeComment: kind is "single" or "multi", not ${JSON.stringify(kind)}.`,
    )
  }

  // The closing delimiter is not guaranteed: an unterminated comment at end-of-file has none.
  // `endsWith` guards for that rather than assuming it's always there.
  const CLOSE_DELIMITER_LENGTH = 2
  const body = withoutOpen.endsWith("*/")
    ? withoutOpen.slice(0, -CLOSE_DELIMITER_LENGTH)
    : withoutOpen
  return stripBlockDecoration(body)
}

/**
 * The extensible discovery abstraction: one recognizer per suppression domain. Each one tries to
 * read a comment's canonicalized content (see canonicalize-comment.ts) as a directive of
 * its domain. Adding a new domain means adding one more
 * recognizer to RECOGNIZERS below: nothing about discover-suppressions.ts or the registry
 * reconciliation in check.ts needs to change.
 */
export interface RecognizedSuppression {
  readonly domain: string
  readonly rule: readonly string[]
  /**
   * The directive's comment content, minus its disable-domain keywords and its rule list:
   * i.e. whatever free text remains, trimmed, or `""` if none. Unlike
   * `justification`/`category`/`verificationMethod` (see policy-config.ts), this is never
   * hand-authored. Every recognizer derives it mechanically from the same comment `rule` was
   * parsed out of. A domain's policy can require it (`SuppressionRequirement`'s
   * `"reason"`) without depending on a human filling in disable-comments.json after the fact.
   */
  readonly reason: string
}

export type SuppressionRecognizer = (canonicalContent: string) => RecognizedSuppression | undefined

const ESLINT_DIRECTIVE = /^eslint-disable(?:-next-line|-line)?(?:\s+|$)/
const RULE_SEPARATOR = /[\s,]+/
// ESLint's directive grammar separates the rule list from a free-text justification with
// "--". This repository enforces it with eslint-comments/require-description, e.g.
// "eslint-disable-next-line no-console -- reason". Everything from the first "--" onward is
// prose, never a rule name. It must never be split into fake per-word "rules"; it becomes
// `reason` instead.
const DESCRIPTION_SEPARATOR = /--/

/**
 * ESLint's `eslint-disable`/`eslint-disable-next-line`/`eslint-disable-line` directives,
 * including the multiline block form. A directive with no rules named disables every rule for its
 * scope (ESLint's convention). It is represented here as `rule: ["*"]` rather than an empty
 * array, for two reasons. First, it keeps `rule` non-empty, since disable-comments.json rejects an
 * empty rule list as malformed. Second, `src/helpers/exception-policy.ts`'s
 * `resolveExceptionPolicy` special-cases this literal value. There it means "every rule in
 * this domain, resolved to the strictest policy among them". It is deliberately not treated as an
 * ordinary glob pattern. `globMatch("*", pattern)` tests `"*"` as a literal target, which does not
 * match a pattern like `"security/*"`.
 * @param canonicalContent - The comment's decoration-stripped content.
 * @returns The recognized `eslint` suppression, or `undefined` if `canonicalContent` isn't an eslint-disable directive.
 */
export const eslintRecognizer: SuppressionRecognizer = (canonicalContent) => {
  const match = ESLINT_DIRECTIVE.exec(canonicalContent)
  if (!match) return undefined

  const remainder = canonicalContent.slice(match[0].length)
  // The directive's pattern takes the whitespace after it, so the rule list starts at a rule, a
  // separator, or the `--`.
  const dashes = remainder.search(DESCRIPTION_SEPARATOR)
  const ruleListText = dashes === -1 ? remainder : remainder.slice(0, dashes)
  const reason = dashes === -1 ? "" : remainder.slice(dashes + 2).trim()
  const rule = ruleListText === "" ? ["*"] : ruleListText.split(RULE_SEPARATOR).filter(Boolean)
  // A rule list of only separator characters (e.g. a stray ",") trims to a non-empty string.
  // It then splits and filters down to an empty array. That is distinct from
  // "no rule list at all" (the ["*"] branch above), so it isn't caught there. An empty `rule`
  // violates the non-empty-rule invariant enforced everywhere else. Examples are
  // evidence-types.ts's `SUPPRESSION_EXCEPTION_SCHEMA.validateRecord` and strykerRecognizer's
  // empty-list guard below. The `evaluateFinding` function in resolve-policy.ts would also
  // report it as unmatched. `evaluateExceptionRecord` cannot reduce an empty classification list.
  if (rule.length === 0) return undefined

  return { domain: "eslint", rule, reason }
}

// Not `\b` at the end: "-" is a non-word character, so a trailing `\b` alone would also match
// an unrelated identifier like "@ts-ignore-something". The directive must be the whole content,
// or be immediately followed by whitespace or a colon. Whitespace introduces a trailing
// human-readable reason. A colon covers the error-code-attaching convention
// `@ts-expect-error:TS2345`, which tsc itself honors by prefix match alone. This recognizer must
// accept everything tsc does, or a suppression tsc honors goes ungoverned. `@ts-nocheck` disables
// type-checking for a whole file, the broadest TS suppression there is. It is governed
// here alongside the line-scoped `@ts-ignore`/`@ts-expect-error`.
const TYPESCRIPT_DIRECTIVE = /^@ts-(ignore|expect-error|nocheck)(?:[\s:]|$)/

/**
 * TypeScript's `@ts-ignore`/`@ts-expect-error`/`@ts-nocheck` suppression comments. These are
 * directives, not parameterized rules: there is nothing analogous to an ESLint rule id to extract.
 * The directive itself becomes the sole `rule` entry, which keeps `rule` non-empty as the
 * registry requires.
 * @param canonicalContent - The comment's decoration-stripped content.
 * @returns The recognized `typescript` suppression, or `undefined` if `canonicalContent` isn't a `@ts-ignore`/`@ts-expect-error` directive.
 */
export const typescriptRecognizer: SuppressionRecognizer = (canonicalContent) => {
  const match = TYPESCRIPT_DIRECTIVE.exec(canonicalContent)
  if (!match) return undefined

  const reason = canonicalContent.slice(match[0].length).trim()

  return { domain: "typescript", rule: [`@ts-${match[1]}`], reason }
}

// Not `\bprettier-ignore\b`: "-" is a non-word character, so a trailing `\b` alone would also
// match an unrelated directive like "prettier-ignore-start". Prettier has no such directive,
// and this recognizer must not invent one. The directive must be the whole content, or be
// immediately followed by whitespace (e.g. a trailing human comment).
const PRETTIER_DIRECTIVE = /^prettier-ignore(?:\s|$)/

/**
 * Prettier's `prettier-ignore` directive. Like the TypeScript directives, it is not parameterized.
 * @param canonicalContent - The comment's decoration-stripped content.
 * @returns The recognized `prettier` suppression, or `undefined` if `canonicalContent` isn't a `prettier-ignore` directive.
 */
export const prettierRecognizer: SuppressionRecognizer = (canonicalContent) => {
  const match = PRETTIER_DIRECTIVE.exec(canonicalContent)
  if (!match) return undefined

  const reason = canonicalContent.slice(match[0].length).trim()

  return { domain: "prettier", rule: ["prettier-ignore"], reason }
}

// Coverage tools' ignore directives: the tool name (v8, c8 or istanbul), then `ignore`, then one of
// start, stop, next, file, if or else. They are described in parts here because the coverage converter
// obeys a start or stop hint anywhere inside a comment, so a comment quoting one whole would hide the
// rest of this file from coverage. A `stop` closes a range opened by `start` and names no new
// exemption, so it is not a suppression of its own. Every other form hides code from the coverage threshold. Each is
// governed like a disable comment. The reason, when the author wrote one after a `--`, is kept.
// The optional ` -- ` separator is stripped in code, not in the pattern: an optional group around
// `\s*` is what eslint-plugin-security's detect-unsafe-regex flags as unsafe.
const COVERAGE_DIRECTIVE = /^(v8|c8|istanbul|node:coverage) ignore (start|stop|next|file|if|else)\b/
// The converter (ast-v8-to-istanbul 1.0.7, dist/index.mjs:192) opens an ignored range at a start hint
// anywhere in a line, not only at a comment's start, and nothing closes it but a stop hint.
// It reads the text line by line, so its `\s+` never crosses a line break.
const STRAY_START = /(istanbul|[cv]8|node:coverage)[^\S\r\n]+ignore[^\S\r\n]+start(?=\W|$)/m

/**
 * `v8 ignore`, `c8 ignore`, `istanbul ignore` and `node:coverage ignore` directives, which exclude
 * code from the coverage report and so from the thresholds the `coverage` check enforces. A start
 * hint anywhere in a comment counts too, with no reason, because the coverage converter obeys it.
 * @param canonicalContent - The comment's decoration-stripped content.
 * @returns The recognized `coverage` suppression, or `undefined` for a `stop` marker or a non-directive.
 */
export const coverageRecognizer: SuppressionRecognizer = (canonicalContent) => {
  const match = COVERAGE_DIRECTIVE.exec(canonicalContent)
  if (!match) {
    const stray = STRAY_START.exec(canonicalContent)
    return stray
      ? { domain: "coverage", rule: [`${toolName(stray[1])}-ignore-start`], reason: "" }
      : undefined
  }
  if (match[2] === "stop") return undefined
  // `ignore next 3` counts lines; the count is part of the directive, not the reason.
  const rest = canonicalContent
    .slice(match[0].length)
    .trim()
    .replace(/^\d+\s*/, "")
  const reason = rest.startsWith("--") ? rest.slice(2).trim() : rest
  return { domain: "coverage", rule: [`${toolName(match[1])}-ignore-${String(match[2])}`], reason }
}

/**
 * @param tool - the directive's tool, as written.
 * @returns it as a rule prefix: `node:coverage` becomes `node-coverage`, since a rule id holds no `:`.
 */
function toolName(tool: string | undefined): string {
  return tool === "node:coverage" ? "node-coverage" : String(tool)
}

// Stryker's directive grammar: "Stryker disable [next-line] <all | mutator[,mutator...]>".
// Unlike ESLint's bare-disable case, "all" is Stryker's literal token for "every mutator".
// There's no "rule list omitted" case to placeholder with a synthetic "*" for, so a bare-all
// directive's `rule` is `["all"]` verbatim. This matters beyond naming. `all` doubles as the
// string a domain policy uses to forbid it (see policy-config.ts's `stryker.rules.all`).
// `src/helpers/exception-policy.ts`'s `resolveExceptionPolicy` falls back to
// `globMatch(rule, pattern)` for any rule that isn't an exact match. A policy key of `"*"` would
// glob-match every mutator name (`globMatch("ConditionalExpression", "*")` is `true`). That would
// silently forbid every stryker suppression instead of only the "all" ones. The literal string
// "all" has no such glob meaning.
// Single literal spaces, not `\s+`, between each fixed word. Three independent `\s+` groups in
// one pattern are enough for eslint-plugin-security's detect-unsafe-regex to flag as unsafe. Its
// backtracking-complexity estimate grows with quantifier count, even without true catastrophic
// backtracking here. Every directive in this codebase is single-space-separated, matching
// canonicalizeComment's line-trimming, so literal spaces lose no matches.
const STRYKER_DIRECTIVE = /^Stryker disable(?: next-line)?(?: |$)/i
const STRYKER_LIST_END = /:|--/

/**
 * Stryker's `// Stryker disable [next-line] <all|mutator[,mutator...]>` directives.
 * `Stryker restore` is intentionally not matched: it re-enables mutation testing rather than
 * suppressing it. For the same reason, `eslintRecognizer` never matches `eslint-enable`.
 * @param canonicalContent - The comment's decoration-stripped content.
 * @returns The recognized `stryker` suppression, or `undefined` if `canonicalContent` isn't a `Stryker disable` directive.
 */
export const strykerRecognizer: SuppressionRecognizer = (canonicalContent) => {
  const match = STRYKER_DIRECTIVE.exec(canonicalContent)
  if (!match) return undefined

  const remainder = canonicalContent.slice(match[0].length)
  // Stryker's grammar ends the mutator list at a colon (`Mutator1,Mutator2: reason`); the
  // `--` separator is the eslint-style convention. Whichever comes first ends the list.
  const separator = STRYKER_LIST_END.exec(remainder)
  const ruleListText = separator === null ? remainder : remainder.slice(0, separator.index)
  const reasonText =
    separator === null ? "" : remainder.slice(separator.index + separator[0].length).trim()
  const parsedRules = ruleListText.split(RULE_SEPARATOR).filter(Boolean)
  // A Stryker directive with no mutator list is governed as if it named
  // "all" (Stryker's every-mutator token). That covers a bare
  // "Stryker disable" / "Stryker disable next-line", or a stray separator.
  // It never slips past governance entirely. The eslint recognizer above
  // maps a directive with no rule list onto the every-rule wildcard the same way.
  const rule = parsedRules.length === 0 ? ["all"] : parsedRules

  return { domain: "stryker", rule, reason: reasonText }
}

/** Tried in order; the first recognizer to match a comment's canonical content wins. */
const RECOGNIZERS: readonly SuppressionRecognizer[] = [
  eslintRecognizer,
  typescriptRecognizer,
  prettierRecognizer,
  coverageRecognizer,
  strykerRecognizer,
]

/**
 * Runs every recognizer, in order, against one comment's canonical content.
 * @param canonicalContent - The comment's canonicalized text (see canonicalizeComment).
 * @returns The first matching recognizer's result, or `undefined` if the comment is not a recognized suppression directive.
 */
export function recognizeSuppression(canonicalContent: string): RecognizedSuppression | undefined {
  for (const recognize of RECOGNIZERS) {
    const result = recognize(canonicalContent)
    if (result) return result
  }
  return undefined
}

/**
 * Every allowed `category` value on a suppression exception record. It is the single source of
 * truth `SuppressionCategory` (below) is derived from, not a separate union this array is merely
 * checked against. A member added here without updating the type (or vice versa) is
 * structurally impossible, not only something a test happens to catch.
 */
export const SUPPRESSION_CATEGORIES = [
  "",
  "equivalent-mutant",
  "unreachable-invariant",
  "platform-limitation",
  "tooling-limit",
  "rule-not-applicable",
  "intentional-deviation",
] as const

/**
 * What kind of suppression an exception record is. `""` is a deliberate member, not an omission:
 * it is the "not yet classified" sentinel a freshly-scaffolded stub starts with, the same as
 * `justification`. This field is hand-authored; nothing ever infers it from the comment's text
 * (specs/exceptions.md's rejection of a mechanically-satisfiable model applies identically here).
 *
 * Boundary tests, since several of these are often conflated:
 *
 * - `"equivalent-mutant"` vs. `"tooling-limit"`: `equivalent-mutant` asserts no observable
 *   behavioral difference exists at all. `tooling-limit` asserts a difference *does* exist but
 *   this specific tool can't observe it. A record's prose may admit a production
 *   consequence (a resource leak, unbounded growth) that this test suite cannot see. Such a
 *   record is never `equivalent-mutant`: it's `tooling-limit`.
 * - `"tooling-limit"` vs. `"platform-limitation"`: both describe a behavior mutation-testing
 *   can't verify, but for different reasons. `platform-limitation` means the mutation run
 *   substantiating this record does not exercise the mutated behavior at all. An example is a
 *   Windows-only branch when the mutation run happened on Linux. `tooling-limit` means the
 *   behavior is exercised, but the mutation tool's mechanics can't meaningfully observe the
 *   mutation's effect. Running mutation testing on the missing platform could in principle close a
 *   `platform-limitation`. A `tooling-limit` is an inherent limit of comment-based mutation testing
 *   that no CI change fixes.
 * - `"rule-not-applicable"` vs. `"intentional-deviation"`: would complying with the suppressed
 *   rule change runtime behavior the author considers worse? If yes, it's `intentional-deviation`.
 *   If complying would be a pure no-op refactor because the rule's underlying premise is false for
 *   this code, it's `rule-not-applicable`.
 *
 * No validation ties a `category` to a `domain`: deliberately out of scope.
 */
export type SuppressionCategory = (typeof SUPPRESSION_CATEGORIES)[number]

/**
 * Every allowed `verificationMethod` value on a suppression exception record. It is the single
 * source of truth `VerificationMethod` (below) is derived from. The reason is the same
 * structural-drift safety as `SUPPRESSION_CATEGORIES` above.
 */
export const VERIFICATION_METHODS = [
  "",
  "mutation-run",
  "existing-test-suite",
  "differential-testing",
  "static-reasoning",
  "untestable",
] as const

/**
 * How a suppression's claim was substantiated. `""` is the same deliberate "not yet classified"
 * sentinel `SuppressionCategory` uses, hand-authored the same way, never inferred from comment
 * text.
 *
 * This field means "the strongest evidence obtained for the specific claim this record
 * makes". It does not mean "the only verification that was ever performed on this code". A record
 * may legitimately have more than one kind of evidence. Then record the strongest one
 * obtained, using this precedence: `"mutation-run" > "existing-test-suite" >
 * "differential-testing" > "static-reasoning" > "untestable"`.
 *
 * Anti-gaming rule, applying to every member equally. A verification method must describe evidence
 * that substantiates *this specific record's* claim. Evidence that merely exists somewhere in the
 * same file, test suite, or CI run never counts.
 *
 * - `"mutation-run"`: verified by literally un-exempting the mutant and running Stryker scoped
 *   to the file, observing the survivor (or `NoCoverage`) result.
 * - `"existing-test-suite"`: an already-existing, already-passing test elsewhere independently
 *   proves the claim.
 * - `"differential-testing"`: verified by *executing* multiple input shapes and
 *   comparing outputs. Hand-tracing without execution does not count: that's `"static-reasoning"`.
 * - `"static-reasoning"`: a logical/structural argument alone (type-level invariants, call-graph
 *   analysis, a documented language/API contract), nothing run empirically.
 * - `"untestable"`: deliberately not verified empirically because doing so would be
 *   unsafe/impossible. It is **not** an escape hatch. It never means "verification would have
 *   been inconvenient," "verification wasn't attempted," or "the author was unsure."
 */
export type VerificationMethod = (typeof VERIFICATION_METHODS)[number]

/**
 * One suppression directive discovered in governed source: a raw *finding*, emitted whether or
 * not it is governed by an exception record. `id` is this finding's check-namespaced semantic
 * identity and the exact key an exception record must carry to waive it.
 *
 * `id` = `suppression:<domain>:<rule.join(",")>:<file>:<line>` (see `deriveSuppressionId`). The
 * line is deliberately *in* the identity. Moving a suppressed directive to a new line makes its
 * old record go stale and scaffolds a fresh blank stub at the new line. Both fail the build until
 * a human carries the justification across. No move detection is attempted. An automated
 * registry silently transferring justification between locations is the bypass specs/exceptions.md forbids.
 *
 * `content` is the canonicalized directive comment. `reason` is the text a recognizer
 * (recognizers.ts) mechanically extracts from it: everything after the domain keywords and rule
 * list. Both are evidence for a reviewer and for the `stryker`-domain `"reason"` policy
 * requirement. Neither is stored on the record, which holds only what a human authors plus the
 * structured identity fields.
 */
export interface SuppressionFinding {
  /** The finding's identity: `suppression:<domain>:<rules>:<file>:<line>`. */
  readonly id: string
  /** The tool the directive silences, such as `typescript` or `eslint`. */
  readonly domain: string
  /** The rules the directive names. */
  readonly rule: readonly string[]
  /** The repository-relative path of the file. */
  readonly file: string
  /** The 1-based line of the directive. */
  readonly line: number
  /** The directive comment, canonicalized. */
  readonly content: string
  /** The text after the domain keywords and rule list; `""` when the comment gives none. */
  readonly reason: string
}

/**
 * One row of disable-comments.json: the on-disk exception record shape. `id`/`version`/
 * `justification` are the core every `.repo-contract/exceptions/*.json` registry shares;
 * `category`/`domain`/`file`/`line`/`rule`/`verificationMethod` are this registry's typed
 * metadata. `id` must equal `deriveSuppressionId({ domain, rule, file, line })`: a hand-edited
 * record cannot lie about which finding it waives.
 *
 * `justification` is the one human-authored prose field. It says why this guardrail is
 * deliberately bypassed for an approved architectural reason and what alternatives were
 * considered. It also says what was checked to confirm the finding is real.
 * `category`/`verificationMethod` are hand-authored closed enumerations (see
 * `SUPPRESSION_CATEGORIES`/`VERIFICATION_METHODS`). A freshly-scaffolded stub starts with all
 * three at their empty value. Whether an empty value satisfies policy is
 * checks/suppression-governance.ts's concern, not the validator's.
 */
export interface SuppressionExceptionRecord {
  /** Must equal the id derived from `domain`, `rule`, `file` and `line`. */
  readonly id: string
  /** The record format; always `1`. */
  readonly version: 1
  /** Why the suppression is acceptable, written by a person; `""` on a fresh stub. */
  readonly justification: string
  /** Why the suppression exists; `""` on a fresh stub. */
  readonly category: SuppressionCategory
  /** The tool the directive silences. */
  readonly domain: string
  /** The repository-relative path of the file. */
  readonly file: string
  /** The 1-based line of the directive. */
  readonly line: number
  /** The rules the directive names. */
  readonly rule: readonly string[]
  /** How the finding was confirmed to be real; `""` on a fresh stub. */
  readonly verificationMethod: VerificationMethod
}

/**
 * Printed as JSON to stdout by scripts/suppression-governance/check.ts for repo-contract's
 * `output: { format: "json" }` to parse, and read (never re-derived) by
 * checks/suppression-governance.ts's policy and checks/mutation.ts's Stryker suppression gate.
 *
 * `ok: false` means the script itself could not complete its work. That is a
 * tool-infrastructure/integrity failure. It is distinct from "reconciliation succeeded and found
 * suppressions the policy will go on to reject". The causes are a source file that couldn't be
 * read, or a pre-existing registry that failed validation (left on disk untouched). They also
 * include a `deriveId` collision (two indistinguishable directives), or a reconciled registry
 * that could not be written.
 *
 * On `ok: true`, `findings` is every raw directive discovered (nothing filtered).
 * `activeExceptions` is the reconciled live record for each finding, keyed by finding id.
 * `set(findings.map(id))` equals `set(keys(activeExceptions))` exactly (the policy asserts this
 * bijection). `staleExceptions` is every prior record whose id matched no finding this run. Those
 * are surfaced for the policy to fail on, never removed here. `scaffoldedIds` is the subset of
 * `activeExceptions` keys that were freshly stubbed this run (blank `justification`).
 */
export type SuppressionGovernanceEvidence =
  | {
      readonly ok: true
      readonly registryPath: string
      readonly findings: readonly SuppressionFinding[]
      readonly activeExceptions: Readonly<Record<string, SuppressionExceptionRecord>>
      readonly staleExceptions: readonly SuppressionExceptionRecord[]
      readonly scaffoldedIds: readonly string[]
    }
  | {
      readonly ok: false
      readonly error: string
      readonly registryValidationErrors?: readonly string[]
    }

/**
 * The check-namespaced semantic identity of one suppression directive:
 * `suppression:<domain>:<rule.join(",")>:<file>:<line>`. Injective over a run's findings unless
 * two byte-distinct directives share a domain, rule set, file, and line. That condition can occur.
 * The check surfaces as an integrity failure; the human must make the two directives
 * distinguishable.
 * @param finding - The directive's structured identity fields.
 * @param finding.domain - The suppression's governed domain (`"eslint"`, `"typescript"`, `"stryker"`).
 * @param finding.rule - The rule(s) the directive covers within its domain.
 * @param finding.file - The directive's repository-relative POSIX source path.
 * @param finding.line - The directive comment's 1-indexed source line.
 * @returns The semantic id.
 */
export function deriveSuppressionId(finding: {
  readonly domain: string
  readonly rule: readonly string[]
  readonly file: string
  readonly line: number
}): string {
  return `suppression:${finding.domain}:${finding.rule.join(",")}:${finding.file}:${String(finding.line)}`
}

/**
 * Builds a fresh, blank exception record for a directive that has no matching record yet.
 * Every hand-authored field starts empty. The structured identity fields are copied from the
 * finding. `reconcileExceptions` hands this the canonical id and asserts the result carries it.
 * @param finding - The unmatched directive.
 * @param id - The canonical id `reconcileExceptions` computed (equals `finding.id`).
 * @returns The blank stub record.
 */
export function createSuppressionStub(
  finding: SuppressionFinding,
  id: string,
): SuppressionExceptionRecord {
  return {
    id,
    version: 1,
    justification: "",
    category: "",
    domain: finding.domain,
    file: finding.file,
    line: finding.line,
    rule: [...finding.rule],
    verificationMethod: "",
  }
}

/**
 * The per-registry schema for disable-comments.json, plugged into the generic
 * `validateExceptionRegistry`. It owns the six typed metadata fields on top of the shared core.
 * It also checks that a record's stored `id` matches the id derived from its
 * `domain`/`rule`/`file`/`line`.
 */
export const SUPPRESSION_EXCEPTION_SCHEMA: ExceptionRegistrySchema<SuppressionExceptionRecord> = {
  namespace: "suppression:",
  metadataKeys: ["category", "domain", "file", "line", "rule", "verificationMethod"],
  validateRecord({ core, raw, index, errors }) {
    const { category, domain, file, line, rule, verificationMethod } = raw
    const at = `exceptions[${String(index)}]`

    const domainValid = typeof domain === "string" && domain.length > 0
    if (!domainValid) errors.push(`${at}.domain must be a non-empty string.`)

    const fileValid = checkRepoPath(file, at, errors)
    const lineValid = checkPositiveInteger(line, at, "line", errors)

    const rules =
      getIsStringList(rule) && rule.length > 0 && rule.every((entry) => entry.length > 0)
        ? rule
        : undefined
    if (rules === undefined) {
      errors.push(`${at}.rule must be a non-empty array of non-empty strings.`)
    }

    const categoryValid = checkOneOf(category, SUPPRESSION_CATEGORIES, at, "category", errors)
    const methodValid = checkOneOf(
      verificationMethod,
      VERIFICATION_METHODS,
      at,
      "verificationMethod",
      errors,
    )

    if (
      !domainValid ||
      !fileValid ||
      !lineValid ||
      rules === undefined ||
      !categoryValid ||
      !methodValid
    ) {
      return undefined
    }

    const derived = deriveSuppressionId({ domain, rule: [...rules], file, line })
    if (derived !== core.id) {
      errors.push(
        `${at}.id ${JSON.stringify(core.id)} does not match the id derived from its own domain/rule/file/line (${JSON.stringify(derived)}): this record's addressing key is inconsistent with its identity fields.`,
      )
      return undefined
    }

    return {
      id: core.id,
      version: 1,
      justification: core.justification,
      category,
      domain,
      file,
      line,
      rule: [...rules],
      verificationMethod,
    }
  },
}

/** One suppression found in source, before it is reconciled with the registry: it has no id yet. */
export interface DiscoveredSuppression {
  /** The file, relative to the repository root. */
  readonly file: string
  /** The 1-based line of the directive comment. */
  readonly line: number
  /** The tool the directive belongs to, such as `eslint` or `typescript`. */
  readonly domain: string
  /** The rules the directive covers. */
  readonly rule: readonly string[]
  /** The canonical comment text. */
  readonly content: string
  /** The reason written after the directive, or `""`. */
  readonly reason: string
}

/**
 * @param file - a file path.
 * @returns whether its extension is `.tsx` or `.jsx`, ignoring case, which changes how the scanner reads some tokens.
 */
function getIsJsxFile(file: string): boolean {
  const lower = file.toLowerCase()
  return lower.endsWith(".tsx") || lower.endsWith(".jsx")
}

/**
 * Finds every suppression directive in one file. It tokenizes the file with the TypeScript
 * scanner, never with ESLint, so it can audit a suppression that made ESLint skip a rule.
 * @param ts - the TypeScript compiler API, from the project being scanned.
 * @param relativePath - the file's repository-relative POSIX path.
 * @param text - the file's source text.
 * @returns every directive found, in source order.
 * @example
 * ```ts
 * import * as ts from "typescript"
 * import { discoverSuppressionsInFile } from "repo-contract/helpers"
 *
 * const found = discoverSuppressionsInFile(ts, "a.ts", "// @ts-expect-error: reason\nconst x: number = ''")
 * // [{ domain: "typescript", rule: ["@ts-expect-error"], line: 1, ... }]
 * ```
 * @beta
 * @remarks
 * Never throws for source it cannot parse: the scanner reads any text.
 */
export function discoverSuppressionsInFile(
  ts: TypeScriptApi,
  relativePath: string,
  text: string,
): DiscoveredSuppression[] {
  // Used only to turn a comment's position into its line.
  const sourceFile = ts.createSourceFile(relativePath, text, ts.ScriptTarget.Latest)
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    /* skipTrivia */ false,
    getIsJsxFile(relativePath) ? ts.LanguageVariant.JSX : ts.LanguageVariant.Standard,
    text,
  )

  const found: DiscoveredSuppression[] = []

  /**
   * @param single - whether the comment at the scanner is a single-line one.
   * @returns the directive it holds, or `undefined`.
   */
  const recognizeComment = (single: boolean): DiscoveredSuppression | undefined => {
    const content = canonicalizeComment(scanner.getTokenText(), single ? "single" : "multi")
    const recognized = recognizeSuppression(content)
    if (recognized === undefined) return undefined
    return {
      file: relativePath,
      line: ts.getLineAndCharacterOfPosition(sourceFile, scanner.getTokenStart()).line + 1,
      domain: recognized.domain,
      rule: recognized.rule,
      content,
      reason: recognized.reason,
    }
  }

  walkCommentTokens(ts, scanner, text.length + 1, (single) => {
    const recognized = recognizeComment(single)
    if (recognized !== undefined) found.push(recognized)
  })
  return found
}

/**
 * Collapses directives that share every field, which the registry can only represent once.
 * Directives that share an id but differ in content stay, and the reconciler reports them.
 * @param discovered - every directive found, in discovery order.
 * @returns the findings, each with its id.
 */
function toFindings(discovered: readonly DiscoveredSuppression[]): SuppressionFinding[] {
  const seen = new Set<string>()
  const findings: SuppressionFinding[] = []
  for (const item of discovered) {
    const id = deriveSuppressionId(item)
    const identity = JSON.stringify([
      item.file,
      item.line,
      item.domain,
      item.rule,
      item.content,
      item.reason,
    ])
    if (seen.has(identity)) continue
    seen.add(identity)
    findings.push({
      id,
      domain: item.domain,
      rule: [...item.rule],
      file: item.file,
      line: item.line,
      content: item.content,
      reason: item.reason,
    })
  }
  return findings
}

/** What {@link scanSuppressions} needs. */
export interface SuppressionScanInput {
  /** The TypeScript compiler API, from the project being scanned. */
  readonly ts: TypeScriptApi
  /** The repository-relative folders to scan. `"."` is the whole repository. */
  readonly sources: readonly string[]
  /** The repository-relative path of the exception registry. */
  readonly registryPath: string
  /** File and registry access. */
  readonly capabilities: ExceptionScanCapabilities
}

const registrySchema: StandardSchemaV1<unknown, readonly SuppressionExceptionRecord[]> = {
  "~standard": {
    version: 1,
    vendor: "repo-contract",
    validate: (value: unknown) => {
      const result = validateExceptionRegistry(value, SUPPRESSION_EXCEPTION_SCHEMA)
      return result.ok
        ? { value: result.records }
        : { issues: result.errors.map((message) => ({ message })) }
    },
  },
}

/**
 * @param error - anything thrown.
 * @returns its message.
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Finds every suppression directive in the source folders, then reconciles the exception
 * registry with them. It adds a blank record for each new directive, keeps a record whose
 * directive is gone and reports it as stale, and writes the registry back. It never judges the
 * directives: the policy does.
 * @remarks
 * Pure apart from what `capabilities` does: it reads and writes only through them, and loads no
 * TypeScript of its own, so the caller passes the project's compiler. The `createSuppressionGovernanceCheck()`
 * preset runs it through the `repo-contract suppression-governance` command. It does not throw for a file it cannot
 * read, a registry that fails validation or a failed write. Each comes back as `{ ok: false, error }`.
 * @param input - the compiler API, the folders, the registry path and the file access.
 * @returns the evidence for the policy. `ok: false` means the scan could not finish.
 * @example
 * ```ts
 * import * as ts from "typescript"
 * import { scanSuppressions } from "repo-contract/helpers"
 * import type { ExceptionScanCapabilities } from "repo-contract/helpers"
 *
 * const files: Readonly<Record<string, string>> = { "src/a.ts": "export const a = 1\n" }
 * // In-memory access for the example; a real run reads the repository, as `repo-contract suppression-governance` does.
 * const capabilities: ExceptionScanCapabilities = {
 *   readDirectory: (directory) =>
 *     Promise.resolve(directory === "src" ? [{ name: "a.ts", kind: "file" as const }] : []),
 *   readFile: (file) => Promise.resolve(files[file] ?? ""),
 *   loadRegistry: () => Promise.resolve({ ok: true as const, records: [] }),
 *   writeRegistry: () => Promise.resolve({ ok: true as const }),
 * }
 * const evidence = await scanSuppressions({
 *   ts,
 *   sources: ["src"],
 *   registryPath: ".repo-contract/exceptions/disable-comments.json",
 *   capabilities,
 * })
 * console.log(evidence.ok) // true: a file with no directive leaves the registry empty
 * ```
 * @beta
 */
export async function scanSuppressions(
  input: SuppressionScanInput,
): Promise<SuppressionGovernanceEvidence> {
  const { ts, sources, registryPath, capabilities } = input

  let discovered: DiscoveredSuppression[]
  try {
    const files = await listSourceFiles(capabilities.readDirectory, sources)
    const perFile = await Promise.all(
      files.map(async (file) =>
        discoverSuppressionsInFile(ts, file, await capabilities.readFile(file)),
      ),
    )
    discovered = perFile.flat()
  } catch (error) {
    return { ok: false, error: `Suppression discovery failed: ${messageOf(error)}` }
  }
  const findings = toFindings(discovered)

  const hold = await capabilities.holdRegistry?.(registryPath)
  if (hold?.ok === false) return { ok: false, error: hold.error }
  try {
    return await reconcileSuppressionRegistry(capabilities, registryPath, findings)
  } finally {
    if (hold?.ok === true) await hold.release()
  }
}

/**
 * Reads the registry, reconciles the findings against it and writes it back.
 * @param capabilities - the file and registry access.
 * @param registryPath - the repository-relative registry path.
 * @param findings - this scan's findings.
 * @returns the scan's evidence.
 */
async function reconcileSuppressionRegistry(
  capabilities: ExceptionScanCapabilities,
  registryPath: string,
  findings: readonly SuppressionFinding[],
): Promise<SuppressionGovernanceEvidence> {
  const loaded = await capabilities.loadRegistry(registryPath, registrySchema)
  if (!loaded.ok) {
    return {
      ok: false,
      error: `${registryPath} failed to load and was left unchanged.`,
      registryValidationErrors: loaded.errors,
    }
  }

  const reconciled = reconcileExceptions<SuppressionFinding, SuppressionExceptionRecord>({
    existing: loaded.records,
    findings,
    deriveId: (finding) => finding.id,
    createStub: createSuppressionStub,
  })
  if (!reconciled.ok) {
    return { ok: false, error: `Suppression registry integrity failure: ${reconciled.error}` }
  }
  const { activeRecords, staleRecords, newStubIds } = reconciled.reconciliation

  const write = await capabilities.writeRegistry(
    registryPath,
    flattenExceptionRecords([...activeRecords, ...staleRecords]),
  )
  if (!write.ok)
    return { ok: false, error: `Writing the suppression registry failed: ${write.error}` }

  const activeExceptions: Record<string, SuppressionExceptionRecord> = {}
  for (const record of activeRecords) activeExceptions[record.id] = record

  return {
    ok: true,
    registryPath,
    findings,
    activeExceptions,
    staleExceptions: staleRecords,
    scaffoldedIds: newStubIds,
  }
}
