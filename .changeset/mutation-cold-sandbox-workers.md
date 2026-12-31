---
"repo-contract": patch
---

`repo-contract mutation run` is cold in two more ways, and warns about survivors that ran no tests.

- **An earlier run's sandbox is deleted before Stryker starts.** Before, `tempDirName` was only deleted after a run, so a run that was stopped left its sandbox for the next one.
- **Stryker runs with one Vitest worker.** A `VITEST_MAX_WORKERS` above 1 was passed through. With more than one worker, Stryker's Vitest runner can run no tests for a mutant and record it as survived. The command now sets it to 1 for Stryker and for each timed-out mutant it runs again, and says so on stderr. Unset, empty and 1 are left alone.
- **A survivor that ran no tests is named on stderr.** Stryker records how many tests each survivor ran. One that ran none says more about the test runner than about the tests, so the command lists the first 10 such survivors by `file:line:column` and counts the rest. The verdict is unchanged.
