---
"repo-contract": patch
---

`renderMarkdownSummary()` shows text a check printed as written, and the package has an OWASP ASVS 5.0 map.

- **A warning or passing row shows its first line in a code span.** A check's output can quote a pull request: a file name, a commit message, a lint message. Before, that line rendered as Markdown, so its HTML, links and `@` mentions took effect in a step summary or a pull-request comment. Now they show as plain text. The backtick run is longer than any inside the line, so the line cannot end the span early. A failing check's rationale was already in a code fence.
- **A carriage return ends a summary row's line, as a line feed does.** Markdown reads a lone carriage return as a line break, so text after one could start a heading of its own. It is now dropped with the rest of the rationale after the first line.
- **[specs/asvs.md](https://github.com/MaverickCER/repo-contract/blob/main/specs/asvs.md) maps each ASVS 5.0 requirement** to the test or document behind it, or to the reason it belongs to the repository that uses the package. The README's security section carries the totals, and `npm run asvs:check` keeps them equal to the map.
- **SECURITY.md states dependency remediation time frames.** A critical advisory is fixed before the next merge, with no waiver; high within 14 days, moderate 30, low and info 90. Libraries with no advisory are reviewed at least every 90 days.
