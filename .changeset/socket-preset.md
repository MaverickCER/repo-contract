---
"repo-contract": minor
---

New opt-in preset `createSocketCheck()` runs `socket ci --json` (`@socketsecurity/cli`) and fails when Socket reports an alert your organization's Socket policy blocks, listing each alert with its package path and socket.dev page. Socket's own policy and ignore commands decide what blocks; the preset keeps no second list. With no `SOCKET_CLI_API_TOKEN`, or with the Socket API unreachable, it warns, since nothing was scanned. A pass needs the CLI to exit 0. The scan uploads the dependency manifests to Socket, so `init` never adds it.
