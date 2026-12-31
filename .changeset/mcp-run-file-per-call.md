---
"repo-contract": patch
---

The MCP server's `run_contract` now gives each call its own output file, `node_modules/.cache/repo-contract/mcp-run.<process>.<random>.json`. Before, every call shared `mcp-run.json`, so two calls at once, from one server or from two servers on the same project, could delete each other's run or return the other call's verdict. The file is also removed when a run hits its time limit; before, a run that timed out left it behind.
