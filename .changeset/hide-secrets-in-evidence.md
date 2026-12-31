---
"repo-contract": minor
---

A run now hides secrets from evidence by default.

- **`redact`** on the config: the run collects each secret-named variable's value that any check is given. Before a check's evidence is kept, each one becomes `[redacted]` in its command, arguments, stdout, stderr and spawn error. Each policy's rationale and fix, and an error or string a policy throws, are hidden the same way. Policies, the `onEvidence` and `onVerdict` hooks, logs and saved runs see only the hidden form. A value shorter than eight characters stays, and report files on disk are not read.
- **`getIsSecretEnvName`** is the default name test: a name containing `TOKEN`, `SECRET`, `PASSWORD`, `PASSWD`, `PASSPHRASE`, `PRIVATE`, `CREDENTIAL`, `API_KEY`, `APIKEY`, `ACCESS_KEY`, `AUTHORIZATION`, `BEARER` or `COOKIE`. `redact.getIsSecretName` replaces it, and `redact.values` adds values no variable holds. `redact: false` keeps output as printed.
- **Before:** a check that printed `$GITHUB_TOKEN` put the token in its evidence, its log and any saved run. **After:** they hold `[redacted]`. A policy that matched a secret's literal value in output must now match `[redacted]`, or set `redact: false`.
