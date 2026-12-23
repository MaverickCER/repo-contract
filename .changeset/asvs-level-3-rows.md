---
"repo-contract": patch
---

Security upkeep.

- A test checks every regular expression in `src/` and `bin/` for super-linear backtracking, with eslint-plugin-regexp.
- SECURITY.md lists the risky components: the optional `typescript` peer and the build tools with install scripts. A test keeps the list in step with the lockfile.
- Development dependencies are updated past their critical and high advisories: `vite` 8.4.5, `tar` 8.1.12, `ws` 8.23.4 and `domutils` 4.1.2. `@socketsecurity/cli` 1.26.0 brings a fixed `socket-patch` and `zod`. None of them is shipped.
- The size check measures each entry with the chunks it imports, as an app's bundler ships it.
- A security-deps record with a blank `published` date now names the advisory. The message says `npm audit` prints its link, in place of a link built in code.
