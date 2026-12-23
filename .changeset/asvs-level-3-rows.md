---
"repo-contract": patch
---

Security upkeep.

- A test checks every regular expression in `src/` and `bin/` for super-linear backtracking, with eslint-plugin-regexp.
- SECURITY.md lists the risky components (the optional `typescript` peer and the build tools with install scripts), and a test keeps the list in step with the lockfile.
- Development dependencies are updated past their critical and high advisories: `vite` 8.4.5, `tar` 8.1.12, `ws` 8.23.4, `domutils` 4.1.2, and `@socketsecurity/cli` 1.26.0, which brings a fixed `socket-patch` and `zod`. None of them is shipped.
- The size check measures each entry with the chunks it imports, as an app's bundler ships it.
- A blank `published` date on a security-deps record now names the advisory and says `npm audit` prints its link, in place of a link built in code.
