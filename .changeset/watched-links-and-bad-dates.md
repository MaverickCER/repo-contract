---
"repo-contract": patch
---

Two checks see what they missed before, and Windows writes wait for a busy file.

- **`npm-script --must-not-change`** reports a watched file that the script replaced with a link or a named pipe, even when the link names the same text the file held.
- **An exception record whose `expires` is not text** is reported as a bad field. An object with no text form stopped the whole check with a `TypeError`.
- **The exception registry on Windows** is written even while another process has it open, such as a virus scanner or an editor. The write is tried again for about five seconds; before, it failed at once with `EPERM`.
