---
"repo-contract": minor
---

Two runs at once no longer mix their logs. A run now holds the log folder with a `.lock` file from `begin()` to `flush()`. A second run that finds the folder held by a running process writes no logs, and says so once through `onProblem`, instead of deleting the first run's logs or pairing its verdicts with the other run's evidence. A hold left on this machine by a run that has ended is taken over; one from another machine never is. A custom `fs` holds the folder only if it supplies the new optional `createExclusiveFile` operation.
