# repo-contract compared

One page per tool in the README's [alternatives table](../../README.md#alternatives). Each page quotes what the tool says
it does, from its own repository, with the commit and the date it was read. It then says where repo-contract differs,
when the other tool is the better choice, and how to move one repository over without losing what works.

| Tool                  | The better choice when                                                              | Page                             |
| --------------------- | ----------------------------------------------------------------------------------- | -------------------------------- |
| husky and lint-staged | All you need is a formatter and a linter on staged files, set up in a minute.       | [Compared](husky-lint-staged.md) |
| lefthook              | You want a fast, language-neutral hook runner, and exit codes are judgement enough. | [Compared](lefthook.md)          |
| pre-commit            | You want tools installed for you across languages, without a Node toolchain.        | [Compared](pre-commit.md)        |
| Trunk                 | You want linters installed, versioned and run for you.                              | [Compared](trunk.md)             |
| MegaLinter            | You want one image that lints many languages with no per-tool setup.                | [Compared](megalinter.md)        |
| Danger JS             | Your rules are about the pull request, not about what the tools found.              | [Compared](danger.md)            |

repo-contract is the better choice when a check's verdict must come from what its tool reported, typed and kept as
evidence, rather than from its exit code alone.

These pages describe each tool from its own README at the commit named. A newer release may do more; check its
current docs before you decide.

Next: [husky and lint-staged](husky-lint-staged.md)
