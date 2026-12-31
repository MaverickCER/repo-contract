---
"repo-contract": minor
---

Checks in a config `init` writes no longer get GitHub Actions' step files.

- **`withholdStepFiles(env, options)` returns the environment without `GITHUB_ENV`, `GITHUB_OUTPUT`, `GITHUB_PATH`, `GITHUB_STATE` and `GITHUB_STEP_SUMMARY`.** A check that can write one of these files can set variables, `PATH`, outputs or state for later workflow steps, or fill the step summary past GitHub's limit. Everything else, `GITHUB_ACTIONS` included, is kept. `STEP_FILE_NAMES` lists the five.
- **`stepFiles` passes one through** for a check that writes it: `withholdStepFiles(process.env, { stepFiles: ["GITHUB_OUTPUT"] })`. A name that is not a step file is refused with a `RangeError`, and an unknown option with a `TypeError`.
- **A config `init` writes uses it:** `env: withholdStepFiles(process.env)`, with a comment showing `stepFiles`. An existing config is not changed. See [Upgrading from 0.16 to 0.17](https://github.com/MaverickCER/repo-contract/blob/main/docs/migrations/0.17.0.md#8-a-config-init-writes-withholds-github-actions-step-files).
