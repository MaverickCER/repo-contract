<!-- Reader: a developer deciding whether to adopt repo-contract. Goal: know the six terms in 90 seconds. Framework: Diátaxis explanation, one diagram and one line per term, then a Next: link. -->

# repo-contract in 90 seconds

A run starts each check's command, keeps what happened as evidence, and asks each check's policy for a result. The
results together are the verdict.

```mermaid
flowchart LR
  tier["Tier<br/>basic, app, library, strict"] -->|spreads| check["Check<br/>a command and a policy"]
  check -->|runs| evidence["Evidence<br/>exit, status, output"]
  evidence --> policy["Policy<br/>your function"]
  exception["Exception<br/>a reviewed record"] -.->|lets a named finding pass| policy
  policy -->|pass, warn or fail| verdict["Verdict<br/>every check's result"]
```

- **Check:** an entry in `checks`, keyed by its id. It names a command to run and a policy that judges it.
- **Evidence:** what the command did: its arguments, exit code, how it ended (`status`), its output with secrets
  hidden, its timing, and its parsed output when the check asks for one.
- **Policy:** your function from the evidence to `{ outcome, rationale }`, where the outcome is `pass`, `warn` or
  `fail`. A fail can carry a `fix`: a command to run, or a page to read.
- **Verdict:** every check's result, kept verbatim. The run passes when no check fails; a warning passes and is shown.
- **Exception:** a record in `.repo-contract/exceptions/` that lets one named finding pass, with its justification
  and, if you set one, an expiry. `repo-contract except <id>` fills it in.
- **Tier:** a named set of checks with defaults (`basic`, `app`, `library`, `strict`), so a repository adopts a bar in
  one line and overrides what it must.

Next: [The model](../GUIDE.md#the-model)
