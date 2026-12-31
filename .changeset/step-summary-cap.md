---
"repo-contract": minor
---

`renderMarkdownSummary()` keeps a summary under GitHub's step summary limit, so a large run's summary still shows.

- **A summary is capped at 1,000,000 UTF-8 bytes by default.** GitHub refuses a step summary over 1,048,576 bytes and then shows none of it. A longer summary is shortened. First, each check's text is cut to an equal share, so every failing check keeps its heading. If that is not enough, the list stops at a whole line. Either way it ends with a note saying so, and every code fence it opens is closed. A summary under the cap is unchanged.
- **`maxBytes` sets the cap, and `DEFAULT_SUMMARY_MAX_BYTES` is the default.** `Infinity` turns the cap off, for a full report written to a file. A `maxBytes` that is not a whole number of at least 1024 is refused with a `RangeError`.
- **`fullTextAt` names where the whole summary is.** Each cut mark then reads `[cut: the rest is in <fullTextAt>]`, and the closing note says `The whole summary is in <fullTextAt>.`, so a reader of a shortened summary knows where to find the rest. Without it the marks point to the run's evidence. A `fullTextAt` that is empty, blank or more than one line is refused with a `RangeError`. repo-contract's own CI uses it to name the `contract-summary` artifact in the step summary.
- **`repo-contract run --summary` and the `markdown` report format are capped the same way,** because both render through `renderMarkdownSummary()`.
