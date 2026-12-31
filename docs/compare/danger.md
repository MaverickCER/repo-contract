# Danger JS

**In its words.** "Danger runs after your CI, automating your team's conventions surrounding code review." (danger/danger-js
`README.md` at d68632c88246, read 2026-12-23.)

**Where repo-contract differs.** Danger judges the pull request itself, such as its size or its description.
repo-contract judges the tools' results, with evidence for each. They fit together: repo-contract decides, and Danger
or the [summary recipe](../recipes/summary-as-pr-comment.md) posts the result.

**Use Danger instead when** your rules are about the pull request, not about what the tools found.

## Move a repository over

Keep the Dangerfile for pull request rules. Have it post the contract's Markdown summary as well:

<!-- compile: skip, a Dangerfile runs under Danger, which declares its globals -->

```ts
// dangerfile.ts: `markdown` is a global Danger declares (source/danger.d.ts).
import { readFileSync } from "node:fs"

markdown(readFileSync("reports/contract.md", "utf8"))
```

Write `reports/contract.md` with `npm run contract -- --format=markdown --output=reports/contract.md` before Danger
runs.

Next: [repo-contract compared](README.md)
