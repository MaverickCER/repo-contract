---
"repo-contract": minor
---

Adds the `createSecurityNetworkCheck()` preset. It reports network capability in shipped source, and an exception registry governs each finding.

Adds the `createSuppressionGovernanceCheck()` preset. Every `eslint-disable`, `@ts-expect-error`, `v8 ignore` and Stryker `disable` needs a justified record.

Adds the `repo-contract security-network` and `repo-contract suppression-governance` commands. They scan with your project's own TypeScript.
