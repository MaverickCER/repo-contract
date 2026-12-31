---
"repo-contract": minor
---

Add the `createLockfileCheck()`, `createEnginesCheck()`, `createCodeownersCheck()`, `createEditorconfigCheck()`, `createChangesetCheck()` and `createCommandCheck()` presets to `repo-contract/presets`.
Add the `createGithubActionsCheck()`, `createAdrGovernanceCheck()`, `createOpenssfScorecardCheck()` and `createSizeCheck()` presets, promoted from this repository's own checks.
A repository that adopts one can fail on lockfile URLs, Node version drift, CODEOWNERS syntax, or EditorConfig rules.
It can also fail on a missing changeset or ADR, unpinned actions, a Scorecard floor, a size budget, or any tool's exit code.
