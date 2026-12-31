# ADR 5: a rule is loosened only by a reviewable record, and one folder is the place a reviewer looks

## Status

Accepted

## Context

Every guardrail needs an escape hatch: a lint disable, a type-checker ignore, a mutation-testing suppression, a waived
advisory, a command a preset starts, an unused dependency. The hatch is quick to use and quick to forget. With AI-assisted
development, plausible justification text is cheap, so a real guardrail can be bypassed without leaving a trail that
anyone notices. Four forces pull against each other.

### Visible and durable versus quick

Forbidding every suppression is wrong, because some are correct. Allowing them with no record is wrong, because no one can
list them. The goal is that each one is visible somewhere a person or a policy can judge it.

### Named fields versus a count

A rule such as "at least N justification entries" is met by enough generic filler. Named prose fields can each be reviewed
against one question. No static check can prove the prose is true.

### Evidence stays complete, and the verdict changes

A check that filters its own findings against an allowlist hides what is wrong from the evidence. A waiver should change
the verdict, never the evidence.

### Stable identity versus churn, and machines versus judgment

A record must follow its finding. If the id depends on the line, an ordinary edit stales it. If it does not, several
findings collide. An automated registry that moves justification between two locations by guesswork would itself be a
bypass. And some review is done by an AI tool whose wording changes on every run, which a keyed record cannot follow.

## Decision

The rules are in [exceptions.md](../exceptions.md).

### One folder of records

Every deliberate loosening is a JSON record in `.repo-contract/exceptions/*.json`. A check emits all its findings and
knows nothing about exceptions. A policy resolves each finding to `forbidden`, `allowed` or `exception`. `exception` is
met only when each field the policy names holds real, non-empty prose.

### Reconciled, never silently removed

`reconcileExceptions` keeps a matching record as written, writes a blank stub for a finding with none, and reports a record
with no finding as stale, which fails the policy. A person retires a record by editing it. The id is semantic and must be
unique across a run's findings. A moved suppression, which changes its line, makes the old record stale and the new one
a blank stub. No heuristic moves justification between locations.

### Hand-written classifications

The fields that classify a suppression, and how its claim was substantiated, are closed lists that a person fills in. They
are never inferred from the comment text.

### Discovery does not depend on the thing it audits

Suppression comments are found with the language's compiler scanner. Dead code is found with the tool run raw, with no
exempt list. The network scan never reads an ESLint comment.

### The registry gives discoverability, not attestation

A blank record fails the build. Nothing checks that a filled-in one is true. The recommended repository setting is a second
approving review on any pull request that touches a registry.

### The primitive is published and small

`repo-contract/helpers` publishes the policy precedence, the field-completeness check, load, reconcile and write. It
decides nothing and matches nothing. Matching, identity and the list of accepted exception types stay in each check.

### Review by AI is advisory

The CodeRabbit check always runs and always records whether a review happened. `not-applicable` and `unavailable` are a
`warn`. A finding is a `warn` that lists the suggestion, and only a defect in this repository's own registry files fails.

## Consequences

- No suppression can bypass a guardrail without appearing somewhere durable that a reviewer can read.
- The suppression check is the one that fails hardest and most visibly among the self-hosting checks. Writing prose that
  holds up in review is the cost, not the comment. In practice the cost changes the outcome: when a new check raised two
  security-rule findings, the fix rewrote the flagged code, and added no suppression.
- Moving a suppressed line fails the build until a person carries the justification across. That is the price of an id that
  cannot collide.
- The registry is a writer. A check that writes it must be ordered before a check that reads it, with a `dependsOn` edge.
- A reviewer trusts the finding-producing code (`deriveId`, the scanners) because it goes through normal review.
- One shared primitive replaced six near-identical copies. A change to its precedence applies to every check.
- `repo-contract/helpers` is Stable. Its exports are permanent, so the vocabulary grows by addition only.
- A preset command needs a written capability review. The review is a visibility gate on this repository's contribution
  process, as a new dependency is a visible `package.json` change. It does not say that a tool is safe.
