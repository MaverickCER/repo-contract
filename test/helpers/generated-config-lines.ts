// The two lines bin/repo-contract.mjs hands `init` for every generated config. Tests pass the same
// text, so a generated file here equals the one the real command writes.
export const CONFIG_LINES = {
  spawnImport: 'import { spawn } from "node:child_process"',
  envEntry: [
    "// GitHub Actions step files (GITHUB_ENV, GITHUB_OUTPUT, GITHUB_PATH, GITHUB_STATE and",
    "  // GITHUB_STEP_SUMMARY) let a check change later workflow steps, so checks do not get them.",
    "  // To pass one to a check that writes it, name it:",
    '  // env: withholdStepFiles(process.env, { stepFiles: ["GITHUB_OUTPUT"] }),',
    "  env: withholdStepFiles(process.env),",
  ].join("\n"),
}
