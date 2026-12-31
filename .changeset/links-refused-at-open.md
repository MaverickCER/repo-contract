---
"repo-contract": patch
---

Files are now opened before they are checked, so a link swapped in between a check and a read is refused instead of followed. The `editorconfig` scan, the `npm-script --must-not-change` hash and `doctor` open each file without following a link and read through that handle, where they used to look at the path and then read it. `init` creates each file below the project without following a link anywhere on the way, so a directory swapped for a link after its check fails the run instead of receiving the file. The cache's walk below its folder now refuses a directory swapped for a link and back during a read on macOS too, where it opens every step with `O_NOFOLLOW_ANY`. The `npm-script` hash also no longer blocks on a FIFO among the watched paths.
