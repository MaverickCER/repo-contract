<!-- Reader: a developer with one task to finish. Goal: finish it. Framework: Diátaxis how-to, numbered steps, a working result at the end, then a Next: link. -->

# Run less on a pull request

On a pull request, only the tests a change can reach need to run. repo-contract works them out from the import graph,
and reports everything whenever it cannot be sure.

1. Give the CI checkout the history it needs to see the base commit. In GitHub Actions, set `fetch-depth: 0` on
   `actions/checkout`. Without it, the command cannot see the base and reports every test.
2. See what a change reaches, and why:

   ```sh
   npx repo-contract affected --base origin/main --explain
   ```

3. Run only those tests. `--tests` prints one file per line:

   ```sh
   npx vitest run $(npx repo-contract affected --base origin/main --tests)
   ```

   When no test is affected the list is empty, and `vitest run` with no files runs them all: the safe direction.

4. Run everything on the main branch after each merge, so a test the narrow run missed runs there. The
   [Guide](../../GUIDE.md#speed-features-and-how-they-are-tested) shows `findEscapes`, which reports such a test.

The result: pull requests run the tests their change reaches, and the main branch runs them all.

Next: [Split mutation testing across CI jobs](shard-mutation.md)