- Because the unused-dependency check runs raw, each dependency that is started by name and never imported needs a record.
- An AI review that cannot be reproduced cannot gate. Its findings are suggestions adopted where they improve the code. A
  record documents why one was not taken, and an unmatched record is a warning.
- The CodeRabbit finding id hashes the finding's summary, so a re-review with new wording derives a new id.

## Alternatives considered

- **A numeric "N entries" threshold.** A count is met by filler. Use the named prose fields. To require more, name more fields in the
  policy.
- **Find suppressions through the linter's own API.** The system must audit a suppression that caused the linter to be
  bypassed, so it cannot depend on the linter running.
- **Resolve a moved suppression by the nearest line.** It would let an automated registry carry justification between two
  different suppressions. Re-justify at the new line, or keep the directive where it is.
- **A line-free id for suppressions.** `<domain, rule, file>` collides for about 30% of this repository's directives. A
  collision is an integrity failure, not a state to merge. There is no setting. Other checks keep the line out of the id.
- **A sign-off hash that binds a person's approval to the record.** A hash over the authoring fields detects an edit to a signed
  record. It does not show that the sign-off was real. `hashRequirementFields` is published, so a repository can build its own
  gate. For a real second reviewer, require an approving review on changes to `.repo-contract/exceptions/` in branch
  protection or CODEOWNERS.
- **A second, coarser `method` field on every record, or `verifiedBy` filled in from the commit author.** The existing
  classification already says more. An automatic self sign-off is the "believe me" pattern again.
- **Auto-remove a stale record.** It would hide a retirement from the reviewer. Delete it by hand in a pull request.
- **A general matched or unmatched batch result and a canonical-id concept in the core.** It would turn a small primitive into
  an identity framework. Keep matching and identity in the check, and map your vocabulary onto `{ group, category }`:

  ```ts
  import { evaluateExceptionRecord } from "repo-contract/helpers"
  // classifications is a non-empty tuple: [{ group: "eslint", category: "no-restricted-imports" }]
  ```

- **A required `readFile` parameter on the loader.** More friction for the common case, a real file on a real disk. The path is
  trusted input from the check.
- **An allowlist of preset commands that is derived** from `package.json`. The consumer installs those tools, and there is
  nothing to derive it from. Each command has its own record instead.
- **Accept any non-literal `run:` in a preset.** A hidden command could pass review by obfuscation. Only a spread that starts a
  `run:` array is accepted, and it is keyed by its file.
- **Use the published `createDeadCodeCheck()` preset with its exempt list for this repository too.** A config-time exempt list is needed
  before the tool runs. A reconciled registry needs the raw findings first. Consumers keep the preset and its
  `exemptUnusedDevDependencies` option:

  ```ts
  createDeadCodeCheck({ exemptUnusedDevDependencies: ["publint"] })
  ```

- **Leave CodeRabbit outside the contract.** A step outside the evidence model is invisible to it. A bypassed hook or a missing
  CLI would show no signal that a review never ran.
- **A silent pass for `not-applicable` or `unavailable`.** It looks the same as "reviewed, nothing found". Both are a `warn`,
  so a local skip looks like the CI steady state.
- **A `fail` for `not-applicable` or `unavailable`.** Access to the tool, or to CI's GitHub App, is not given everywhere the
  contract runs. The check must not become a hard dependency on a paid credential.
- **Fail the check on a CodeRabbit finding.** Two reviews of one unchanged diff shared none of their four findings. A record keyed on the wording could not be relied on to match. The check could not pass however each finding was handled. To make
  an unreadable reply or a finding block, run the `createAiReviewCheck()` preset with an `error` fallback.
- **Accept `mechanical-reverification` for a CodeRabbit finding.** No tool exists to re-run against an AI finding. Only
  `independent-human-review` is accepted.
