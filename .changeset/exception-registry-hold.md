---
"repo-contract": minor
---

Two commands that change one exception registry at the same time no longer drop each other's change. Before, `repo-contract except` and a check adding blank records each read the registry, changed it and wrote it back, so the later write could overwrite a justification the other had just saved. Now every writer holds the registry with a `<file>.lock` file from before it reads until after it writes. A second writer waits up to 30 seconds and then stops without writing, naming the process that holds it; a lock left on this machine by a crashed command is taken over, and one from another machine never is. New helpers: `updateExceptionRegistry({ path, schema, update })` makes your own change under the hold, and `holdExceptionRegistry({ path })` is the hold alone. `ExceptionScanCapabilities` gains an optional `holdRegistry`, which the `security-network` and `suppression-governance` commands supply; a `--dry-run` scan holds nothing.
