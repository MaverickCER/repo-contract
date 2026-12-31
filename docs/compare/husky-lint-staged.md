# husky and lint-staged

**In their words.** husky: "Automatically **lint your commit messages**, **code**, and **run tests** upon committing or
pushing." lint-staged: "Run tasks like formatters and linters against staged git files and don't let :poop: slip into
your code base!" (typicode/husky `docs/index.md` at 3f0023dc10d7 and lint-staged/lint-staged `README.md` at
ef74d6e77fb0, read 2026-12-23.)

**Where repo-contract differs.** husky runs a hook script and lint-staged runs commands on staged files; each command
passes or fails by its exit code. repo-contract runs the same tools as checks, keeps their output as evidence, and
lets a policy you write return `pass`, `warn` or `fail` with a reason. An exception, such as a waived advisory, is a
record with an expiry, not a skipped command.

**Use them instead when** all you need is a formatter and a linter on staged files, set up in a minute.

## Move a repository over

1. Keep lint-staged in the pre-commit hook for the fast, staged-file fixes: `npx lint-staged`.
2. Add the contract to the pre-push hook, so the full set runs before code leaves the laptop:

   ```sh
   # .husky/pre-push
   npm run contract
   ```

3. Run the same `npm run contract` in CI ([Run it before every commit and in CI](../../GUIDE.md#run-it-before-every-commit-and-in-ci)).
   CI then judges by the same policies as the laptop.

Next: [lefthook](lefthook.md)
