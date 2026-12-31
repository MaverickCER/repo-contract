<!-- Reader: a developer wiring repo-contract into a real repository. Goal: finish one task per section. Framework: Diátaxis how-to, numbered steps where a task has them, and a Next: link at the end of each section. -->

# repo-contract guide

This guide covers everything past "should I adopt this?": integrating repo-contract properly, defining your own checks, and the full behavior of every moving part. The [README](README.md) covers the pitch and a minimal first contract.

For one task at a time, such as a dated ratchet, a waiver or a monorepo, the [recipes](docs/recipes/README.md) give
the steps. Upgrading from 0.16? Read [the migration guide](docs/migrations/0.17.0.md).

- [The model: evidence, policy, verdict](#the-model)
- [Supplying `spawn` and `env`](#supplying-spawn-and-env)
- [The runner and CI integration](#the-runner-and-ci-integration)
- [Defining checks](#defining-checks)
  - [`run`](#run)
  - [`output`](#output)
  - [Validating parsed output with a schema](#validating-parsed-output-with-a-schema)
  - [`policy`](#policy)
  - [`dependsOn` and `isolated`](#dependson-and-isolated)
- [A fuller example: cross-check policy](#a-fuller-example-cross-check-policy)
- [AI review checks](#ai-review-checks)
- [Presets](#presets)
- [Tiers](#tiers)
- [Tool config helpers](#tool-config-helpers)
- [Running less: affected scope, cache and speed](#running-less-affected-scope-cache-and-speed)
- [Regression detection](#regression-detection)
- [Files repo-contract keeps on disk](#files-repo-contract-keeps-on-disk)
- [Errors](#errors)
- [`Evidence` and `Verdict` shapes](#evidence-and-verdict-shapes)
- [Runtime support](#runtime-support)
- [Accessibility](#accessibility)
- [Advanced: governed exceptions (`repo-contract/helpers`)](#advanced-governed-exceptions)

## The model

```text
Engineering standards
        |
        v
   repo-contract
        |
   .----+----.
   v         v
Evidence   Policy
   |         |
   '----+----'
        v
     Verdict
        |
   .----+----.
   v         v
 Local       CI
```

```text
Check     → What runs? One command and the policy that judges it.
Evidence  → What happened?
Policy    → What does our standard require?
Verdict   → Did the contract pass?
Exception → Which finding is waived, why, and until when?
Tier      → Which checks does a repository like this one start with?
Consumer  → What should happen next?
```

**Evidence** describes what happened: the command, its exit code, signal, timing, captured stdout/stderr, and, if requested, parsed output. Evidence never decides whether the result was acceptable.

**Policy** is repository-owned. It returns:

```ts
{
  outcome: "pass" | "fail" | "warn"
  rationale: string
}
```

`rationale` is mandatory for every outcome, including `"pass"`. It should contain enough actionable detail (file/line locations, rule IDs, test names, counts) that the result is understandable without rerunning the check.

`"warn"` is non-blocking: the policy's requirements were satisfied, but the evidence is worth surfacing. Whether an observation deserves `"warn"` or a plain `"pass"` is a repository-owned decision. The package gives you the outcome and the mandatory rationale; it doesn't compute "margin" on your behalf.

**Verdict** aggregates every policy result. `passed` is `true` only when every outcome is `"pass"` or `"warn"`; `"fail"` is the only outcome that fails the run.

**The consumer** decides what to do with the verdict. CI can block a merge, a script can set an exit code, and a bot or human can inspect the result. `Verdict` is returned alongside `Evidence`, never merged into it. A consumer therefore has both `evidence.checks[id]` and `verdict.checks[id]` independently. See [Evidence, policy rationale, and consumer judgment](specs/architecture.md#evidence-policy-rationale-and-consumer-judgment) for why these responsibilities stay separate.

### Five levels of control

Start at the top and step down only when you need more control. Each level is built from the one below it, so a step down keeps everything that already works.

<!-- ladder:start -->

1. **A tier**: one line adopts a whole bar. See [Tiers](#tiers).

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createLibraryTier } from "repo-contract/tiers"

export default defineRepoContract({
  spawn,
  env: process.env,
  ...createLibraryTier({ Coverage: { thresholds: { lines: 90 } } }),
})
```

2. **Presets**: pick the checks one by one, each with its options. See [Presets](#presets).

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createLintCheck, createTestCheck, createTypecheckCheck } from "repo-contract/presets"

export default defineRepoContract({
  spawn,
  env: process.env,
  checks: { Lint: createLintCheck(), Typecheck: createTypecheckCheck(), Tests: createTestCheck() },
})
```

3. **Your own check**: any command, judged by your policy. See [Defining checks](#defining-checks).

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"

export default defineRepoContract({
  spawn,
  env: process.env,
  checks: {
    Licenses: {
      run: ["npx", "license-checker", "--onlyAllow", "MIT;ISC;Apache-2.0"],
      policy: ({ result }) =>
        result.exitCode === 0
          ? { outcome: "pass", rationale: "Every dependency has an allowed license." }
          : { outcome: "fail", rationale: result.stdout.slice(0, 500) },
    },
  },
})
```

4. **A preset's policy, extended**: keep a preset's command and judgement, and add your own rule on top. Every preset's
   policy is reachable from its factory, as in `createLintCheck().policy`, and `{ ...createLintCheck(), run: [...] }` keeps the policy while changing the command.

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createLintCheck } from "repo-contract/presets"

const base = createLintCheck()
export default defineRepoContract({
  spawn,
  env: process.env,
  checks: {
    Lint: {
      ...base,
      policy: async (ctx) => {
        const verdict = await base.policy(ctx)
        const slow = ctx.result.durationMs > 120_000
        return slow && verdict.outcome === "pass"
          ? { outcome: "warn", rationale: `${verdict.rationale} Lint took over two minutes.` }
          : verdict
      },
    },
  },
})
```

5. **The bare runner**: call `runRepoContract` yourself and decide what the verdict means. See [The runner and CI integration](#the-runner-and-ci-integration).

```ts
import { spawn } from "node:child_process"
import { runRepoContract } from "repo-contract"

const { verdict } = await runRepoContract({
  spawn,
  env: process.env,
  checks: {
    Build: {
      run: ["npm", "run", "build"],
      policy: ({ result }) => ({
        outcome: result.exitCode === 0 ? "pass" : "fail",
        rationale: `exit ${result.exitCode}`,
      }),
    },
  },
})
process.exitCode = verdict.passed ? 0 : 1
```

<!-- ladder:end -->

Next: [Supplying spawn and env](#supplying-spawn-and-env)

## Supplying `spawn` and `env`

`spawn` and `env` are required fields on the config. The library under `dist/` never imports a process-spawning implementation or reads `process.env` (see [Consumer-supplied capabilities](specs/capabilities.md#consumer-supplied-capabilities)). The `repo-contract` CLI in `bin/` is the exception: `affected`, `doctor`, `init --install`, `quick-start`, `npm-script`, `run` and `mutation run` start processes, and [Runtime support](#runtime-support) says which. You supply both as trusted capabilities, which repo-contract calls with a resolved command/argv/options. It does not inspect, wrap, or sanitize them.

**Steps.**

1. On macOS or Linux, pass `spawn` from `node:child_process` and `env: process.env` to `defineRepoContract`.
2. On Windows, install `cross-spawn`, pass it as `spawn`, and pass its `sync` as `killProcessTree`.
3. Leave `shell` off. Set it on the one check that needs shell operators, if any does.
4. Run the contract. Each secret-named variable's value is hidden in evidence by default: [Secrets in evidence](#secrets-in-evidence) says how to widen it.

**macOS/Linux:** plain `node:child_process` is enough:

```ts
import { spawn } from "node:child_process"

export default defineRepoContract({ spawn, env: process.env, checks: {/* ... */} })
```

**Windows:** install [`cross-spawn`](https://www.npmjs.com/package/cross-spawn) and pass it instead. Most npm-installed CLI tools (`eslint`, `prettier`, `tsc`, …) resolve to `.cmd` shims. Plain `node:child_process.spawn` refuses to run those without `shell: true` (Node's own CVE-2024-27980 mitigation). `cross-spawn` resolves `.cmd`/`.bat` shims and quotes arguments safely for `cmd.exe`, **without** turning on shell metacharacter interpretation:

```ts
import { spawn as crossSpawn, spawnSync as crossSpawnSync } from "cross-spawn"

export default defineRepoContract({
  spawn: crossSpawn,
  env: process.env,
  // Optional: lets a timed-out/aborted/Ctrl+C-killed check's full process
  // tree (not just its immediate process) get cleaned up on Windows too.
  killProcessTree: crossSpawnSync,
  checks: {/* ... */},
})
```

This is `cross-spawn` 8, which has named exports only. On `cross-spawn` 7 the synchronous function is named `sync`: `import { spawn as crossSpawn, sync as crossSpawnSync } from "cross-spawn"`.

**`cross-spawn` does not mean "shell execution."** These are two independent choices:

| `Spawner` choice | `shell` option    | Result                                                                         |
| ---------------- | ----------------- | ------------------------------------------------------------------------------ |
| native `spawn`   | `false` (default) | argv-only, no shell interpretation                                             |
| `cross-spawn`    | `false` (default) | Windows `.cmd`/`.bat` resolution + safe `cmd.exe` quoting, always argv-only    |
| either           | `true`            | shell metacharacters (`&&`, `\|`, …) interpreted; a per-check or global opt-in |

Passing `cross-spawn` fixes Windows command resolution; it does not by itself enable shell metacharacter interpretation. `check.shell` (or the config-level `shell` default) is the separate, explicit opt-in for that. See [SECURITY.md](SECURITY.md) before enabling it. `repo-contract` doesn't ship a ready-made spawner of its own, on purpose (see [Consumer-supplied capabilities](specs/capabilities.md#consumer-supplied-capabilities)'s Alternatives).

### Secrets in evidence

A check can print a secret it was given, and evidence goes to policies, logs and saved runs. So by default a run hides it. The run collects the value of each secret-named variable that any check is given. Before a check's evidence is kept, each of those values becomes `[redacted]` in its command, arguments, stdout, stderr and spawn error. Each policy's rationale and fix are hidden the same way, before `onVerdict` sees them. So is an error a policy throws: its message, stack and other text fields are rewritten in place, so it keeps its class and identity, and so are the errors its `cause` and `errors` hold. A thrown string comes back hidden. `getIsSecretEnvName` decides which names count: a name containing `TOKEN`, `SECRET`, `PASSWORD`, `PASSWD`, `PASSPHRASE`, `PRIVATE`, `CREDENTIAL`, `API_KEY`, `APIKEY`, `ACCESS_KEY`, `AUTHORIZATION`, `BEARER` or `COOKIE`, in any case. A value shorter than eight characters stays, since hiding `true` or `1` would hide ordinary words.

```ts
import { spawn } from "node:child_process"
import { readFileSync } from "node:fs"
import { defineRepoContract, getIsSecretEnvName } from "repo-contract"

export default defineRepoContract({
  spawn,
  env: process.env,
  redact: {
    // Extends the default; a function here replaces it.
    getIsSecretName: (name) => getIsSecretEnvName(name) || name.startsWith("VAULT_"),
    // A secret no variable holds, such as one a check reads from a file.
    values: [readFileSync(".deploy-token", "utf8").trim()],
  },
  checks: {/* ... */},
})
```

`redact: false` keeps output and rationales exactly as written. Redacted JSON output parses, because `[redacted]` holds no quote. `serializeRun` and `createRepoContractLogs` write the hidden form. The result cache stores what its caller hands it; `mutation run` stores the Stryker report, which holds no check evidence. Redaction hides each value as written and in four encoded forms: URL-encoded, base64 with and without padding, and base64url. When a check's environment holds a username variable (`USER`, `USERNAME`, `LOGIN`, or a name ending in `_USER`, `_USERNAME` or `_LOGIN`), the Basic auth form `user:secret` is hidden too, as written and encoded. Set `redact.hex: true` to also hide each secret's lower and upper case hex. A secret encoded together with other text the run cannot predict, or in any other encoding, shows. Set `redact.emails: true` to hide email addresses a tool prints, such as commit authors, as `[redacted-email]`: evidence may otherwise hold personal data, and your app chooses how long to keep it. Run logs and manifests hold no user names or email addresses. A secret no check's environment or `redact.values` holds is unknown to the run. A report file a check writes to disk stays as the tool wrote it: a policy that reads one gets the raw text, and only its rationale, fix and thrown errors are hidden. Any other object stays untouched, thrown or held in an error's field, because it may be your own, such as a config or request headers. A frozen error, a getter and a read-only field are left as they are too. The run follows `cause` and `errors` eight levels below the thrown error; an error deeper than that keeps its text. Evidence records each command as written, so keep secrets out of `run` and pass them through `env`. Keep secrets out of the commands' output where you can, and give each check only the variables it needs. Storing, rotating and destroying the secrets themselves, in a vault or your CI's secret store, stays your app's job; the `createSecuritySecretsCheck()` preset finds any that were committed to source.

Next: [The runner and CI integration](#the-runner-and-ci-integration)

## The runner and CI integration

**Steps.**

1. To try a tier before anything is written, run `npx repo-contract run --tier basic` (or `app`, `library`,
   `strict`). It runs the tier here with no config, prints the same lines as the runner, and ends with the `init`
   command that keeps it. It takes the runner's `--format`, `--output`, `--summary` and `--json`. In a project that
   has a config, `repo-contract run` without `--tier` runs the project's own `contract` script.
2. Run `npx repo-contract init --dry-run` to see what it would write, then `npx repo-contract init`.
3. Run `npm run contract`. It prints each check's outcome and exits 0 when the verdict passes.
4. Add `--ci github` to write a GitHub Actions workflow that installs and runs the contract. Any other CI runs the
   `contract` script and reads its SARIF or JUnit report.
5. Add `--agents` to write `AGENTS.md`, so a coding agent runs the contract before it calls a change done.
6. If `init` fails, or `npm run contract` does not start, run `npx repo-contract doctor --setup`. It lists every
   setup problem at once, each with the command that fixes it, and changes nothing.

### Why your runner owns the run

The contract runs as a library, not as a repository-wide command. Your repository owns the entry point, the process-spawning capability, and the environment it runs with. That keeps the contract composable, and the package never becomes another opaque layer between you and your tools. The `repo-contract` CLI runs checks itself only for `run --tier`, a trial with no config, passing Node's `spawn` and `process.env` as the config `init` writes does. Otherwise it scaffolds and explains a config, and runs helper commands such as `mutation run`; `run` without `--tier` and `mcp` start your own contract script, as `npm run contract` does. Its help lists every command.

`npx repo-contract init` (see the [README's Quick Start](README.md#install-and-verify)) automates writing the files below. It is a one-time scaffold, not a runtime:

- It detects your `package.json`'s existing devDependencies.
- It generates `repo-contract.config.mts` and `scripts/contract.mjs` from them.
- It adds a `"contract"` entry in `package.json`'s own `scripts`, or leaves an existing one untouched.
- It writes a minimal config for each tool the config runs that has none: `tsconfig.json`, `eslint.config.mjs`,
  `vitest.config.ts`, `knip.json`, `.prettierrc.json` and `.secretlintrc.json`. A file under another name the tool
  reads, such as `eslint.config.js`, counts as present. With Prettier it also writes a `.prettierignore` that skips
  `reports/`, where the tools write their reports.
- The runner it writes creates `reports/` before the run, because some tools, such as secretlint, write a report
  there without creating the folder. A runner you write yourself needs the same step.
- It ends with a `Next:` block: the run command, `npx repo-contract explain`, and the Guide section for tiers.

Four flags take it further. Nothing they do overwrites a file.

- `--install` installs the tools the tier needs that your devDependencies lack, plus `tsx` and what the generated
  configs import, at the versions this package is tested with. It uses the package manager your lockfile names
  (npm, pnpm or Yarn; npm when there is none, and `init` says so when it finds only a lockfile it does not
  support), with no shell. Without `--preset` it uses the `basic` tier, so
  the config it writes spreads `basic`.
- `--ci github|none` writes `.github/workflows/contract.yml`, which installs and runs the contract on Node 24, pins
  its actions by commit, and uploads the SARIF report to code scanning. The default is `none`.
- `--agents` writes `AGENTS.md` for coding agents: [`AGENTS.md` for coding agents](#agentsmd-for-coding-agents)
  shows it.
- `--dry-run` prints every file it would write, the `package.json` change and the install command, and writes
  nothing.

It never runs a check itself and never becomes a prerequisite for `npm run contract`. Everything it writes is yours from the moment it lands, indistinguishable from writing it by hand. Everything after that is `npm run contract`, exactly as below, whether you got there via `init` or by typing this out yourself.

`runRepoContract()` never calls `process.exit()` itself; your integration decides what to do with the result. That file is the whole integration:

<!-- This block matches, byte for byte, the file init writes, wrapped for Prettier's default width of 80. -->

<!-- prettier-ignore -->
```ts
// scripts/contract.mjs: the entry point, and the whole of it
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs"
import { renderReport, runRepoContract, serializeRun } from "repo-contract"
import config from "../repo-contract.config.mjs"

// Some tools write their report into reports/ but do not create the folder.
mkdirSync("reports", { recursive: true })
const run = await runRepoContract(config)
// --format=<name> writes one report: sarif, junit, ctrf, annotations, badge, markdown or json.
// --output=<path> sends it to that file, and the usual lines still print.
/** @param {string} name a flag name, such as "format" */
const option = (name) =>
  process.argv
    .find((arg) => arg.startsWith(`--${name}=`))
    ?.slice(name.length + 3)
const format = option("format")
const output = option("output")
const location = "repo-contract.config.mts"
const root = process.cwd()
let failed = false
// A report that cannot be rendered is named and fails the run; everything else still prints.
/** @param {string} name a report format, such as "sarif" */
const render = (name) => {
  try {
    return renderReport(run, name, { location, root })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    console.error(`Could not write the ${name} report: ${reason}`)
    failed = true
    return undefined
  }
}
const report = format === undefined ? undefined : render(format)
if (report !== undefined && output !== undefined) writeFileSync(output, report)
// --summary=<path> also appends the markdown report to that file, such as $GITHUB_STEP_SUMMARY.
const summary = option("summary")
const summaryText = summary === undefined ? undefined : render("markdown")
if (summary !== undefined && summaryText !== undefined)
  appendFileSync(summary, summaryText)
if (report !== undefined && output === undefined) {
  process.stdout.write(report)
} else if (process.argv.includes("--json")) {
  // The evidence and verdict documents, each valid against its repo-contract/schema file.
  const { evidence, verdict } = serializeRun(run)
  console.log(
    `{ "evidence": ${evidence.trim()}, "verdict": ${verdict.trim()} }`,
  )
} else {
  // In GitHub Actions each check folds into a group titled with its outcome, so the log opens short.
  const grouped = config.env?.GITHUB_ACTIONS === "true"
  for (const [id, result] of Object.entries(run.verdict.checks)) {
    const label = result.skipped ? "SKIP" : result.outcome.toUpperCase()
    const line = `[${label}] ${id}`
    console.log(grouped ? `::group::${line}` : `${line}: ${result.rationale}`)
    // A line of tool output that starts with :: would run as a workflow command, so it is defused.
    if (grouped) console.log(result.rationale.replace(/^(\s*)::/gm, "$1: :"))
    // The next step a policy gave, printed last so it is the line to copy.
    const fix = result.outcome === "pass" ? undefined : result.fix
    if (fix?.command) console.log(`  Fix: ${fix.command}`)
    if (fix?.docs) console.log(`  Docs: ${fix.docs}`)
    if (grouped) console.log("::endgroup::")
  }
  // An interrupted run (Ctrl-C, a CI cancel) names the checks it stopped; the verdict has failed.
  const unfinished = run.verdict.unfinished ?? []
  if (unfinished.length > 0)
    console.log(`[STOPPED] did not finish: ${unfinished.join(", ")}`)
}
process.exitCode = run.verdict.passed && !failed ? 0 : 1
```

The config is `repo-contract.config.mts`, not `.ts`. An `.mts` file is always ESM to Node, whether or not your `package.json` has `"type": "module"` set (`npm init`'s default output doesn't). Without that setting, a plain `.ts` config would compile to CommonJS, while this `.mjs` runner (ESM by its own extension) imports it. Node's CJS/ESM default-export interop would then silently hand `runRepoContract` the wrong shape. `config.checks` ends up `undefined`, and the run fails with `InvalidRepoContractConfigError` before anything spawns.

```json
{
  "scripts": {
    "contract": "tsx scripts/contract.mjs"
  }
}
```

`tsx` loads the TypeScript config and runner; add it as a devDependency alongside the CLIs your own checks invoke (repo-contract bundles none of them). The same contract definition then runs locally and in CI:

```sh
npm run contract
```

Point a `precommit`, `prepublishOnly`, or CI job at that command. `spawn`, `env`, and the installed toolchain are consumer-supplied and can differ per environment. What stays identical is the contract definition and the code path, with no hidden state. This repository uses its own `repo-contract.config.ts` to validate itself (see [CONTRIBUTING.md](CONTRIBUTING.md)).

For an agent or a bot, `npm run --silent contract -- --json` prints one JSON object instead of the lines. Its `evidence` and `verdict` are the two documents [`serializeRun`](#persisting-a-run-and-publishing-a-summary) writes, each valid against its `repo-contract/schema` file. `--silent` keeps npm's banner out of stdout. The exit code is the same in both modes.

### `AGENTS.md` for coding agents

`repo-contract init --agents` writes the file below, with your package manager's run command. It tells an agent
that reads `AGENTS.md` to run the contract before it calls a change done, and to act on each failure's `fix`. The run writes its
JSON to a file, so a package manager's own output lines cannot break parsing. When `AGENTS.md` already exists, `init`
keeps it, and you can paste the `## Repository contract` section in yourself:

````md
<!-- Generated by repo-contract init. This file is yours: edit it freely. -->

# Agent instructions

## Repository contract

Before you say a change is done, run the contract and read its verdict:

```sh
npm run contract -- --format=json --output=contract-run.json
```

It exits 0 when the verdict passes. `contract-run.json` holds `{ "evidence", "verdict" }`. For each entry in
`verdict.checks` whose `outcome` is `fail` or `warn`, read its `rationale`, then run its `fix.command` or
read its `fix.docs` when it names one. Fix the cause and run the contract again; do not weaken a check or its
config to make it pass. `contract-run.json` is a local report: do not commit it.

The checks are in `repo-contract.config.mts`. The skill for writing checks and policies ships with the package,
in `node_modules/repo-contract/skills/repo-contract/SKILL.md`.
````

### An MCP server for coding agents

`repo-contract mcp` serves the contract to a coding agent over the [Model Context Protocol](https://modelcontextprotocol.io/specification/2026-07-28)
on stdin and stdout. Point the agent's client at the command `npx repo-contract mcp`, run in the repository; `-C <dir>`
serves another folder. It answers clients of protocol 2026-07-28, and older clients that open with `initialize` on
2025-11-25 or 2025-06-18.

| Tool           | What it runs                                                                    | Arguments                                |
| -------------- | ------------------------------------------------------------------------------- | ---------------------------------------- |
| `run_contract` | `npm run --silent contract -- --format=json`, then returns each check's verdict | `timeoutMinutes`, 1 to 120 (default 30)  |
| `explain`      | `repo-contract explain --json`                                                  | none                                     |
| `affected`     | `repo-contract affected --json`                                                 | `base`, a git revision                   |
| `except`       | `repo-contract except <id> --set field=text --json`                             | `id`, and `set` as field names with text |
| `exceptions`   | `repo-contract exceptions --json`                                               | none                                     |

Each call starts one fixed command in a child process, with no shell except npm's on Windows. An argument that could
read as an option, such as a `base` that starts with `-`, is refused. `run_contract` runs your own contract script, so
connect the server only to an agent you would let run `npm run contract`. Each run's JSON goes to its own file,
`node_modules/.cache/repo-contract/mcp-run.<process>.<random>.json`, so two calls at once never read each other's run,
and the file is removed however the run ends. A cancelled call, or a closed stdin, stops the command it started.

Next: [Reporting while a run is going](#reporting-while-a-run-is-going)

## Reporting while a run is going

`runRepoContract(config, options)` takes two optional hooks so a caller can show progress and keep each check's output, secrets hidden, without waiting for the whole run:

**Steps.**

1. Pass `onEvidence` to `runRepoContract` to show each check as soon as its process ends.
2. Pass `onVerdict` to show each policy's result as it settles.
3. Keep both hooks for reporting: the run ignores what a hook returns and anything it throws.

- `onEvidence(checkId, evidence)` is called once for each check as soon as its process has ended. That call comes before any policy runs, and possibly before the run's other checks have finished.
- `onVerdict(checkId, result)` is called once for each check as soon as its policy has returned a valid result. Policies run after every check's evidence is assembled (a policy can read any other check's evidence). These calls therefore come once the checks have all finished, in the order the policies settle.

A hook's return value is ignored and a hook that throws is ignored too: reporting never changes what a run does.

`repo-contract/helpers` ships the two hooks most callers want, which keep one log per check:

```ts
import { runRepoContract } from "repo-contract"
import {
  createEvidenceLogHandler,
  createVerdictLogHandler,
  createRepoContractLogs,
} from "repo-contract/helpers"

const logs = { cwd: process.cwd() } // directory defaults to reports/contract/logs, mode to "failing"
const run = await runRepoContract(config, {
  onEvidence: createEvidenceLogHandler(logs), // the output, secrets hidden, the moment a check's evidence exists
  onVerdict: createVerdictLogHandler(logs), // the verdict, at the top of the same file
})
await createRepoContractLogs(logs).flush() // writes happen in the background, in order
```

Creating the first hook removes the logs of an earlier run, and a log is overwritten if it exists. With the default `"failing"` mode, the log of a check that passed is removed once its verdict is known. `"all"` keeps every log, and `"off"` writes none. A disk problem is told once through `onProblem` and never thrown. A run holds the folder with a `.lock` file until `flush()`: a second run at the same time writes no logs and says so through `onProblem`, so two runs never mix their logs. A hold left on this machine by a run that has ended is taken over; a hold from another machine, as on a shared folder, never is.

Next: [Persisting a run and publishing a summary](#persisting-a-run-and-publishing-a-summary)

## Persisting a run and publishing a summary

To keep a record that a dashboard, a reviewer, or the next run can read, store the run. The runner above prints the run and forgets it.

**Steps.**

1. Call `serializeRun(run)` and write its evidence and verdict documents to files.
2. Call `renderMarkdownSummary` with the run's raw `verdict` and `evidence`, then append the text to `$GITHUB_STEP_SUMMARY` or post it as a pull-request comment.
3. For code scanning, write a SARIF report and upload it: [Upload results to code scanning](#upload-results-to-code-scanning-sarif).

`serializeRun` turns the raw result into the two JSON documents that match the published `repo-contract/schema` files. Each carries its own `version` field, so a stored document stays interpretable independently of the package version that wrote it (see [VERSIONING.md](VERSIONING.md#evidence-and-verdict-schema-versioning)). The schema files are JSON Schema draft-07, which Ajv's default `Ajv` class and most validators read. Each also ships as a 2020-12 copy, `repo-contract/schema/evidence.2020-12` and `repo-contract/schema/verdict.2020-12`. Use that copy with `Ajv2020` from `ajv/dist/2020`, because Ajv's 2020 class refuses draft-07 and its default class refuses 2020-12 (Ajv's [JSON Schema docs](https://ajv.js.org/json-schema.html)).

`renderMarkdownSummary` takes the raw `verdict` and `evidence` from the run, not the serialized JSON. It renders a summary for `$GITHUB_STEP_SUMMARY` or a pull-request comment with:

- failures, with their whole rationale in a code fence;
- warnings and passes, with the first line of each in a code span;
- the slowest checks.

Text a check printed shows as written. Its HTML, links and `@` mentions do not take effect, so a file name or commit message from a pull request cannot add markup to the summary.

A summary stays under 1,000,000 UTF-8 bytes (`DEFAULT_SUMMARY_MAX_BYTES`), because GitHub shows nothing of a step summary over 1,048,576 bytes. A longer one is shortened: each check's text is cut to an equal share, then the list stops at a whole line if that is not enough, and a closing note says so. `maxBytes` sets the cap, and `Infinity` turns it off for a full copy written to a file. If you keep that full copy, pass `fullTextAt` to name it, such as `{ fullTextAt: "reports/contract-summary.md" }`: each cut mark and the closing note then say where the rest is. repo-contract's own CI does this: it writes the full copy to `reports/contract-summary.md`, uploads it as the `contract-summary` artifact, and names that artifact in the step summary.

Neither function touches the filesystem; you decide where the output goes:

```ts
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs"
import { renderMarkdownSummary, runRepoContract, serializeRun } from "repo-contract"
import config from "../repo-contract.config.mjs"

const run = await runRepoContract(config)
const { evidence, verdict } = serializeRun(run)
mkdirSync("reports/contract", { recursive: true })
writeFileSync("reports/contract/evidence.json", evidence)
writeFileSync("reports/contract/verdict.json", verdict)
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, renderMarkdownSummary(run.verdict, run.evidence))
}
process.exitCode = run.verdict.passed ? 0 : 1
```

The [API reference](https://maverickcer.github.io/repo-contract/api/) is authoritative for both signatures.

### Upload results to code scanning (SARIF)

`renderSarif(run.verdict, { location })` turns a verdict into a SARIF 2.1.0 log, the OASIS format GitHub code scanning imports. Each `fail` becomes an `error` result and each `warn` a `warning`, sorted by check id. Each result points at the places its rationale names, read as the annotations read them: each line that starts with `file:line` or `file:line:column`, such as a lint error. `getPlacesIn(rationale, { root })` is that reader, exported. A check that names no place points at line 1 of `location`, a repository-relative path such as your config file. Pass `root`, the repository's absolute path, to place ESLint's absolute paths; the runner `init` writes passes its working directory. A place outside the repository is dropped. Code scanning annotates only a result's first location, so a check that names several places becomes one result per place, each message that line's text followed by `(place 2 of 5)`. Every result has a location, because code scanning shows no result without one, and every rule has the full description GitHub marks as required. A log over 25,000 results (`SARIF_RESULTS_PER_RUN`) throws a `RangeError` rather than drop places. `groupSarifRuns(verdict, options)` then splits it into one log per check, each with the stable category `repo-contract/<check id>`: render each group with `renderSarif(group.verdict, { ...options, category: group.category, waived: group.waived })` and upload it on its own, leaving the upload action's `category` input unset. `repo-contract run` and the runner `init` writes name a report they cannot render on stderr, print every check, and exit 1. `places` takes your own reader instead, `(check, result) => places`, and `places: false` points every result at `location`. The message is the rationale, then the fix command and docs link. `includePassed: true` adds passes as results of kind `pass`, and `toolVersion` records the version. Tests validate the output against the official OASIS schema.

```ts
import { writeFileSync } from "node:fs"
import { renderSarif } from "repo-contract"

writeFileSync(
  "reports/contract.sarif",
  renderSarif(run.verdict, { location: "repo-contract.config.mts" }),
)
```

Upload it in GitHub Actions with `github/codeql-action/upload-sarif`, pinned by commit, in a job with `security-events: write`.

### Other report formats

Each writer is a pure function of the verdict, and of the evidence where a format records time. None writes a file; `run` below is the result of `await runRepoContract(config)`.

| Writer                                   | Format                                                     | Where it goes                                                            |
| ---------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------ |
| `renderJunit(run.verdict, run.evidence)` | JUnit XML, one test case per check                         | Any CI that reads JUnit XML into a test results tab                      |
| `renderCtrf(run.verdict, run.evidence)`  | CTRF JSON (Common Test Report Format); a `warn` is `other` | A CTRF reporter, such as one that posts to the job summary               |
| `renderAnnotations(run.verdict)`         | GitHub Actions workflow commands                           | Printed to stdout in a workflow step; each finding shows on the run page |
| `renderBadge(run.verdict)`               | shields.io endpoint JSON                                   | Publish it and point `https://img.shields.io/endpoint?url=` at it        |

The runner `init` writes picks one by name: `npm run contract -- --format=junit --output=reports/contract.junit.xml` writes the file and prints the usual lines, and `--format` alone prints only the report. In your own runner, `renderReport(run, format, { location })` does the same, and `REPORT_FORMATS` lists the names: `json`, `markdown`, `sarif`, `junit`, `ctrf`, `annotations` and `badge`.

JUnit has no warning state, so a `warn` passes with its rationale in `system-out`. Annotations read the rationale instead: each line that starts with `file:line` or `file:line:column`, as the lint, secrets, GitHub Actions and network presets write them, becomes an annotation on that line of the diff. The runner passes its working directory as `root`, so ESLint's absolute paths are placed too. In GitHub Actions the runner also folds each check into a `::group::` titled with its outcome, and turns any rationale line that starts with `::` into `: :`, so tool output cannot run a workflow command.

```ts
import { writeFileSync } from "node:fs"
import { renderJunit } from "repo-contract"

writeFileSync("reports/contract.junit.xml", renderJunit(run.verdict, run.evidence))
```

### Prove a release passed its gate (in-toto)

`renderTestResultAttestation(verdict, { subject, configuration, url })` writes an in-toto Statement (v1) with the test-result predicate (v0.1). It lists every check under `passedTests`, `warnedTests` or `failedTests`, and its `result` is `FAILED` when any check fails. `subject` names what was checked by digest, such as the commit, and `configuration` names the config the run used, each entry by `uri` or by a lowercase hex digest. An entry with neither throws a `TypeError`.

To sign it in GitHub Actions, give the predicate to `actions/attest`, which signs through Sigstore and builds the Statement around the artifact you name:

```yaml
permissions:
  contents: read
  id-token: write
  attestations: write
  artifact-metadata: write
steps:
  # ... build the tarball, run the contract, and write contract.intoto.json ...
  - run: jq .predicate contract.intoto.json > contract.predicate.json
  - uses: actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6 # v4.2.2
    with:
      subject-path: my-package-1.2.3.tgz
      predicate-type: https://in-toto.io/attestation/test-result/v0.1
      predicate-path: contract.predicate.json
```

A consumer verifies it with `gh attestation verify my-package-1.2.3.tgz --repo OWNER/REPO --predicate-type https://in-toto.io/attestation/test-result/v0.1`. Without `--predicate-type`, `gh` checks for SLSA provenance instead.

### Waived advisories as VEX (OpenVEX)

`renderOpenVex(records, { id, author, timestamp, product })` turns your `createSecurityDepsCheck()` exception records into an OpenVEX 0.2.0 document, so a scanner that reads VEX stops reporting an advisory you have assessed. A `dev-only-not-shipped` record becomes `not_affected` with `component_not_present`, a `validated-false-positive` becomes `not_affected` with its justification as the impact statement, and any other type becomes `affected` with its remediation as the action statement. A record with a blank justification is left out, because it waives nothing.

### Trace a run (OpenTelemetry)

`recordRunTrace(run, { tracer })` records a finished run as spans, following the OpenTelemetry
[semantic conventions for CI/CD spans](https://opentelemetry.io/docs/specs/semconv/cicd/cicd-spans/). Those
conventions are a release candidate. The run becomes one `SERVER` span named `RUN repo-contract`, and each check
becomes an `INTERNAL` span under it, at the start and end times its evidence recorded. Each carries
`cicd.pipeline.task.run.result`: `success` (a `warn` included), `failure`, `timeout`, `error`, `skip` for a fail-fast
skip, or `cancellation`. A failed span gets an `ERROR` status and an `error.type`. Spans hold check ids, results and
times only, never output, a rationale or a command line.

repo-contract does not depend on OpenTelemetry. You pass the tracer, and `getSpanContext` makes the check spans children
of the run span:

```ts
import { context, trace } from "@opentelemetry/api"
import { recordRunTrace } from "repo-contract"

recordRunTrace(run, {
  tracer: trace.getTracer("repo-contract"),
  getSpanContext: (span) => trace.setSpan(context.active(), span),
  runId: process.env.GITHUB_RUN_ID, // cicd.pipeline.run.id
  url: `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`,
})
```

The conventions require `cicd.pipeline.task.run.url.full` on each check span, and repo-contract has no URL of its own,
so pass `url` to meet them.

Next: [Defining checks](#defining-checks)

## Defining checks

Each check owns its identifier, command, output interpretation, and policy:

**Steps.**

1. Add an entry to `checks`. Its key is the check's id; give it a `run` command as an array of arguments.
2. Set `output: { format: "json" }` when the tool prints JSON you want parsed.
3. Write a `policy` that reads `result` and returns `{ outcome, rationale }`.
4. Add `dependsOn` when the policy reads another check's evidence, and `isolated` when the tool needs the machine to itself.

```ts
checks: {
  lint: {
    run: ["eslint", ".", "--format", "json"],
    output: { format: "json" },

    policy: ({ result }) => {
      if (!result.output?.success) {
        return { outcome: "fail", rationale: "ESLint output was not valid JSON." }
      }

      const files = result.output.value as { errorCount: number }[]
      const errors = files.reduce((sum, file) => sum + file.errorCount, 0)

      return errors === 0
        ? { outcome: "pass", rationale: "ESLint reported 0 errors." }
        : { outcome: "fail", rationale: `${errors} lint error(s).` }
    },
  },
}
```

### `run`

A `string` is tokenized into an executable and its arguments **without invoking a shell**.

Shell operators such as `;`, `&`, `|`, backticks, `$(...)`, `<`, `>`, and newlines are not interpreted. A string containing one is rejected with a configuration error because it indicates an assumption that shell interpretation is occurring.

Glob characters such as `*`, `?`, `~`, `[`, `]`, `{`, and `}` are not rejected. Many CLI tools expand their own arguments internally. Each argument is passed through as its own, separately-escaped element rather than concatenated into a command line. Those characters therefore do not create shell injection behavior. (On Windows, resolving a `.cmd`/`.bat` shim unavoidably routes through `cmd.exe`; see [SECURITY.md](SECURITY.md).)

A `readonly string[]` bypasses tokenization entirely and is used as argv verbatim. This is the recommended form for arguments containing characters that should never be interpreted.

```ts
run: "eslint . --max-warnings 0"
run: ["eslint", ".", "--max-warnings", "0"]
run: "npm run build && npm test" // throws: run string contains an unquoted "&". Use array form or "shell: true"
```

To opt into real shell execution, including pipes, redirects, and `&&`, set `shell: true`. In that mode `run` must be a string and is passed to the platform shell as-is. See [SECURITY.md](SECURITY.md) before enabling this.

### `output`

By default, check output is not parsed. `result.stdout` and `result.stderr` contain the captured raw text.

Request parsing explicitly:

```ts
output: {
  format: "json"
} // JSON.parse; malformed output produces { success: false, error } and never throws
output: {
  format: "text"
} // trimmed text passthrough; always succeeds
```

`result.output.value` is `unknown` for every format. Because repo-contract has no schema knowledge of what an external tool prints, your policy narrows or casts it according to the tool's actual output.

Format conversion beyond JSON/plain text is deliberately not a core concern of this package. It doesn't carry an optional peer dependency on everyone's behalf for a format most checks never need. A check whose tool emits, say, YAML should prefer one of these:

- Have the tool itself emit `--json` (most tools that support YAML output support a JSON flag too).
- Parse `result.stdout` directly inside its `policy` function, using whatever library it already depends on.

Piping through a separate converter in `run` (`tool | yaml-to-json`) also works, but only with `shell: true` set. See the `run` section above and [SECURITY.md](SECURITY.md) before enabling it.

`result.output` is `undefined` when a check does not request a format. Suppose a policy reads `result.output.value` (or `.success`/`.error`/`.format`) without narrowing first, on a check that never configured `output`. Then `runRepoContract()` rejects with [`PolicyReadUnrequestedOutputError`](docs/errors.md#repo_contract_policy_read_unrequested_output). That error names the check and tells you to add `output: { format: "json" }`. It replaces the generic `PolicyThrewError` you'd otherwise have to debug from a bare "Cannot read properties of undefined" stack trace.

The sibling mistake similarly rejects with [`PolicyReadFailedParseValueError`](docs/errors.md#repo_contract_policy_read_failed_parse_value). That mistake is reading `result.output.value` when the format _was_ requested but the parse failed (`result.output.success === false`). Check `result.output.success` before reading `.value`.

### Validating parsed output with a schema

`output.schema` accepts any object implementing [Standard Schema](https://standardschema.dev); Zod, Valibot, ArkType, and others already do. None of them is installed or depended on: repo-contract hand-vendors the (pure-type, zero-runtime-code) `StandardSchemaV1` interface itself (see [Output validation with Standard Schema](specs/execution.md#output-validation-with-standard-schema)). Bring whichever schema library your repo already uses. The smallest possible example, using a hand-written object satisfying the interface directly:

```ts
output: {
  format: "json",
  schema: {
    "~standard": {
      version: 1,
      vendor: "example",
      validate: (value) => {
        const errorCount =
          value !== null && typeof value === "object"
            ? (value as { errorCount?: unknown }).errorCount
            : undefined
        return typeof errorCount === "number"
          ? { value: { errorCount } }
          : { issues: [{ message: "errorCount must be a number", path: ["errorCount"] }] }
      },
    },
  },
}
```

A successful validation _replaces_ `result.output.value` with the schema's own (possibly transformed or coerced) output. A schema can normalize, default, or reshape its input, and the policy receives that result. A failing validation becomes a normal `ParsedOutputFailure`, indistinguishable in shape from a malformed-JSON parse failure. It joins every issue's path and message into `result.output.error`. `result.output.value`'s declared type stays `unknown` regardless.

If `schema["~standard"].validate()` itself throws or rejects (rather than returning a `Result`), the schema is broken, not the check's output. That rejects `runRepoContract()` with `StandardSchemaValidateThrewError` instead of becoming evidence.

### `policy`

```ts
interface PolicyResult {
  outcome: "pass" | "fail" | "warn"
  rationale: string
  fix?: { command?: string; docs?: string } // the next step, when one command or page helps
  skipped?: true // beside "pass": the check judged nothing, so reports show SKIP
}

policy: (ctx) => PolicyResult | Promise<PolicyResult>
```

`ctx.result` is the current check's evidence. `ctx.evidence` is the entire run's evidence, including every sibling check. Every configured check completes execution and has its evidence fully assembled before policies run, so policies can reason across checks:

```ts
policy: ({ result, evidence }) => {
  if (evidence.checks.tests?.exitCode !== 0) {
    return { outcome: "fail", rationale: "Mutation policy requires the test suite to pass." }
  }
  const score = Number(result.stdout)
  return score >= 90
    ? { outcome: "pass", rationale: `Mutation score was ${score}%.` }
    : { outcome: "fail", rationale: `Mutation score must be at least 90% (got ${score}%).` }
}
```

`ctx.dependencies` contains this check's declared `dependsOn` evidence, keyed by ID. It is `{}` for a check without dependencies and is never `undefined`. Dependency policy results are not included; they remain available at the top-level `Verdict`.

A policy is always invoked for every check, however its process ended: completed, timed out, killed by a signal, or failed to spawn. What those outcomes mean is for your policy to decide, not repo-contract.

#### Give the next step

A failing or warning result can carry `fix`: a `command` to run, a `docs` link, or both. The summary and the runner print it after the rationale, so it is the last line a reader sees and can copy:

```ts
return {
  outcome: "fail",
  rationale: "docs/api.md is out of date with src/index.ts.",
  fix: {
    command: "npm run docs",
    docs: "https://github.com/acme/app/blob/main/CONTRIBUTING.md#docs",
  },
}
```

Each field is one line; `runRepoContract()` refuses a blank one, a line break or any other shape with `PolicyThrewError`. The Markdown summary turns only an `https:` link into a link and shows anything else as written. Leave `fix` out when no single command helps: a wrong next step costs more than none. Every preset's failure carries a `fix`. Three give a command: `createLintCheck()` gives `npx eslint <path> --fix` when ESLint reports a problem it can fix, `createSbomCheck({ fix })` gives the command you configured, and `createSecurityDepsCheck()` gives `npx repo-contract except <id>` for the first record a person can fill in. Every other failure, and those three when no command helps, links the preset's section of this Guide. A command is written for a POSIX shell.

A result can also carry `counts`: named whole numbers behind the outcome, such as `{ verified: 40, rateLimited: 2 }`, which the JSON verdict carries verbatim so a tool reads them without parsing `rationale`. Each name is lowerCamelCase of at most 64 characters, each value a whole number from 0 to 2^53 - 1, and there are at most 32; `runRepoContract()` refuses any other shape with `PolicyThrewError`.

A check that judged nothing, because it is turned off or does not apply here, returns `skipped: true` beside `outcome: "pass"`, with the reason in `rationale`. The run passes, and every report shows the check as skipped: `[SKIP]` in the console, `skipped` in JUnit and CTRF, `notApplicable` in SARIF. `runRepoContract()` refuses `skipped` beside `"warn"` or `"fail"` with `PolicyThrewError`, so a skip cannot hide a problem. A tier check set to `false` does this for you.

A policy that _throws_ is different: a thrown or rejected policy represents a bug in policy code, not a failed engineering check. `runRepoContract()` rejects with `PolicyThrewError`, or an `AggregateError` when multiple policies throw.

Other execution options: `cwd`, `env`, `inheritEnv` (defaults to `true`; set `false` for a minimal environment), `timeoutMs`. A preset that reads a file its tool wrote, such as a report or a registry, finds it under the check's `cwd`, so a check can run in a package folder of a monorepo. The evidence records that `cwd`.

`prepare` runs right before the command starts. A tool that writes its report into a folder it does not create fails on a fresh clone, where an ignored `reports/` does not exist yet. `prepare: createReportFolderStep("reports/my-tool.json")`, from `repo-contract/helpers`, creates that folder first. When `prepare` throws, the command does not start and the evidence is a `"spawn_error"` with the message.

### `dependsOn` and `isolated`

By default, every check runs independently and in parallel. Name other check IDs in `dependsOn` to establish explicit execution ordering:

```ts
checks: {
  build: {
    run: "npm run build",
    policy: ({ result }) =>
      result.exitCode === 0
        ? { outcome: "pass", rationale: "Build succeeded." }
        : { outcome: "fail", rationale: "Build failed." },
  },

  integration: {
    run: "npm run test:integration",
    dependsOn: ["build"],
    policy: ({ result }) =>
      result.exitCode === 0
        ? { outcome: "pass", rationale: "Integration tests passed." }
        : { outcome: "fail", rationale: "Integration tests failed." },
  },
}
```

A dependency must be declared before the check that names it. Naming a check declared later in the same `checks` record is a configuration error, not a forward reference.

`dependsOn` orders execution and hands the dependent check's policy each dependency's evidence (`ctx.dependencies`). It does not feed one command's output to another; flow artifacts through the filesystem. It also does not decide whether the dependent check runs based on the dependency's policy result. That decision belongs to the dependent check's command or policy.

Every named dependency must exist, a check cannot depend on itself, and the entire dependency graph must be acyclic. These conditions are validated synchronously before anything is spawned. Checks whose tooling needs exclusive access can declare `isolated`.

Next: [A fuller example: cross-check policy](#a-fuller-example-cross-check-policy)

## A fuller example: cross-check policy

Once a contract grows past "run tests, run mutation," it typically starts reasoning across checks. This example:

**Steps.**

1. Spread a preset into `checks` and override its `policy`.
2. Order the checks with `dependsOn`.
3. In the policy, read the sibling check's evidence from `dependencies` and fail with a rationale that names both checks.

- uses one preset as-is and another spread and overridden;
- orders execution with `dependsOn`;
- reads a sibling check's evidence;
- produces a specific, actionable `"warn"` instead of a vague one.

```ts
// repo-contract.config.mts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createTestCheck, createTypecheckCheck } from "repo-contract/presets"
import {
  readCoverageSummary,
  weakestFile,
  readSurvivingMutants,
  describeMutant,
} from "./contract/reports.js"

const COVERAGE_FLOOR = 85
const MUTATION_FLOOR = 90

export default defineRepoContract({
  spawn,
  env: process.env,
  checks: {
    // A preset used exactly as published.
    typecheck: createTypecheckCheck(),

    // The same preset, spread and overridden: published command and output
    // parsing, your timeout.
    tests: { ...createTestCheck(), timeoutMs: 300_000 },

    // Your own check. `output: { format: "json" }` is what makes
    // `result.output.value` available to the policy at all.
    coverage: {
      run: ["npm", "run", "coverage", "--", "--reporter=json-summary"],
      output: { format: "json" },
      policy: ({ result }) => {
        const summary = readCoverageSummary(result.output)
        if (!summary.ok) return summary.failure

        const total = summary.value.total.lines.pct
        const weakest = weakestFile(summary.value)

        if (total < COVERAGE_FLOOR) {
          return {
            outcome: "fail",
            rationale:
              `Line coverage is ${total}%, ${(COVERAGE_FLOOR - total).toFixed(1)} points below the ` +
              `${COVERAGE_FLOOR}% floor. Start with ${weakest.path} (${weakest.pct}%, ` +
              `${weakest.uncoveredLines} uncovered lines): it is the single largest gap.`,
          }
        }

        // Clearing the floor is not the same as being finished.
        return weakest.pct < COVERAGE_FLOOR
          ? {
              outcome: "warn",
              rationale:
                `Line coverage is ${total}%, above the ${COVERAGE_FLOOR}% floor. ` +
                `${weakest.path} is at ${weakest.pct}% and is being carried by the rest of the ` +
                `repository; its ${weakest.uncoveredLines} uncovered lines are the highest-value ` +
                `tests left to write.`,
            }
          : {
              outcome: "pass",
              rationale:
                `Line coverage is ${total}% and every file is at or above the ${COVERAGE_FLOOR}% ` +
                `floor. Closest to it: ${weakest.path} at ${weakest.pct}%.`,
            }
      },
    },

    // `dependsOn` orders execution and hands this policy that check's
    // evidence in `ctx.dependencies`.
    mutation: {
      run: ["npm", "run", "mutation"],
      dependsOn: ["tests"],
      policy: async ({ dependencies }) => {
        if (dependencies.tests?.exitCode !== 0) {
          return {
            outcome: "fail",
            rationale:
              "Mutation score is not meaningful while the suite is red. Fix the failures named " +
              "by the `tests` check, then rerun. No mutation threshold was evaluated.",
          }
        }

        const { score, survivors } = await readSurvivingMutants()

        return survivors.length === 0
          ? {
              outcome: "pass",
              rationale: `Mutation score is ${score}% (floor ${MUTATION_FLOOR}%). 0 mutants survived.`,
            }
          : {
              outcome: "fail",
              rationale: [
                `Mutation score is ${score}% (floor ${MUTATION_FLOOR}%). ${survivors.length} mutants ` +
                  `survived: lines your tests execute but never assert on:`,
                ...survivors.map((mutant) => `- ${describeMutant(mutant)}`),
                "Add an assertion that fails when each replacement is applied, or delete the branch if it is unreachable.",
              ].join("\n"),
            }
      },
    },
  },
})
```

`./contract/reports.js` is your own code, not something repo-contract ships. `readSurvivingMutants()` reads a report file from disk, exactly as `checks/mutation.ts` does in this repository's own contract. The resulting verdict:

```ts
verdict.checks
// {
//   typecheck: { outcome: "pass", rationale: "tsc reported no type errors." },
//   tests:     { outcome: "pass", rationale: "Vitest completed 412 test(s) with 0 failures across 38 suite(s)." },
//   coverage:  { outcome: "warn", rationale:
//     "Line coverage is 91.4%, above the 85% floor. src/http/retry.ts is at 78.2% and is being
//      carried by the rest of the repository; its 12 uncovered lines are the highest-value tests
//      left to write." },
//   mutation:  { outcome: "fail", rationale:
//     "Mutation score is 82% (floor 90%). 3 mutants survived: lines your tests execute but never
//      assert on:
//      - src/auth/session.ts:42:11 - ConditionalExpression: replaced `expiresAt > now` with `true`
//      - src/auth/session.ts:57:3 - BooleanLiteral: replaced `false` with `true`
//      - src/http/retry.ts:19:22 - ArithmeticOperator: replaced `attempt * 2` with `attempt / 2`
//      Add an assertion that fails when each replacement is applied, or delete the branch if it is
//      unreachable." },
// }
```

Two passes, one warning and one failure, and every one names something specific: a metric, a file, a line, a fix.

Next: [AI review checks](#ai-review-checks)

## AI review checks

An AI check runs a model reviewer as an ordinary check. A model can answer differently on every run, so its policy reads one fixed JSON shape with a confidence score on every finding, never prose. The `createAiReviewCheck()` preset from `repo-contract/presets` builds that check around the agent you name:

```ts
import { createAiReviewCheck } from "repo-contract/presets"

checks: {
  aiReview: createAiReviewCheck({
    agent: ["claude", "-p", "{prompt}"],
    credentials: { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY },
    errorThreshold: 0.8,
  }),
}
```

1. **Ask for structured output.** The preset hands `agent` a prompt, at `{prompt}` or as the last argument. The default prompt asks for JSON only, in this shape, with this example:

   ```json
   {
     "findings": [
       {
         "rule": "no-logging-in-library",
         "file": "src/greet.ts",
         "line": 15,
         "severity": "warn",
         "score": 0.7,
         "reason": "greet() logs every name; leave logging to the caller."
       }
     ],
     "summary": { "score": 0.9 }
   }
   ```

   `severity` is `info`, `warn` or `error`. `score` is the model's confidence from 0 to 1. `line` is 0 when a finding has no single line. A `prompt` of your own must ask for the same shape.

2. **Read the reply in three steps.** The preset parses the whole output as JSON. If that fails, it parses the text from the first `{` to the last `}`, which recovers JSON wrapped in prose or a code fence. If that fails too, or the JSON has another shape, the `fallback` review is judged instead and the reason lists every problem.

3. **Gate on the scores.**

   | Reply                                             | Outcome | Reason lists                                                    |
   | ------------------------------------------------- | ------- | --------------------------------------------------------------- |
   | An `error` finding with `score >= errorThreshold` | `fail`  | each blocking finding, then the advisory ones                   |
   | Other `warn` or `error` findings                  | `warn`  | each finding with its confidence                                |
   | Unreadable, judged by the default `fallback`      | `warn`  | the parse or shape problems, then its `unparsed-output` finding |
   | Only `info` findings, or none                     | `pass`  | the number of `info` findings                                   |

Every option except `agent` has a default:

| Option           | Default                                    | What it changes                                                   |
| ---------------- | ------------------------------------------ | ----------------------------------------------------------------- |
| `agent`          | required                                   | The command line: the executable, then its arguments              |
| `prompt`         | one that asks for the shape above          | The text sent, or `{ file }` to send a prompt file's path instead |
| `files`          | none                                       | Files listed at the end of a string prompt                        |
| `credentials`    | none                                       | Variables the agent authenticates with, by name and value         |
| `errorThreshold` | `0.8`                                      | The confidence at which an `error` finding fails the check        |
| `fallback`       | one `warn` finding, rule `unparsed-output` | The review judged when the reply cannot be read                   |
| `label`          | `"The AI reviewer"`                        | How each reason names the reviewer                                |
| `timeoutMs`      | `600_000` (10 minutes)                     | When the agent is stopped; the check then fails                   |
| `cwd`            | the runner's                               | The agent's working directory                                     |

Credentials stay out of the record. You pass each value yourself, because the library never reads `process.env`. It reaches the agent through the check's `env`, so it works under a runner that sets `inheritEnv: false`, as this repository's does. A value never enters the command line, and the policy replaces it with `[redacted]` in every reason. The evidence keeps the agent's own stdout and stderr, so an agent that prints its key leaks it there. A credential with no value turns a `pass` into a `warn`.

Pass a `fallback` with an `error` finding at score 1 when an unusable reply must block a merge. repo-contract runs each check once, so a retry belongs in `agent`, for example a script that asks again when a reply fails to parse.

The demo's [AI review check](examples/demo/README.md#the-ai-review-check), `examples/demo/ai-review.config.ts`, adds `createAiReviewCheck()` on top of a baseline contract. Its `fake-reviewer.mjs` replays recorded replies so CI is repeatable. CI's `examples` job (`scripts/run-examples.mjs`) runs `npm run ai-review` in `examples/demo` with each one and checks its outcome:

| `AI_REVIEW_RESPONSE`                             | Outcome |
| ------------------------------------------------ | ------- |
| `confident` (default): an `error` at 0.92        | `fail`  |
| `unsure`: an `error` at 0.55                     | `warn`  |
| `clean`: one `info`                              | `pass`  |
| `wrapped`: one `warn`, in a code fence and prose | `warn`  |
| `off-shape`: wrong field types                   | `warn`  |
| `prose`: not JSON                                | `warn`  |

The tests check the parsing and the policy. They do not check a model's judgement: a confident finding can be wrong. Keep the deterministic checks as the gates that must hold, and pick the threshold from how often your reviewer's confident `error` findings turn out real. This repository's own contract runs CodeRabbit the same way, as a check whose policy reads the reviewer's structured output (`checks/coderabbitai.ts`).

Next: [Presets](#presets)

## Presets

You do not have to hand-write every common check. `repo-contract/presets` ships a curated, growing catalog of ready-made `CheckDefinitionConfig`s. A preset encodes how to execute and interpret a common tool; it does **not** encode your repository's definition of quality.

**Steps.**

1. Import the presets you need from `repo-contract/presets`.
2. Spread each into `checks` under the id you want.
3. Pass the preset's options, or override its `policy`, to set your own bar.
4. Install the tool each preset runs as a development dependency, then run the contract.

Import a preset, spread it into your `checks` record, and override whatever you need (most often `policy`):

```ts
import { createFormatCheck, createTypecheckCheck, createLicenseCheck } from "repo-contract/presets"

checks: {
  format: createFormatCheck(),
  typecheck: { ...createTypecheckCheck(), timeoutMs: 60_000 },
  license: { ...createLicenseCheck(), policy: myStricterLicensePolicy },
}
```

Some presets are factories because they expose options that change what gets executed:

```ts
import { createLintCheck, createDeadCodeCheck } from "repo-contract/presets"

checks: {
  lint: createLintCheck({ path: "src" }),
  deadCode: createDeadCodeCheck({ exemptUnusedDevDependencies: ["some-cli-only-tool"] }),
}
```

**Preset options are the preferred way to change what a preset executes.** A direct `run` override is an escape hatch. Every execution-affecting option is threaded through the actual command line, so evidence records the exact options used in `evidence.checks.<id>.args`. The one exception is `createAiReviewCheck()`'s `credentials`, which reach the agent through `env` and are never recorded.

Every preset's policy fails with an actionable message if its underlying tool is not installed. The one exception is `createSecurityDepsCheck()`, which shells out to `npm` itself. Each preset assumes its CLI is already a devDependency of your repository; repo-contract bundles none of these tools and does not depend on them. `repo-contract init --install` installs the ones a tier needs, once, when you ask. `repo-contract init` adds a preset to the config it writes when the package in the last column is a devDependency. It always adds `createSecurityDepsCheck()`, adds `createDistNoUrlsCheck()` when package.json publishes a built `dist/`, and adds `createBundledDependenciesCheck()` unless package.json is `private`. It never adds `createAiReviewCheck()`, `createQuickStartCheck()`, `createSbomCheck()` or `createNpmScriptCheck()`. They need your agent's command, a marked README block, committed documents and a script only you can name.

`init` without `--preset` never adds `createCoverageCheck()`, `createCrapCheck()` or `createMutationCheck()`, even when their packages are installed. Coverage reads reports only when Tests runs with coverage flags, and Crap reads Coverage's, so the tiers wire all three: `repo-contract init --preset app` adds Coverage, and `repo-contract init --preset strict` adds all three.

Every preset is a factory: call it, even with no options, as in `createFormatCheck()`. A config that spreads the bare function does not type-check.

| Category            | Preset                                       | Wraps                                                                                                                                                                                                                | Package `init` detects                                    |
| ------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Testing             | `createTestCheck()`                          | `vitest run --reporter=json --outputFile=reports/vitest/vitest-report.json`                                                                                                                                          | `vitest`                                                  |
| Testing             | `createE2eCheck()`                           | `playwright test --reporter=json`                                                                                                                                                                                    | `@playwright/test`                                        |
| Code quality        | `createLintCheck(options?)`                  | `eslint <path> --format json`                                                                                                                                                                                        | `eslint`                                                  |
| Code quality        | `createFormatCheck()`                        | `prettier --write .`                                                                                                                                                                                                 | `prettier`                                                |
| Code quality        | `createTypecheckCheck()`                     | `tsc --noEmit -p tsconfig.json`                                                                                                                                                                                      | `typescript`                                              |
| Code quality        | `createDeadCodeCheck(options?)`              | `knip --reporter json --reporter-options <options>`                                                                                                                                                                  | `knip`                                                    |
| Code quality        | `createDuplicationCheck(options?)`           | `jscpd <path> --reporters json --output reports/jscpd --silent`                                                                                                                                                      | `jscpd`                                                   |
| Code quality        | `createStylelintCheck(options?)`             | `stylelint <glob> --formatter json`                                                                                                                                                                                  | `stylelint`                                               |
| Docs                | `createMarkdownlintCheck(options?)`          | `markdownlint-cli2 <glob>`: the default `json` verdict requires repository configuration for JSON output                                                                                                             | `markdownlint-cli2`                                       |
| Docs                | `createCspellCheck(options?)`                | `cspell lint --no-progress --no-color <globs>`: opt-in spelling; a glob that finds no file fails                                                                                                                     | `cspell`                                                  |
| Docs                | `createBrokenLinksCheck(options?)`           | `linkinator <start> --recurse --format json --skip node_modules`                                                                                                                                                     | `linkinator`                                              |
| Security/governance | `createSecurityDepsCheck(options?)`          | `npm audit --omit=dev --offline=false --json`                                                                                                                                                                        | none (`npm`)                                              |
| Security/governance | `createSecuritySecretsCheck()`               | `secretlint --format json --output reports/secretlint.json **/*`                                                                                                                                                     | `secretlint`                                              |
| Publishing          | `createDistNoUrlsCheck(options?)`            | `node -e <scanner> <dir>`: fails on any URL in the build output; no external tool                                                                                                                                    | none (a built `dist/`)                                    |
| Publishing          | `createBundledDependenciesCheck()`           | `node -e <reader>`: fails on a bundled package missing from `dependencies`; no external tool                                                                                                                         | none (a package that is not `private`)                    |
| Publishing          | `createQuickStartCheck(options?)`            | `repo-contract quick-start --json --readme README.md --timeout 300000`: runs the README's marked quick start against the packed tarball                                                                              | none (a marked README block)                              |
| Security/governance | `createLicenseCheck()`                       | `licensee --production --errors-only --ndjson`, plus `--osi` without `.licensee.json`                                                                                                                                | `licensee`                                                |
| Security/governance | `createSbomCheck(options?)`                  | `node -e <generator> <lockfile> <output> <production> check`: CycloneDX 1.6 SBOMs from the lockfile; no external tool                                                                                                | none (`package-lock.json`)                                |
| Security/governance | `createCommitlintCheck(options?)`            | `commitlint --from <from> --to <to>`                                                                                                                                                                                 | `@commitlint/cli`                                         |
| Publishing          | `createPublintCheck()`                       | `publint run`                                                                                                                                                                                                        | `publint`                                                 |
| Publishing          | `createArethetypeswrongCheck(options?)`      | `attw --pack . --format json`                                                                                                                                                                                        | `@arethetypeswrong/cli`                                   |
| Code review         | `createAiReviewCheck(options)`               | `<agent> <prompt>`: the agent you name; the prompt goes at `{prompt}` or last                                                                                                                                        | none (the agent you name)                                 |
| Testing             | `createCoverageCheck(options?)`              | `node -e <reader> <summary>`: judges the coverage summary a test run wrote; runs no tests                                                                                                                            | `@vitest/coverage-v8`                                     |
| Code quality        | `createCrapCheck(options?)`                  | `crap4ts src --coverage coverage/coverage-final.json --threshold 30 --reporter json --output reports/crap.json`                                                                                                      | `@danibram/crap4ts`                                       |
| Testing             | `createMutationCheck(options?)`              | `repo-contract mutation run --json --cache off --confirm-timeouts 5`: runs Stryker cold, then fails below a score of 80                                                                                              | `@stryker-mutator/core`, `@stryker-mutator/vitest-runner` |
| Build               | `createNpmScriptCheck(options)`              | `repo-contract npm-script <script> --json`: runs `npm run <script>`; fails when it changes a `mustNotChange` path                                                                                                    | none (the npm script you name)                            |
| Security/governance | `createLockfileCheck(options?)`              | `node -e <reader> <options>`: `package-lock.json` resolves only from https hosts you allow and covers every root dependency; a package with no `resolved` URL fails unless `allowUnresolved`                         | none (opt-in)                                             |
| Security/governance | `createEnginesCheck(options?)`               | `node -e <reader> <options>`: `engines.node` admits `.nvmrc` or `.node-version` and each Node major in `matrix`                                                                                                      | none (opt-in)                                             |
| Security/governance | `createCodeownersCheck(options?)`            | `repo-contract codeowners <options>`: CODEOWNERS follows GitHub's syntax and names `@user`, `@org/team` or an email; with `requireCoverage`, every tracked file has an owner                                         | none (opt-in)                                             |
| Security/governance | `createChangesetCheck(options?)`             | `repo-contract changeset <options>`: a branch that changes a governed path adds a `.changeset/*.md`; needs the base ref fetched                                                                                      | none (opt-in)                                             |
| Security/governance | `createGithubActionsCheck(options?)`         | `repo-contract github-actions <options>`: actions pinned to a commit, least-privilege `permissions`, no head checkout under `pull_request_target`; plus `actionlint` and `zizmor` when installed                     | none (opt-in)                                             |
| Security/governance | `createAdrGovernanceCheck(options?)`         | `repo-contract adr-governance <base> <paths> <folder>`: a branch that changes a governed path touches the ADR folder or cites an existing ADR in a commit                                                            | none (opt-in)                                             |
| Security/governance | `createSecurityNetworkCheck(options?)`       | `repo-contract security-network --source src --registry .repo-contract/exceptions/security-network.json`: network modules, `fetch` and `createRequire` in shipped source need a complete exception record            | none (opt-in)                                             |
| Security/governance | `createSuppressionGovernanceCheck(options?)` | `repo-contract suppression-governance --source . --registry .repo-contract/exceptions/disable-comments.json`: every `eslint-disable`, `@ts-expect-error`, `v8 ignore` and Stryker `disable` needs a justified record | none (opt-in)                                             |
| Security/governance | `createOpenssfScorecardCheck(options?)`      | `node -e <reader> <report>`: reads a `scorecard --format json` result and fails under `minScore` or a per-check floor; no network                                                                                    | none (opt-in)                                             |
| Security/governance | `createSocketCheck()`                        | `socket ci --json`: uploads the manifests to Socket and fails on an alert your organization's Socket policy blocks; warns without `SOCKET_CLI_API_TOKEN` or network                                                  | none (opt-in)                                             |
| Code quality        | `createEditorconfigCheck(options?)`          | `repo-contract editorconfig <options>`: files follow `.editorconfig`, read by the EditorConfig core library                                                                                                          | `editorconfig`                                            |
| Build               | `createSizeCheck(options?)`                  | `node -e <measure> <budgets> <chunk-pattern>`: gzip size of each budgeted built file with the chunks it imports; build first                                                                                         | none (opt-in)                                             |
| Any                 | `createCommandCheck(options)`                | `<run>`: passes on an accepted exit code and, when set, a stdout pattern                                                                                                                                             | none (opt-in)                                             |

`init` never adds an opt-in preset: each needs a file or a decision only you have, such as CODEOWNERS, a size budget or the command to judge. `createCommandCheck({ id, run, pass })` adopts any tool in one line. It passes on an accepted exit code (default 0) and, when set, a `stdoutMatches` regular expression such as `/no leaks found/`, which is refused at load time if it nests unbounded quantifiers or uses the `g` or `y` flag.

`editorconfig` checks each file git tracks or would track against the properties editorconfig-checker checks, the way its v4.1.0 source does: `end_of_line`, `insert_final_newline`, `trim_trailing_whitespace`, `indent_style`, `indent_size`, `max_line_length` (characters under a `utf-8` charset, otherwise UTF-8 bytes) and `charset` (`utf-8`, `utf-8-bom`, `latin1`, `utf-16be`, `utf-16le`, judged from the bytes). Like editorconfig-checker, it does not check `tab_width`, `spelling_language`, or `indent_size` with tabs. It skips editorconfig-checker's default excludes (lock files, version-control folders, logs, minified files; `ignoreDefaults: true` checks them), your `exclude` globs (such as `"vendor/**"`; `*` and `?` stay inside one directory, `**` crosses them), links, binary files, and the lines its `editorconfig-checker-disable-line`, `-disable-next-line`, `-disable`/`-enable` and `-disable-file` comments mark. It loads your project's `editorconfig` package, the EditorConfig core library, and downloads nothing when it runs; without that package it fails with "The editorconfig package is not installed. Run: npm install --save-dev editorconfig". It does not use the `editorconfig-checker` npm package, a launcher that fetches its binary from GitHub on first run without checking a hash.

For the [OpenSSF OSPS Baseline](https://baseline.openssf.org/), [specs/osps.md](specs/osps.md) maps each Level 1 requirement to the preset that checks it, or marks it as your repository's own duty. Most Level 1 requirements are forge settings or documents only you can provide; the map's counts say how many. It is not a certification.

Not every test runner has a preset. Jest, Cypress, and Mocha have different reporter formats and may need bespoke presets. The pattern is the same: execute the tool, capture evidence, interpret its output, apply your policy.

Unlike its neighbors, `createFormatCheck()` auto-fixes (`--write`) and therefore cannot itself fail on unformatted input. For a hard gate on formatting, run `prettier --check .` directly instead of this preset. That is exactly the substitution the [demo](README.md#see-it-run) makes.

### Keep an SBOM current

`sbom` keeps two CycloneDX 1.6 documents in step with `package-lock.json`. `docs/sbom.cdx.json` lists every locked package, dev dependencies included with `scope: "excluded"`. `docs/sbom.production.cdx.json` lists what installing the package brings in: every locked package not marked `dev`. Each component carries its purl, the hashes from the lockfile's `integrity`, its declared license and where it was resolved from, and each document holds the full dependency graph.

The documents come from the lockfile alone. The preset never runs `npm ls` and needs no SBOM tool. The same lockfile always gives the same bytes: no timestamp, sorted components and edges, and a serial number derived from the content.

By default the check writes nothing. It fails when a document is missing, is not a JSON object, or differs from what the lockfile gives. The comparison ignores `serialNumber`, `metadata.timestamp`, key order and formatting, so a formatter or another tool's equivalent output counts as current.

To regenerate, run the preset's own command with `write: true`. Write mode stays inside the project and away from the lockfile. It refuses an output that is a symbolic link, is not a regular file or resolves outside the working directory. It refuses the lockfile itself: its path, a hard link to it, or a case-variant name on a case-insensitive file system. It then writes nothing and exits 1. It writes each document to a temporary file and renames it into place. A short script does it:

```js
// scripts/sbom.mjs, run as "sbom": "node scripts/sbom.mjs" in package.json
import { spawnSync } from "node:child_process"
import { createSbomCheck } from "repo-contract/presets"

const [command, ...args] = createSbomCheck({ write: true }).run
process.exitCode = spawnSync(command, args, { stdio: "inherit" }).status ?? 1
```

Then point the check's failure message at it:

```ts
checks: {
  sbom: createSbomCheck({ fix: "npm run sbom" }),
}
```

| Option             | Default                           | What it does                                             |
| ------------------ | --------------------------------- | -------------------------------------------------------- |
| `lockfile`         | `"package-lock.json"`             | The lockfile to read; lockfileVersion 2 or 3.            |
| `output`           | `"docs/sbom.cdx.json"`            | The full document.                                       |
| `productionOutput` | `"docs/sbom.production.cdx.json"` | The production document; `null` skips it.                |
| `write`            | `false`                           | Write the documents instead of checking them.            |
| `fix`              | none                              | The command the failure message tells the reader to run. |

The documents describe what the lockfile pins, not what is installed in `node_modules`. A `git+` resolved URL becomes a `vcs` reference without the `git+` prefix; a resolved value that is not a URL, or whose scheme contains `+`, gets no reference.

### Run the README's quick start

`createQuickStartCheck()` checks that the first commands a new user copies from the README work. It packs the package, installs the tarball into an empty project, and runs each command of a marked block in a shell. The empty project is a directory holding only a `package.json`. A command that installs the package with npm, pnpm or yarn installs the tarball instead. The check fails when a command exits non-zero, when the time budget runs out, or when the README has no marked block.

Mark the block with one HTML comment on each side:

````markdown
<!-- quick-start:begin -->

```sh
npm install --save-dev your-package
npx your-package --help
```

<!-- quick-start:end -->
````

Each line is one command; comment lines and blank lines are skipped, and a line ending in `\` continues on the next. The commands inherit the environment, so an install reaches the registry the way it does for a user. The check packs what is on disk with install scripts off, so build the package before it runs.

`repo-contract quick-start` runs the same thing from a terminal. `--readme <file>` reads another Markdown file. `--timeout <ms>` sets the budget for all the commands together, five minutes by default. `--json` prints the report the check reads, and `-C <dir>` runs as if started in `<dir>`. The exit status is `0` when every command passed, `1` when one failed or the run could not start, and `2` for a usage error.

### Options that change a verdict

Every preset the table above writes with `(options?)` or `(options)` takes options. This table covers six of them. `createSbomCheck()`, `createCoverageCheck()`, `createCrapCheck()`, `createMutationCheck()`, `createNpmScriptCheck()` and `createAiReviewCheck()` describe theirs in their own sections. Every preset that takes options throws `TypeError` when the config loads if its options are not an object, such as `createLintCheck(null)`. These presets also throw `RangeError` when the config loads, naming the bad option; a preset with its own section names its checks there. `createMutationCheck()` throws only for `null` and other non-objects. Its bad option values fail the check instead, by design.

- `duplication`: a `maxPercentage` that is not a number from 0 to 100.
- `markdownlint`: an empty `globs` list.
- `cspell`: an empty `globs` list.
- `createBrokenLinksCheck()`: an empty `start` list, or a `maxRateLimited` that is not a whole number from 0.
- `arethetypeswrong`: an `ignoreResolutions` entry attw does not use.
- `coverage`: `thresholds` that is not an object, names an unknown metric, or sets a metric outside 0 to 100.
- `crap`: a `threshold` or `maxComplexity` that is not a finite number above 0.
- `createNpmScriptCheck()`: a blank `script`, or one that starts with `-`. A `mustNotChange` that is not a list of non-empty paths, or holds one that starts with `-`. A `timeoutMs` that is not a whole number above 0.
- `sbom`: a `lockfile`, `output` or `productionOutput` that is not a non-empty string. An `output` or `productionOutput` spelled as the lockfile's path, after normalizing; write mode refuses the other ways of reaching the lockfile when it runs. A `write` that is not `true` or `false`. `productionOutput: null` is allowed and skips that document.

| Preset                      | Option              | Default       | What it does                                                                                                                                                                              |
| --------------------------- | ------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `duplication`               | `maxPercentage`     | `0`           | The largest share of scanned lines that may be duplicated, in percent. At `0` any block fails. A pass within budget lists every block.                                                    |
| `markdownlint`              | `globs`             | none          | Globs in place of `glob`, such as `["*.md", "docs/**/*.md"]`. Explicit globs keep markdownlint out of `node_modules`.                                                                     |
| `markdownlint`              | `config`            | none          | A markdownlint config file, passed as `--config`.                                                                                                                                         |
| `markdownlint`              | `verdict`           | `"json"`      | `"json"` reads the JSON formatter's report file. `"exit-code"` reads the exit code and the printed findings, so it needs no formatter.                                                    |
| `cspell`                    | `globs`             | `["**/*.md"]` | The files to spell-check. Files a `.gitignore` excludes are skipped. Words the project uses go in your cspell config's `words`.                                                           |
| `cspell`                    | `config`            | none          | A cspell config file, passed as `--config`.                                                                                                                                               |
| `createBrokenLinksCheck()`  | `start`             | `"."`         | A string is one HTML start point. A list of `{ path, mode }` runs one crawl over every start point.                                                                                       |
| `createBrokenLinksCheck()`  | `maxRateLimited`    | none          | The most links that may stay unverified for answering HTTP 429 before the check fails. Setting it also turns on linkinator's retries. Unset, such links warn. The `strict` tier sets `0`. |
| `arethetypeswrong`          | `ignoreResolutions` | none          | Resolutions whose problems are dropped before judging, such as `["node10"]` for a package that supports only `exports`.                                                                   |
| `createSecurityDepsCheck()` | `registry`          | `false`       | An exception registry for advisories. See below.                                                                                                                                          |
| `createSecurityDepsCheck()` | `remediationDays`   | see below     | Days a record may accept an advisory after its publication, by severity. Needs `registry`.                                                                                                |

A `createBrokenLinksCheck()` start list is crawled in one linkinator run, served from the check's directory (its `cwd` when set). A root-relative `/x` link in `docs/` therefore resolves from the repository root. linkinator's Markdown mode is all or nothing, so one `"markdown"` start turns it on for the whole crawl. A local link linkinator reports broken passes when it exists on disk inside the check's directory, such as a bare directory link every git host renders, and the rationale lists it.

A link that answered HTTP 429 is not verified, since a rate limit says nothing about whether the page exists. It never counts as a pass:

- With `maxRateLimited` unset, the check warns. The run stays green, and the rationale lists each such link under "not verified (rate-limited)".
- With `maxRateLimited` set, the check fails once more links answered 429 than it allows, and the `strict` tier sets `0`. Setting it also adds linkinator's `--retry-errors --retry-errors-count 3`, which retries a 429 or a 5xx answer up to three times with a backoff of 2, 4 and 8 seconds plus jitter. So a rate limit or a server error that clears within the retries does not fail the check. `--retry` is not used, because it waits as long as the host's `retry-after` header asks, with no cap.

The result's `counts` holds `checked`, `verified`, `rateLimited`, `broken`, `onDisk` and `skipped`, so a tool reads them from the JSON verdict without parsing the rationale.

**SecurityDeps with a registry.** `createSecurityDepsCheck({ registry: ".repo-contract/exceptions/security-deps.json" })` lets a complete record accept an advisory:

- A `critical` advisory fails whatever its record says. Upgrade or remove the package.
- A `low`, `moderate` or `high` advisory passes only while a complete record accepts it. Complete means `justification`, `published`, the four security fields and the six v2 fields are filled in (see [governed exceptions](#advanced-governed-exceptions)). `published` is the day the advisory was published, `YYYY-MM-DD`.
- A record accepts its advisory until `published` plus its severity's remediation frame: `high` 14 days, `moderate` 30, `low` 90, and an `unknown` severity 14. From the next day, counted in UTC, the check fails until the package is upgraded, replaced or removed. `remediationDays: { high: 7 }` sets a frame, a whole number of days from 0 to 365.
- The check writes a blank record for each new advisory, with the id `security-deps:<package>@<range>#<advisory>`, so a new advisory needs its own record. The run fails until a person fills it in. A record past `expires` accepts nothing.
- A record whose advisory is gone is stale and fails. Delete it.
- An `info` advisory warns and gets no record.

Without a registry, any `low`, `moderate`, `high` or `critical` advisory fails and the check writes nothing. Every tier turns the registry on.

### Coverage and CRAP

`coverage` judges the `json-summary` report a test run already wrote; it runs no tests. Its `run` reads the summary through `node -e`, so the numbers land in the evidence. It fails on a judged metric below its threshold, and on a summary that is missing or not JSON. The default is 80 on lines and statements. A `thresholds` option replaces that default whole. `summary` names another file than `coverage/coverage-summary.json`.

`crap` scores every function with `@danibram/crap4ts`, from the `coverage-final.json` the same test run wrote. It fails on a function above the CRAP `threshold` (default 30), or above `maxComplexity` (default 20) however well it is covered. `src` (default `"src"`), `coverage`, `ignore` and `report` (default `"reports/crap.json"`) change what it reads and writes. crap4ts writes its report to a file, because it exits before a large report drains through a pipe.

Neither preset runs the tests, so each depends on the check that does:

```ts
checks: {
  tests: createTestCheck(),
  coverage: { ...createCoverageCheck(), dependsOn: ["tests"] },
  crap: { ...createCrapCheck(), dependsOn: ["coverage"] },
}
```

The test run must write both reports into `coverage/`: run Vitest with `--coverage.enabled` and the `json-summary` and `json` coverage reporters. The tiers append exactly those flags to their Tests check. When a check they depend on failed, both presets warn instead of judging numbers that may be stale.

### Mutation testing

`createMutationCheck(options?)` runs Stryker through `repo-contract mutation run --json` and judges the report. It is `isolated`, because Stryker's workers would contend with any check beside it. It fails:

- below `minScore` (default 80). The score is detected mutants over detected plus Survived, NoCoverage and Timeout. Killed, RuntimeError and CompileError count as detected. Ignored mutants and mutants a record covers are left out, and the rationale counts them.
- on any Timeout left after re-runs. Up to `confirmTimeouts` (default 5) timed-out mutants are re-run alone at concurrency 1 first. No record covers a Timeout.
- when a Survived mutant ran 0 tests. A survivor no test ran against proves nothing, so the whole run is untrusted.
- when the report holds no mutants.
- on a record that is incomplete or past its `expires` date, and on a stale record in a full run. A shard or a `mutate` list never calls a record stale.

Every run that mutates is cold. The command deletes Stryker's incremental file, the previous report and any sandbox an earlier run left in `tempDirName`, and passes `--force`. A run whose first test run fails or times out writes no report, so it fails and is never judged on an earlier report. Only the opt-in `cache` below can replay an earlier run.

Stryker runs with one Vitest worker. If `VITEST_MAX_WORKERS` asks for any other number, the command sets it to 1 for Stryker and says so on stderr, because with more workers Stryker's Vitest runner can run no tests for a mutant and record it as survived. A survivor whose report says it ran no tests is named on stderr too, since the runner rather than the tests may have failed; the verdict counts it.

The registry, `.repo-contract/exceptions/mutation.json` by default, holds mutants a person applied by hand and saw the suite fail on. A record matches a Survived or NoCoverage mutant by file, mutator, original text and replacement, never by line. Its id is `mutation:<file>:<mutator>:<12 hex digits>`, and the failure rationale prints the id beside each uncovered mutant. A record is complete when `justification` and the six v2 fields are filled in. `registry: false` reads none. The preset never writes the registry.

`repo-contract except <id>` writes the record for you. For a `mutation:` id with no record yet, it builds the record from `reports/mutation/mutation.json`, or the file `--report <file>` names. You then add the text with `--set`. See [Fill in and count exception records](#fill-in-and-count-exception-records).

| Option              | Default                                          | What it does                                                                                                            |
| ------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `minScore`          | `80`                                             | The lowest score that passes, in percent. `100` demands every mutant detected or recorded.                              |
| `registry`          | `".repo-contract/exceptions/mutation.json"`      | The record file, or `false`.                                                                                            |
| `shard`             | none                                             | Mutate one slice, written `<index>/<total>`, cut by file size as `mutation plan` cuts it.                               |
| `shardTimings`      | none                                             | With `shard`, cut the slices by the time each file's mutants took in this Stryker report.                               |
| `mutate`            | none                                             | Mutate only these files. An empty list passes with nothing to mutate.                                                   |
| `report`            | none                                             | Judge this report and mutate nothing, such as the merged report of a sharded run.                                       |
| `cache`             | `"off"`                                          | `"read-write"` or `"read-only"` reuses a clean run while nothing it depends on changed.                                 |
| `config`            | the first `stryker.config.*` or `stryker.conf.*` | The Stryker config.                                                                                                     |
| `confirmTimeouts`   | `5`                                              | How many timed-out mutants to re-run alone before a Timeout counts.                                                     |
| `timeoutMs`         | none                                             | The time the whole run may take.                                                                                        |
| `patchVitestRunner` | `true`                                           | On Vitest 5, patch the test-name separator of the Stryker Vitest runner installed inside the project. `false` skips it. |

These are options, never environment variables: the library reads no `process.env` ([Consumer-supplied capabilities](specs/capabilities.md#consumer-supplied-capabilities)). Your config can map a variable onto one, as [`examples/ci/contract.yml`](https://github.com/maverickcer/repo-contract/blob/main/examples/ci/contract.yml) does for `report`. A cached run is keyed on the resolved Stryker config, the Node version, the restriction and each file `git ls-files -co --exclude-standard` lists. Those are every tracked file and every untracked file git does not ignore, by content. The key leaves out ignored files, `node_modules/`, `reports/` and `coverage/`. It also leaves out the paths a run writes: Stryker's report, incremental file and temp directory, and the cache. Only a run with no Survived, NoCoverage or Timeout mutant is kept. Keep the cache off in CI, so a release is judged cold.

The same commands run from a terminal:

```sh
npx repo-contract mutation plan --json                  # the shard matrix for the Stryker config's mutate set
npx repo-contract mutation run --json --shard 2/8       # mutate slice 2 of 8
npx repo-contract mutation run --json --report reports/mutation/merged.json   # judge a merged report
```

`mutation run` starts the project's own Stryker: it resolves `@stryker-mutator/core` from the project root (`-C <dir>` or the current directory) and runs that package's `stryker` binary with the same Node, so it works through `npx`, an npm script or a plain `node node_modules/repo-contract/bin/repo-contract.mjs`, whatever `PATH` holds. When the package is not installed there, it stops with `Stryker could not start: @stryker-mutator/core is not installed in <dir>` and the install command.

`mutation plan` cuts the config's mutate set into one shard per 64 KiB of source, at most 256 and never more than the file count. `--json` prints the matrix to feed a CI job's `strategy.matrix`. It exits `1` when the config cannot be read or selects no file. `mutation run` takes the preset's options as flags: `--shard <i>/<n>`, `--shard-timings <report>` (cut the slices by the time each file's mutants took in that Stryker report, such as the merged report of the last full run, instead of by size; a file it does not hold weighs its size at the measured files' time per byte, and every shard must name the same report), `--mutate <file>[,<file>...]` (`--mutate=` mutates nothing and passes), `--report <file>`, `--cache read-write|read-only|off`, `--confirm-timeouts <n>`, `--config <file>` and `--no-patch-vitest-runner`. It refuses `--report` with `--shard`, and `--shard-timings` without `--shard`. It checks that a `--report` covers every file of this checkout's plan, with the same text on disk, before judging it. Both take `-C <dir>`. `run` exits with Stryker's code when Stryker ran. It exits `0` when it reused, adopted or had nothing to mutate, `1` when it could not run, and `2` for a usage error. With `--json`, `run` prints its report on stdout: `{ schemaVersion, state, report, exitCode, shard, mutate, timeouts, inputs, message }`. When the run ends with nothing it can judge, `state` is `"error"` and `message` names the cause.

### Run an npm script as a check

`createNpmScriptCheck({ script })` runs one of the package's own npm scripts through `repo-contract npm-script <script> --json`. It fails when the script exits non-zero, runs out of time, or changes a path in `mustNotChange`. Those paths are hashed before and after, so the verdict does not depend on git state. A missing script passes as not applicable; `whenMissing: "fail"` fails it instead.

```ts
checks: {
  build: createNpmScriptCheck({ script: "build" }),
  apiDocs: createNpmScriptCheck({ script: "docs:api", mustNotChange: ["docs/api"], timeoutMs: 120_000 }),
}
```

`repo-contract npm-script <script>` runs it from a terminal: one `npm --loglevel=silent run <script>` in the package directory. `--must-not-change <path>` adds a watched path and repeats. `--timeout <ms>` stops the script after that many milliseconds. On POSIX the script runs in its own process group, so the limit stops npm and its children; on Windows npm starts through a shell. `--json` prints the report the check reads, and `-C <dir>` runs as if started in `<dir>`. The script gets the environment minus `npm_package_*`, `npm_lifecycle_*`, `npm_config_local_prefix`, `npm_command` and `INIT_CWD`, so values from an outer `npm run contract` do not leak in. The exit status is `0` when the script exited `0` and changed no watched path. It is `1` when the script failed, changed one, is missing or could not start, and `2` for a usage error.

### Report network capability in shipped source

`createSecurityNetworkCheck(options?)` reports network capability in the code you ship. It reads each source file with the TypeScript compiler of your project. It runs nothing it reads and uses no network.

It reports these findings:

- An import of a Node network module (`http`, `https`, `http2`, `net`, `tls`, `dgram`, `dns`) or of a well-known HTTP client such as `undici`, `ws` or `axios`.
- A call to `fetch`, `WebSocket` or `EventSource`, also as `globalThis.fetch`, `global.fetch` or `globalThis["fetch"]`.
- An import of `createRequire` from `module` or `node:module`, in any form that exposes it.
- A module specifier that is not a string, so the scan cannot read it.

A finding passes only when the exception registry holds a record for it with `justification`, `alternatives`, `remediation`, `method` and `exceptionType` filled in. The first run adds a blank record for each new finding. Fill it in and add the file to git. A record whose finding is gone fails as stale. A scan that reads no file fails.

```ts
checks: {
  "security-network": createSecurityNetworkCheck({ sources: ["src", "bin"] }),
}
```

| Option     | Default                                             | Meaning                                                                    |
| ---------- | --------------------------------------------------- | -------------------------------------------------------------------------- |
| `sources`  | `["src"]`                                           | The folders to scan. List every folder that ships. Each stays in the repo. |
| `registry` | `".repo-contract/exceptions/security-network.json"` | The exception registry.                                                    |

The preset runs `repo-contract security-network`, which needs `typescript` installed in your project. TypeScript 7 has no compiler API, so use `typescript@6` or earlier. The command takes `--source <dir>` (repeat it for more folders), `--registry <file>` and `-C <dir>` (or `--cwd <dir>`); `--dry-run` scans without writing the registry. It prints the evidence as JSON, with or without `--json`, and exits 0 when the scan finished, 1 when it could not run or the registry could not be used, and 2 for a usage error.

### Govern suppression comments

`createSuppressionGovernanceCheck(options?)` finds every comment that switches a check off and asks for a written record of why. It uses the TypeScript scanner of your project, never ESLint, so it can audit a comment that made ESLint skip a rule.

It finds these comments:

- `eslint-disable`, `eslint-disable-next-line` and `eslint-disable-line`.
- `@ts-ignore`, `@ts-expect-error` and `@ts-nocheck`.
- `prettier-ignore`.
- `v8 ignore`, `c8 ignore` and `istanbul ignore`, but not their `stop` marker.
- `Stryker disable` and `Stryker disable next-line`.

Each comment needs a record in the exception registry. The first run adds a blank record. By default a record needs a `justification`, a `category` and a `verificationMethod`, and a Stryker comment also needs a reason in the comment. These are forbidden whatever the record says: `@ts-ignore`, `@ts-nocheck`, a coverage `ignore file`, Stryker `all`, and ESLint rules that match `security/*`. A record whose comment is gone fails as stale. A comment that moves to another line needs its record carried over, because the line is part of the record's id.

```ts
checks: {
  "suppression-governance": createSuppressionGovernanceCheck({
    sources: ["src", "test"],
    policy: { eslint: { default: { mode: "allowed" } } },
  }),
}
```

| Option     | Default                                             | Meaning                                                                                                             |
| ---------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `sources`  | `["."]`                                             | The folders to scan. `"."` is the whole project, without `node_modules`, `dist`, `coverage`, `.git` and `fixtures`. |
| `registry` | `".repo-contract/exceptions/disable-comments.json"` | The exception registry.                                                                                             |
| `policy`   | the rules above                                     | What each tool's suppressions need, by tool and rule: `forbidden`, `allowed`, or an `exception` that names fields.  |

The preset runs `repo-contract suppression-governance`, which needs `typescript` installed in your project. TypeScript 7 has no compiler API, so use `typescript@6` or earlier. The command takes `--source <dir>` (repeat it for more folders), `--registry <file>` and `-C <dir>` (or `--cwd <dir>`); `--dry-run` scans without writing the registry. It prints the evidence as JSON, with or without `--json`, and exits 0 when the scan finished, 1 when it could not run or the registry could not be used, and 2 for a usage error.

Next: [Tiers](#tiers)

## Tiers

A tier is a named set of checks with their defaults, so a repository adopts a bar in one line. `repo-contract/tiers` exports four: `basic`, `app`, `library` and `strict`. Each holds every check of the tier before it, and each is Experimental like the presets it is built from. [Tiers](specs/surface.md#tiers) records the rule behind each.

**Steps.**

1. Pick the tier whose rule fits the repository: `basic`, `app`, `library` or `strict`.
2. Spread it into the config, for example `...createLibraryTier()`.
3. Pass overrides keyed by check id: an options object, or `false` to turn a check off.
4. Run `npx repo-contract explain` to see what the config loosened.

| Tier      | The rule                                                                | Adds                                                          | Defaults                                                                                                                            |
| --------- | ----------------------------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `basic`   | Every codebase that has source code.                                    | Format, Lint, Typecheck, Tests, SecuritySecrets, SecurityDeps | no coverage                                                                                                                         |
| `app`     | `basic`, plus what built, shipped and maintained code needs.            | Build, DeadCode, Duplication, Licenses, DocsLinks, Coverage   | duplication 2%; coverage 80 on lines and statements; rate-limited links warn                                                        |
| `library` | `app`, plus what keeps a package working for the people who install it. | Packaging, TypeResolution, BundledDependencies, QuickStart    | as `app`                                                                                                                            |
| `strict`  | `library`, plus general rigor that costs time.                          | Crap, DistNoUrls, DocsMarkdown, Commits, Mutation             | coverage 80 on all four metrics; duplication 0.75%; CRAP 30, complexity 20; mutation score 80; no rate-limited link left unverified |

Spread a tier into the config. The overrides object is optional:

```ts
// repo-contract.config.mts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createStrictTier } from "repo-contract/tiers"

export default defineRepoContract({
  spawn,
  env: process.env,
  ...createStrictTier({
    Coverage: { thresholds: { branches: 70 } },
    Duplication: { path: "src" },
    Commits: false,
  }),
})
```

`repo-contract init --preset strict` writes this file without the overrides, plus `scripts/contract.mjs` and `scripts.contract`. It writes a workflow only with `--ci`, and it names each tool the tier runs that your devDependencies lack; `--install` installs them. For `strict` in an empty project, `--install` runs the equivalent of:

```sh
npm i -D prettier eslint typescript vitest secretlint knip jscpd licensee linkinator @vitest/coverage-v8 publint @arethetypeswrong/cli @danibram/crap4ts markdownlint-cli2 @commitlint/cli @stryker-mutator/core @stryker-mutator/vitest-runner @types/node typescript-eslint @secretlint/secretlint-rule-preset-recommend
```

The last three are for the `tsconfig.json`, `eslint.config.mjs` and secretlint configs it writes where none exists. Each package is pinned to the range repo-contract was tested with. `repo-contract explain` then lists what the config runs and every setting looser than the tier.

Each check is a preset with the tier's options. Checks run in this order, and Mutation runs last:

| Check               | Preset and the tier's options                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Format              | `format`, run as `prettier --check .`, so it reports files instead of rewriting them                                                              |
| Lint                | `createLintCheck()`                                                                                                                               |
| Typecheck           | `typecheck`                                                                                                                                       |
| Tests               | `test`; from `app` up, with the Vitest flags that write the coverage reports                                                                      |
| SecuritySecrets     | `createSecuritySecretsCheck()`                                                                                                                    |
| SecurityDeps        | `createSecurityDepsCheck({ registry: ".repo-contract/exceptions/security-deps.json" })`                                                           |
| Build               | `createNpmScriptCheck({ script: "build", whenMissing: "skip" })`, `isolated`                                                                      |
| DeadCode            | `createDeadCodeCheck()`                                                                                                                           |
| Duplication         | `createDuplicationCheck({ maxPercentage })`                                                                                                       |
| Licenses            | `license`                                                                                                                                         |
| DocsLinks           | `createBrokenLinksCheck({ start: [{ path: "README.md", mode: "markdown" }, { path: "docs", mode: "html" }] })`; `strict` adds `maxRateLimited: 0` |
| Coverage            | `createCoverageCheck({ thresholds })`, after Tests                                                                                                |
| Packaging           | `publint`                                                                                                                                         |
| TypeResolution      | `createArethetypeswrongCheck()`, judging every resolution                                                                                         |
| BundledDependencies | `bundledDependencies`                                                                                                                             |
| QuickStart          | `createQuickStartCheck()`                                                                                                                         |
| Crap                | `createCrapCheck({ threshold, maxComplexity })`, after Coverage                                                                                   |
| DistNoUrls          | `createDistNoUrlsCheck()`                                                                                                                         |
| DocsMarkdown        | `createMarkdownlintCheck({ globs: ["*.md", "docs/**/*.md"], verdict: "exit-code" })`                                                              |
| Commits             | `createCommitlintCheck()`                                                                                                                         |
| Mutation            | `createMutationCheck({ minScore })`, `isolated`                                                                                                   |

Because SecurityDeps keeps a registry on every tier, a new advisory writes a blank record into `.repo-contract/exceptions/security-deps.json`. Commit the file once a person has filled the record in.

### Overrides

One object, keyed by check id, changes a tier:

- **An options object** merges over the tier's options for that check, one level deep. `Duplication: { path: "src" }` keeps the tier's budget. Coverage `thresholds` merge per metric, so `{ branches: 70 }` keeps the other three.
- **`false`** turns a check off. It stays in the run as a pass whose rationale names the override, so the skip is visible and a `dependsOn` naming it resolves.
- **A mistake throws `TypeError`** when the config loads. Overrides that are not an object, such as `createBasicTier(null)`, throw it. So does a key the tier does not contain, or a value that is neither `false` nor an options object. Format, Typecheck, Tests, SecuritySecrets, Licenses, Packaging and BundledDependencies take no options, so they accept only `false`.

To add a check the tier lacks, spread the tier's `checks` and add yours:

```ts
const base = createAppTier()

export default defineRepoContract({
  spawn,
  env: process.env,
  ...base,
  checks: { ...base.checks, sbom: createSbomCheck() },
})
```

A check you replace by hand this way keeps the tier's settings in the metadata, so [`explainTier`](#see-what-a-config-loosened) reports the tier's numbers for it, not yours. Prefer an override when one exists.

### Private packages

On a `private: true` package, Packaging, TypeResolution, BundledDependencies and QuickStart pass as not applicable. They judge a package someone installs, and a private one has no such consumer, so a private app can run `strict`. The tools run; only the verdict changes. The verdict reads `package.json` where the check ran: its `cwd` when it sets one. A missing or unreadable manifest counts as public, so the checks judge.

### Planned checks

Eight general checks keep a tier on paper and ship in a later release. None of them runs yet. `getPlannedChecks(tier)` lists them, and `renderExplain` prints them, so no tier looks more complete than it is.

| Tier      | Planned checks                               |
| --------- | -------------------------------------------- |
| `app`     | DocsFragments, GithubActions, GitHygiene     |
| `library` | PackedConsumer, EngineMatrix                 |
| `strict`  | Suppressions, SecurityDevDeps, CleanCheckout |

A planned check that joins a tier can fail a repository that passed before. The tiers are Experimental, so that can land in a minor release. The changeset that adds it must say so.

### See what a config loosened

`explainTier(config, baseline?)` lists what a config runs and every setting looser than its tier. `renderExplain` prints the result as text or Markdown:

```ts
import { explainTier, renderExplain, createStrictTier } from "repo-contract/tiers"

const config = createStrictTier({ Coverage: { thresholds: { branches: 70 } }, Commits: false })
console.log(renderExplain(explainTier(config)))
```

The end of its output:

```text
Loosened:
  Coverage branches: 70 (baseline 80)
  Commits: turned off (baseline runs it)
```

The output also lists each check with its settings, the tier checks the config lacks, and the planned checks. `explainTier` compares with the config's own tier by default. Pass another `ExplainBaseline` to compare with a stricter standard; `getTierBaseline(name)` builds one from a tier. `renderExplain(explanation, { format: "markdown", heading })` suits a pull request comment or a step summary.

A setting is looser by these rules, which `LOOSENING_RULES` and `compareSetting` export:

- Coverage's four metrics and the Mutation `minScore` are stricter higher.
- Duplication `maxPercentage`, Crap `threshold` and Crap `maxComplexity` are stricter lower.
- A metric the baseline judges but the config leaves out is looser.
- A check turned off with `false`, or missing from `checks`, is looser.

Two limits follow from reading the tier metadata, not the checks themselves. A check you replaced by hand keeps the metadata's settings, because `explainTier` cannot see inside a policy. A config without tier metadata gets its checks compared, but not its settings.

`repo-contract explain` prints the same for your config file:

```sh
npx repo-contract explain                 # text, for a terminal
npx repo-contract explain --markdown      # for a report or a CI step summary
npx repo-contract explain --json --config repo-contract.config.ts
```

It loads the first of `repo-contract.config.mts`, `.ts` and `.mjs`, or the file `--config <file>` names, through the project's own `tsx`. `--json` prints the explanation plus a `config` key naming the file. A config without tier metadata has no `tier` or `baseline` key there. `-C <dir>` runs as if started in `<dir>`. The exit status is `0` when it printed, `1` when the config cannot load or has no default export, and `2` for a usage error.

### Run it before every commit and in CI

A three-line hook runs the whole contract before each commit:

```sh
#!/bin/sh
# .githooks/pre-commit: commit only what passes the whole contract.
exec npm run contract
```

Make it executable and point git at the directory once: `chmod +x .githooks/pre-commit` and `git config core.hooksPath .githooks`. `repo-contract doctor` stops reporting `hooks-missing` once `core.hooksPath` is set or `.git/hooks/pre-commit` exists. It does not check what the hook runs.

[`examples/ci/contract.yml`](https://github.com/maverickcer/repo-contract/blob/main/examples/ci/contract.yml) is a GitHub Actions workflow for a `strict` repository. One job plans the mutation shards, and one job per shard runs Stryker on its slice. The contract job merges the shard reports and runs every check once. The Mutation check judges the merged report through its `report` option, so Stryker runs once per shard and never again. Copy it into `.github/workflows/`. repo-contract does not keep your copy's action pins fresh. `test/unit/docs/example-workflow.test.ts` fails when the example's pins differ from this repository's own workflows. This repository's actionlint run covers `.github/workflows/` and `examples/ci/`, so the example parses as published. Run actionlint on your copy after you change it.

### A standard built on the tiers

A tier is a starting point. An organization standard is a published package with its own checks and policies, and it
can start from a tier. [`internal-package-contract`](https://github.com/MaverickCER/internal-package-contract) is one:
its README names repo-contract, `@maverickcer/env-cap` and `data-cap` as running it. Beyond checks, it adds the CI and release workflows that
run the checks, generators that keep documents equal to their sources, and `upgrade`, which moves a package to a
newer standard in one pull request. Its README lists its checks.

`defineTier` builds a standard the way each built-in tier builds on the one below it. The standard names the tier it
extends, its own overrides in the tier's shape, and any checks it adds. Publish it as a package:

```ts
// @acme/contract
import { defineTier } from "repo-contract/tiers"
import type { CheckDefinitionConfig } from "repo-contract"

const orgLicenses: CheckDefinitionConfig = {
  run: ["npx", "license-checker", "--onlyAllow", "MIT;ISC;Apache-2.0"],
  policy: ({ result }) =>
    result.exitCode === 0
      ? { outcome: "pass", rationale: "Every dependency has an allowed license." }
      : { outcome: "fail", rationale: result.stdout.slice(0, 500) },
}

export const acme = defineTier({
  name: "acme",
  extends: "library",
  overrides: { Coverage: { thresholds: { lines: 90, branches: 85 } } },
  checks: { OrgLicenses: orgLicenses },
})
```

A repository spreads it like a tier. Its overrides merge over the standard's key by key, so `lines: 95` below keeps the
standard's `branches: 85`. `false` turns off any check, the added ones included:

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { acme } from "@acme/contract"

export default defineRepoContract({
  spawn,
  env: process.env,
  ...acme({ Coverage: { thresholds: { lines: 95 } }, OrgLicenses: false }),
})
```

`repo-contract explain` then compares the config with the tier the standard extends, opens with `Standard acme on tier
library`, and marks each check the standard or the repository set (`set by standard`, `set by repository`). A setting
the standard loosens below the tier is listed under Loosened, like any other.

Next: [Tool config helpers](#tool-config-helpers)

## Tool config helpers

`repo-contract/config` builds each tool's entry points and exclude list from two sources: package.json `exports` and one list of globs. Five subpaths each return a plain object to spread into one tool's config. None imports its tool, so repo-contract keeps zero runtime dependencies. All six subpaths are Experimental.

**Steps.**

1. Pick the subpath for the tool, such as `repo-contract/config/vitest`.
2. Spread the object it returns into that tool's config file.
3. Keep package.json `exports` current: the entry points come from it.

| Subpath                        | Exports                                                                           | What it sets                                                                                                                                                                               |
| ------------------------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `repo-contract/config`         | `listEntryPoints`, `mergeExcludeGlobs`, `createExclusionGlobs`, `DEFAULT_EXCLUDE` | The shared inputs.                                                                                                                                                                         |
| `repo-contract/config/tsup`    | `createTsupConfig`                                                                | `entry` per code subpath; `format` (default ESM and CJS), `platform` (`node`), `target` (`node22`), source maps and tree shaking. No `dts`.                                                |
| `repo-contract/config/typedoc` | `createTypedocConfig`                                                             | `entryPoints` and `exclude`.                                                                                                                                                               |
| `repo-contract/config/knip`    | `createKnipConfig`                                                                | `entry`, plus any `extraEntries`, and `project`: the source glob minus the exclude list.                                                                                                   |
| `repo-contract/config/vitest`  | `createVitestConfig`                                                              | `test.include` (default `test/**/*.test.ts`) and v8 coverage that writes `json-summary` and `json` into `coverage/`, even on a failing run.                                                |
| `repo-contract/config/stryker` | `createStrykerConfig`                                                             | The Vitest runner, per-test coverage, `ignoreStatic`, `incremental: false`, `mutate` from the source glob minus the exclude list, and the JSON report at `reports/mutation/mutation.json`. |

```ts
// tsup.config.ts
import { readFileSync } from "node:fs"
import { defineConfig } from "tsup"
import { createTsupConfig } from "repo-contract/config/tsup"

const manifest = JSON.parse(readFileSync("package.json", "utf8"))
export default defineConfig({ ...createTsupConfig({ manifest }), clean: true })
```

```js
// stryker.config.mjs
import { createStrykerConfig } from "repo-contract/config/stryker"

export default createStrykerConfig({ exclude: ["src/generated/**"] })
```

**Entry points.** `listEntryPoints(manifest)` reads `exports` in order. The source of `"."` is `<srcDir>/index.ts`. The source of `"./x"` is `<srcDir>/x/index.ts` when that file exists, else `<srcDir>/x.ts`. `srcDir` defaults to `"src"`. `sources` maps a subpath outside the convention, such as `{ ".": "src/runtime/index.ts" }`. A subpath with no JavaScript target, such as a JSON schema or `./package.json`, is skipped. Without `exports`, `main` (else `module`) stands for `"."`. `entries` throws on a wildcard subpath with a JavaScript target and on a `sources` key that `exports` lacks. It also throws when two subpaths build one file.

**One exclude list.** Every helper leaves out `DEFAULT_EXCLUDE` (test and spec files, `__tests__`, `__mocks__`, fixtures and declarations) plus the `exclude` globs you pass. The same list feeds Stryker's `mutate`, coverage's `exclude`, knip's `project` and TypeDoc's `exclude`. A blank glob, or one that starts with `!`, throws `TypeError`.

**Coverage must be turned on.** `createVitestConfig` sets where coverage goes, not whether it runs. The tiers pass `--coverage.enabled` to their Tests check; a hand-written config sets `coverage.enabled` or passes the flag.

**Stryker concurrency.** `createStrykerConfig` sets `concurrency: 4` and `timeoutMS: 20000`; both are options. If two runs of one commit report different survivors, set `concurrency: 1`.

Next: [Running less: affected scope, cache and speed](#running-less-affected-scope-cache-and-speed)

## Running less: affected scope, cache and speed

Everything here is opt-in and lives in `repo-contract/affected`, `repo-contract/metrics` and the `bin` commands. With none of it, a run reports every problem and runs everything. Each command below takes `-C <dir>` to run as if started in `<dir>`, and `--help` lists all of its options. Every repo-contract command that takes `-C` checks `<dir>` first. When `<dir>` is not a usable directory, the command exits `1` with one of three messages:

**Steps.**

1. Run `npx repo-contract affected --base origin/main` to see what a change affects.
2. On a pull request, pipe `npx repo-contract affected --tests` into your test runner.
3. Choose a run's scope with `--scope auto|affected|full`, and turn the result cache on with `REPO_CONTRACT_CACHE`.
4. Leave `--scope auto` in CI: it validates everything for any event other than a pull request.

- `the directory <dir> does not exist`: nothing is at the path.
- `<dir> is not a directory`: a file or other non-directory is there.
- `cannot read the directory <dir>: <code>`: the check failed with an error code, such as `ENAMETOOLONG`, or the process may not list or enter the directory (`EACCES`).

### See what a change affects

```sh
npx repo-contract affected --base origin/main            # what changed, and which tests can be affected
npx repo-contract affected --base origin/main --explain  # ...and why each test is on the list
npx repo-contract affected --tests | xargs vitest run    # pipe the test files to a runner
npx repo-contract affected --json                        # machine-readable, versioned (schemaVersion 1)
```

It compares your working tree (staged, unstaged and untracked files included) with the merge base of `--base`. The default base is the upstream branch, then `origin/main`, then `origin/master`. It works out which exports changed and follows them through your imports to the tests that use them. `--sources` and `--mutate` print the affected source files and the mutation targets instead of the tests.

It needs the project's own `typescript` with a compiler API, which `affected`'s types need as much as its runtime. [Runtime support](#runtime-support) lists the versions that have one. Only `affected` needs it: every other entry point has no TypeScript dependency, which is why `typescript` is an optional peer. Output goes to stdout and diagnostics to stderr. The exit status is `0` on success, `1` if it could not run and `2` for a usage error.

It narrows only when it can be sure. Any of these makes it report **everything** (exit `0`, with the reason on stderr):

- a lockfile, a tool config or CI file;
- a file it cannot place;
- a module that does not parse;
- a dynamic `import()` or `require()` it cannot read;
- git failing.

Declare a coupling it cannot see in `package.json`, such as a test that reads a fixture without importing it. An undeclared one is treated as unplaced (so: everything):

```json
{
  "contract": {
    "affected": {
      "ignore": ["docs/**"],
      "links": [{ "when": "test/fixtures/**", "run": ["test/golden/**"] }]
    }
  }
}
```

`ignore`, `triggers`, `tests` and `notMutated` take globs; an unknown key is an error, so a typo cannot silently drop a link. Path aliases (`paths` in `tsconfig.json`, including through `extends`) are honoured. A tsconfig it cannot read, or one that uses project references, makes it report everything. To avoid that, point `--tsconfig` at the config that holds the paths. Why it works this way: [Affected scope](specs/caching.md#affected-scope). Release runs should always run everything.

The `"contract"` key replaces `"repo-contract"`. repo-contract reads only `affected` under it; other tools may keep their own keys there. The old `"repo-contract": { "affected": { ... } }` works, but is deprecated. When both are present, `"contract".affected` wins and the old block is ignored, even when it is invalid. `repo-contract doctor` reports the old key as `legacy-affected-key`: `info` alone, `warn` when both are present. A `"contract"` value that is not an object belongs to another tool. repo-contract ignores it and reads the old key, and `doctor` reports `contract-key-not-object` as `info`. `readContractConfig` from `repo-contract/affected` reads the settings the same way.

### Choose a run's scope and reuse results

`repo-contract/affected` also has the two pieces a contract script needs to act on the answer. Both are pure: the environment and the store are passed in, so nothing reads `process.env` or the disk on your behalf.

```ts
import {
  computeAffectedFromGit,
  createCache,
  parseScopeArgs,
  resolveScope,
  resolveCacheMode,
} from "repo-contract/affected"
import { createFileCacheStore } from "repo-contract/helpers"

const args = parseScopeArgs(process.argv.slice(2)) // --scope auto|affected|full, --base <ref>
if (!args.ok) throw new Error(args.error)
const { scope, reason } = resolveScope({ requested: args.scope, env: process.env })
const { mode } = resolveCacheMode({ scope, env: process.env })
const cache = createCache({ store: createFileCacheStore(".repo-contract/cache"), mode })
```

- **Scope.** `auto` (the default) validates the affected part of the tree for a pull request or a local run. It validates all of it for any other CI event and for a CI system it does not recognise. A release (the `release` event or a `refs/tags/` ref) is always validated in full, whatever `--scope` says. `CI_FULL=1` forces a full run over everything else; `REPO_CONTRACT_SCOPE` sets a default below the flag. The reason is returned so a run can print it.
- **Cache.** A result is stored under a digest of the check, every input's name and content digest, the tool versions and the cache format. It is therefore only ever replayed for exactly the same inputs. An unreadable or inconsistent entry is a miss, never a replay. A **full run is always cold**: the cache is neither read nor written, so a release cannot be satisfied by an earlier result. In CI the cache is **off by default**: a cache restored there can hold a planted entry at the right key, and replaying it would pass a check that never ran. `REPO_CONTRACT_CACHE=off|ro|rw` and a flag change the mode for other runs; set `rw` in CI only with a cache scoped to trusted branches. `cache.explainEntry(check, inputs)` says which inputs differ from the check's latest entry.
- **Housekeeping.** `repo-contract cache stats`, `clear` and `prune --max-age 7d --max-entries 200` work on `.repo-contract/cache` (`--cache-dir`, `-C`, `--json`). Keep the directory out of git.

- **Environment.** `computeCacheKey` takes an optional `environment` with the config hash, the Node major and the platform. Pass it, and a result never replays across a change in any of them.
- **Your own store.** Any store passes `registerCacheStoreConformance` from `repo-contract/helpers`: give it your test framework's `describe`, `it` and `expect`, and a function that makes a fresh store. `createMemoryCacheStore()` meets the same contract in memory, for tests and short CI jobs.
- **Shared spawns.** `dedupe: true` in the config runs two checks with the same command, environment, directory, timeout and output format once, and gives both the evidence. Each check runs its own policy. An `isolated` check never shares. Off by default.
- **Time saved.** A check that `dedupe` served carries `reusedFrom`, the id of the check whose spawn it shares, and
  `savedMs`, how long that spawn took.
- **Leases.** `claimLease(store, { name, owner, ttlMs, getNow })` from `repo-contract/helpers` gives one claimant a lease
  on shared work, such as a mutation shard or a cache fill, and `undefined` to the rest. A holder calls `renew()`
  before the TTL runs out and `release()` when done. When a holder crashes, the lease expires and the next claimant
  takes it, and the old holder's `renew()` then returns `false`. It needs a store with `writeIfAbsent`:
  `createMemoryExclusiveStore()`, `createFileExclusiveStore(dir)` (a file system with hard links) or
  `createS3CacheStore`.
- **A shared remote cache.** `createS3CacheStore({ client, prefix })` keeps entries in an object store. You pass a
  small client with `get`, `put`, `delete` and `list`, so repo-contract adds no SDK. Its `writeIfAbsent` sends
  `If-None-Match: *`, so use a service that honours that header on a PUT; on one that ignores it, two machines can
  both win a lease.
- **Atomic files.** Run logs and a merged mutation report are written to a temporary file and renamed into place, so two runs writing one folder never leave a partial file. `writeFileAtomically` does the same for your own reports.
- **Missing versus unreadable.** `readTextIfPresent(file)` from `repo-contract/helpers` resolves `undefined` only when the file does not exist and rejects with `FileUnreadableError` otherwise; `getHasPath(file)` is the same test, synchronous. Pass `readTextIfPresent` as the `readFile` of `computeAffectedFromGit`: a module it cannot read widens the run to everything (`read-failed`) instead of dropping out of the graph.

The caller decides what the cache is keyed on. Anything that can change a result and is left out of the inputs can make a stale result replay. That is why a check that uses the cache should hash its declared inputs and tool versions, and why releases bypass the cache. This repository's own contract runs every check cold on every run (its checks declare no cache inputs yet). It uses the cache only in tests. The reasoning is in [The result cache](specs/caching.md#the-result-cache).

### Speed features and how they are tested

The commands below are exercised end to end by `test/integration/affected/workflow.test.ts`, so their output is tested, not illustrative. The library functions they mention (`resolveFailFast`, `findEscapes`, `getMaturityLevel`, `buildEvidenceManifest`) are covered by their own unit tests instead. Each feature is opt-in; with none of them, a run reports every problem and runs everything.

**Run less on a pull request.** `repo-contract affected --tests` lists only the tests a change can reach; `--explain` says why (`src/math.ts#double changed -> ...`). Give a CI checkout `fetch-depth: 0` or it cannot see the base commit and runs everything.

**Split mutation testing across CI jobs.** For the whole mutate set, use `repo-contract mutation plan --json` and the `createMutationCheck()` preset's `shard` option ([Mutation testing](#mutation-testing)). For only what a change affects, plan the matrix here, then give each job its share. The shards together are exactly the mutation targets, with no overlap:

```sh
npx repo-contract affected --plan-shards --target-minutes 10 --max-shards 8 --timings timings.json
# {"count": 3, "include": [{"shard": 1, "total": 3, "spec": "1/3"}, ...]}  -> strategy.matrix: ${{ fromJSON(...) }}
npx repo-contract affected --mutate --shard 2/3 --timings timings.json     # this job's files
```

`--shards <n>` sets the shard count instead of `--target-minutes`. `--timings` is a JSON object of file to milliseconds from a previous run; without it every file weighs the same. Combine the shards' Stryker reports with `repo-contract merge-mutation --total 3 --out reports/mutation.json 1=s1.json 2=s2.json 3=s3.json` (or `mergeMutationReports` from `repo-contract/affected`). It exits `1` and writes nothing if a shard is missing, repeated or unreadable, or if two shards mutated the same file. A lost shard can therefore never look like a better score.

**Stop early, if you want to.** Mark slow checks `expensive: true` and pass `failFast: true` (or `--fail-fast`, `REPO_CONTRACT_FAIL_FAST=1` through `resolveFailFast`). Once a cheap check fails, expensive ones that have not started are recorded as `status: "aborted"` with `skipReason: "fail-fast"` and fail their policy. A release never fails fast. Declare the expensive check after (or `dependsOn`) the cheap ones to make the skip certain.

**An interrupted run says so.** When a SIGINT or SIGTERM to the running process, or the `signal` option's
`AbortSignal`, stops a run, the verdict's `passed` is `false` and `unfinished` lists the checks that did not finish.
The runner `init` writes prints them as `[STOPPED] did not finish: <ids>`.

**Find what is slowing you down.** `repo-contract doctor` reports:

- a cache directory that is not ignored;
- a coverage config without the `json` reporter;
- a shallow CI checkout;
- missing hooks;
- `export *` barrels, which widen a change to everything behind them.

`doctor --setup` checks the setup instead: a Node.js version older than `engines.node`, a missing or broken `package.json`, a link or a directory where `init` writes, a lockfile only an unsupported package manager reads, lockfiles of two package managers, a `packageManager` field that disagrees with them, a missing config, runner, `contract` script, `tsx` or tier tool, and a runner an older release of `init` wrote (`runner-outdated`, with the command that replaces it). A runner you changed by hand is reported as `runner-edited` and left alone. Each finding is `fail` (`init` stops), `warn` (the contract cannot run) or `info` (the next step), with the command that fixes it. It runs no git and changes nothing; with `--json` the report carries `mode: "setup"`. Every `init` failure ends with a line that points to it.

`doctor --fix` applies only the safe fix (the `.gitignore` line) and shows it first. `doctor --json` prints the report as JSON. When doctor cannot run, as outside a git repository or with a `-C` directory that does not exist, it exits `1`. With `--json` it then prints `{ schemaVersion, error }` on stdout. That shape is smaller than the `state: "error"` report of [`mutation run --json`](#mutation-testing). `repo-contract cache why tests --inputs inputs.json` names the inputs that changed since a check's last cached result.

**Check that the narrow scope is sound.** After a merge, run everything once and call `findEscapes({ affectedTests, allTests, failedInFullRun })` (`repo-contract/affected`). Any test that failed in the full run but was left out of the affected set is an escape. `clean: false` means the analysis needs a wider rule.

**Measure it.** After each run, append `serializeRunRecord(createRunRecord({...}))` from `repo-contract/metrics` to `.repo-contract/metrics/runs.jsonl`. `repo-contract metrics` (or `--json`) then shows:

- pass rate;
- cache hit ratio;
- how much of the suite affected runs needed;
- estimated minutes saved;
- first-pass rate;
- the share of failures that named a next step, from checks recorded with `nextStep` (set it to whether the verdict's `fix` has a command or a docs link);
- the mutation trend.

`--log <file>`, `--since <when>` and `--actor human|agent` choose which runs it reads.

`getMaturityLevel` turns the facts into a level from 0 to 4 and says what the next one needs. `buildEvidenceManifest` records a release's full, cache-free run of a named commit with a SHA-256 of each check's evidence. This repository's `scripts/run-contract.mjs` writes one to `reports/evidence-manifest.json` after a passing full run on a clean working tree. The caller states the scope and cache mode, and it refuses anything else. The digest catches an accidental edit but is not a signature. To make tampering detectable, attest the manifest, for example with GitHub's `actions/attest`. Nothing leaves your machine. Why these are opt-in and how skips stay visible: [Fail-fast](specs/caching.md#fail-fast).

**Concurrency.** Without `concurrency` in the config, a run starts one check per available core, and fewer when
memory would not hold that many at 512 MiB each (`DEFAULT_CHECK_MEMORY_BYTES`). `getDefaultConcurrency({ cores,
memoryBytes })` is the same rule for your own numbers. It uses total memory, as `os.totalmem()` reports it, because
macOS counts its file cache as used. Where the runtime refuses to report memory, as Deno does unless it is granted
system-memory access ([Runtime support](#runtime-support)), the default is one check per core.

**Monorepos.** `readWorkspaces(files)` from `repo-contract/affected` reads npm, Yarn and pnpm workspace layouts from the
files you pass: the root `package.json`, `pnpm-workspace.yaml` and each workspace's `package.json`.
`getAffectedWorkspaces(layout, changedFiles)` returns the changed workspaces and every workspace that depends on them.
`runWorkspaceContracts({ layout, changedFiles, run })` calls your `run(workspace)` for each one in turn, and
`renderWorkspaceSummary` prints one `[PASS]` or `[FAIL]` line per workspace. A workspace that throws counts as failed
and the rest run. [`examples/monorepo/`](examples/monorepo/README.md) shows the wiring.

**Balance mutation shards by measured cost.** `getMeasuredFileCosts(report)` reads a previous Stryker JSON report and
weighs each file by the tests its mutants ran. Pass it as `planMutationShards(files, { costs })`. Stryker's report has
no time per file, so tests run stands in for time. A file the report does not hold, such as one added since, weighs its
bytes at the measured files' cost per byte.

Next: [Regression detection](#regression-detection)

## Regression detection

repo-contract has no built-in baseline system. The core engine does not read or write files on its own initiative. Beyond spawning the commands you configure, it only parses that command's own captured stdout when you set `output: { format: "json" | "text" }`.

**Steps.**

1. Save the measurement you track, such as the mutation score, in a baseline file you commit.
2. Ask the check for parsed output with `output: { format: "json" }`.
3. In its policy, compare the current value with the baseline, and fail with both numbers in the rationale.
4. Change the baseline file on purpose when the bar moves.

Seven published presets (`createBrokenLinksCheck()`, `createCrapCheck()`, `createDuplicationCheck()`, `createMarkdownlintCheck()`, `createMutationCheck()`, `createSecuritySecretsCheck()`, `createTestCheck()`) also touch the file system in their policy. Four read back the report file their own `run` command wrote: one fixed path each, and no other file. `createCrapCheck()` reads back the report crap4ts wrote, at the path its `report` option names. `createMutationCheck()` reads the Stryker report its run names, and its `registry` file. `createBrokenLinksCheck()` asks whether each local link linkinator reported broken exists on disk; it never reads a file's contents or looks outside the check's directory (its `cwd` when set). Each of the seven resolves these paths against that directory, and reads a report without following a link. `test/unit/docs/preset-file-reads.test.ts` fails when this list disagrees with the presets that read a file in their policy.

Two more pieces touch files without importing `node:fs` in a preset. With a `registry`, `createSecurityDepsCheck()` writes that one registry file through `repo-contract/helpers`: a blank stub per new advisory. A tier's library-only checks read `package.json` in the check's directory (its `cwd` when set) to tell whether the package is private. With a relative `registry`, `createSecurityDepsCheck()` resolves it against that directory too.

The opt-in pieces added in 0.12.0 write only where you point them:

- `createFileCacheStore` (`repo-contract/helpers`) keeps the result cache in the directory you name.
- `repo-contract/metrics` builds the run records that the caller (here `scripts/run-contract.mjs`) appends to a log file.

If your repository wants regression detection, persist the evidence or relevant measurements yourself and compare them in your policy:

```ts
import baseline from "./baseline.json"

policy: ({ result }) => {
  const current = (result.output?.value as { score: number }).score
  return current >= baseline.mutation.score
    ? { outcome: "pass", rationale: `Mutation score was ${current}.` }
    : {
        outcome: "fail",
        rationale: `Mutation score regressed from ${baseline.mutation.score} to ${current}.`,
      }
}
```

Next: [Files repo-contract keeps on disk](#files-repo-contract-keeps-on-disk)

## Files repo-contract keeps on disk

A run is stateless by default. It reads your config and the files it checks, then returns its result, and it keeps
nothing for the next run unless one of the rows below applies. Each row says who writes the file, what happens when
two runs or commands write it at the same time, and what a stale or missing copy does.

| File                                                    | Written by                                                                                       | Two at the same time                                                                                                                                                                            | Stale or missing                                                                                                                                                                                                                       |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.repo-contract/cache/`                                 | Your runner, through `createFileCacheStore`, and `repo-contract mutation run --cache read-write` | Each entry is written to its own temporary file, created only if absent and never through a link, then renamed into place. A reader sees a whole entry or none.                                 | An entry is keyed by a hash of every input, so a stale one never matches. A missing one means the check runs. When `CI` is set, `resolveCacheMode` turns the cache off unless you name a mode; `mutation` uses it only with `--cache`. |
| `reports/contract/logs/`                                | `createEvidenceLogHandler` and `createVerdictLogHandler`                                         | A run holds the folder with a `.lock` file until `flush()`. A second run writes no logs and says so through `onProblem`.                                                                        | Cleared when a run starts. Nothing reads it back.                                                                                                                                                                                      |
| `.repo-contract/exceptions/*.json`                      | `repo-contract except <id>`, and checks that add a blank record for a new finding                | Each writer holds the registry (`<file>.lock`) from before it reads until after it writes, then writes through a temporary file and a rename. A second writer waits, so neither change is lost. | Committed with your code. A missing registry holds no exceptions, so every finding counts.                                                                                                                                             |
| `docs/sbom.cdx.json`, `docs/sbom.production.cdx.json`   | The `sbom` preset's write step                                                                   | Each document goes through a temporary file and a rename.                                                                                                                                       | The `sbom` check compares each with `package-lock.json` and fails when they differ, with the `fix` command you gave it.                                                                                                                |
| `node_modules/.cache/repo-contract/mcp-run.*.json`      | The MCP server's `run_contract`                                                                  | Each call has its own file.                                                                                                                                                                     | Removed when the call ends.                                                                                                                                                                                                            |
| `reports/` outputs: `--output`, SARIF, mutation reports | The run that names them                                                                          | Not shared state: two runs at once overwrite each other's report, and the last to finish wins. Run one at a time per working tree, or give each run its own `--output`.                         | Nothing reads them back, except `repo-contract mutation run`, which restores the report from the cache on a hit.                                                                                                                       |

**Two edits to one exception registry.** `repo-contract except <id>` and a check that adds blank records each hold the
registry while they read, change and write it, so one waits for the other and both changes are kept. A writer that
waits more than 30 seconds stops without writing and names the process holding the registry. A `.lock` file left by a
command that crashed on this machine is taken over by the next writer; delete it by hand only if no command is running. Should a
change ever be lost, the check fails closed: a lost justification leaves its record incomplete, and the next run
fails and names that record's id.

Next: [Errors](#errors)

## Errors

repo-contract distinguishes several failure categories and does not conflate them. [docs/errors.md](docs/errors.md) lists every error `code`, what causes it and what to do; it is generated from `src/errors.ts`. Each error also carries `docs`, the link to its own entry, and Node prints it beside `code` when the error goes uncaught. The [HTML API reference](https://maverickcer.github.io/repo-contract/api/) shows each error class's exact shape, for example [`RepoContractError`](https://maverickcer.github.io/repo-contract/api/classes/index.RepoContractError.html).

**Steps.**

1. Catch the error and read its `code`.
2. Open its `docs` link, or find the code in [docs/errors.md](docs/errors.md), for the cause and the fix.
3. For a check that ran and failed, read its `status` and `rationale` in the run instead: execution problems are evidence, not throws.

- **Configuration errors** (`InvalidRepoContractConfigError`, `InvalidCheckConfigError`): structurally invalid configuration, thrown synchronously before anything spawns.
- **Execution outcomes**: missing binaries, timeouts, non-zero exits, signals, aborted processes. Recorded as evidence rather than thrown, so repository policies can decide what they mean.
- **Parser errors**: requested output that cannot be parsed. Recorded as `{ success: false, error }` on `result.output`, while raw stdout remains available.
- **Policy failures**: your policy returns `{ outcome: "fail", rationale }`. Not an error in repo-contract; the contract working correctly.
- **Policy throwing**: a synchronous throw or rejected promise from policy code. `runRepoContract()` rejects with `PolicyThrewError` (or an `AggregateError`). Two specific mistakes get their own error naming the check. `PolicyReadUnrequestedOutputError` covers reading `result.output` on a check that never configured `output`. `PolicyReadFailedParseValueError` covers reading `.value` on a check whose parse failed.
- **Schema throwing**: `output.schema["~standard"].validate()` itself throwing rejects with `StandardSchemaValidateThrewError`. A schema _returning_ failure `issues`, by contrast, is an ordinary parser-error-shaped `result.output`.
- **A file that is there but cannot be read** (`FileUnreadableError`, code `REPO_CONTRACT_FS_UNREADABLE`): only `ENOENT`, or `ENOTDIR` when a folder on the way is a file, counts as missing. Any other failure, such as `EACCES`, `EIO` or a link that loops, stops instead of falling back to defaults. `developerMessage` names the path and the system's code; a preset that meets such a file fails and names both.

Next: [Troubleshooting](#troubleshooting)

## Troubleshooting

Find the symptom, then follow the cause to the fix. The [Errors](#errors) section explains the failure categories behind these.

**Steps.**

1. Find the symptom in the table.
2. Check the cause it names against the check's evidence: its `status`, exit code and stderr.
3. Do what the table says, then run the contract again.

| Symptom                                                                                        | Cause                                                                                                                                                                                                | What to do                                                                                                                                                               |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `init` fails, or `npm run contract` does not start                                             | A setup problem: an old Node.js, a broken `package.json`, a link where `init` writes, a lockfile mismatch, or a missing runner, script or tool.                                                      | Run `repo-contract doctor --setup`. Each finding names the command that fixes it.                                                                                        |
| A preset check fails with "`<tool>` is required by this preset but was not found"              | The tool could not be started (`status: "spawn_error"`, code `ENOENT`).                                                                                                                              | Install it as a development dependency, and run the contract through an npm script such as `npm run contract` so npm puts `node_modules/.bin` on `PATH`.                 |
| `init` left out a check you expected                                                           | `init` only wires up tools it finds in your `devDependencies`. Without `--preset` it never adds `createCoverageCheck()`, `createCrapCheck()` or `createMutationCheck()`.                             | Install the tool, then add its [preset](#presets) to your config. For those three, run `repo-contract init --preset strict` on a new project or spread a [tier](#tiers). |
| A tool behaves differently than in your shell, or cannot find `PATH`, `HOME` or a token        | You supply `env`; the library never reads `process.env` itself ([Consumer-supplied capabilities](specs/capabilities.md#consumer-supplied-capabilities)).                                             | Pass `env: process.env`, or the variables the tool needs, to `defineRepoContract`. See [Supplying `spawn` and `env`](#supplying-spawn-and-env).                          |
| On Windows, checks for npm-installed tools fail to start                                       | Node refuses to run `.cmd` shims through plain `node:child_process.spawn` without `shell: true` (its CVE-2024-27980 mitigation).                                                                     | Supply `cross-spawn` as `spawn`, which resolves the shims safely, or set `shell: true`. See [Supplying `spawn` and `env`](#supplying-spawn-and-env).                     |
| Config throws `run string contains an unquoted "&"`                                            | A string `run` is split into arguments without a shell, so `&&`, pipes and redirects are not available.                                                                                              | Use the array form, or set `shell: true` (then `run` must be a string). See [`run`](#run).                                                                               |
| `runRepoContract()` rejects with `PolicyThrewError` after a policy returned "see output above" | repo-contract rejects rationales that only point back at raw output, such as "see output above" or "check the report for details" ([The verdict contract](specs/execution.md#the-verdict-contract)). | Say what happened and what to do next in the rationale: the count, the file, the threshold.                                                                              |
| `PolicyReadUnrequestedOutputError` or `PolicyReadFailedParseValueError`                        | A policy read `result.output` on a check with no `output`, or `.value` on a check whose parse failed.                                                                                                | Add `output` to the check, or test `result.output.success` before reading `.value`. See [Errors](#errors).                                                               |
| A check ends with `status: "timed_out"`                                                        | It ran longer than its `timeoutMs`.                                                                                                                                                                  | Raise `timeoutMs` on that check, or fix the slow tool.                                                                                                                   |
| A check fails with `REPO_CONTRACT_FS_UNREADABLE: cannot read <file> (<code>)`                  | The file is there, but this run may not read it: its permissions, a link that loops, or the disk.                                                                                                    | Fix the file's permissions or the link, then run again. Remove the file if it should not be there.                                                                       |

Need more help? [SUPPORT.md](SUPPORT.md) says what to include in an issue.

Next: [Evidence and Verdict shapes](#evidence-and-verdict-shapes)

## `Evidence` and `Verdict` shapes

The [HTML API reference](https://maverickcer.github.io/repo-contract/api/) holds the field-by-field shape of [`Evidence`](https://maverickcer.github.io/repo-contract/api/interfaces/index.Evidence.html), [`CheckEvidence`](https://maverickcer.github.io/repo-contract/api/interfaces/index.CheckEvidence.html), [`Verdict`](https://maverickcer.github.io/repo-contract/api/interfaces/index.Verdict.html) and every error class. The markdown API report in `docs/api-report/` is generated from the same source. This repository's `api-docs-report` check regenerates the markdown report on every contract run and fails on any difference, so the report matches what the package exports.

**Steps.**

1. Run `npm run contract -- --format=json --output=contract-run.json`.
2. Read each check's `status` in `evidence` to see how its process ended.
3. Read `verdict.checks` for each check's outcome and rationale. The API report lists every field.

`status` distinguishes **why** a process ended in its terminal state, independently of whether the policy considered that result acceptable. A non-zero exit code is `status: "completed"`, not an execution error.

Next: [Runtime support](#runtime-support)

## Runtime support

The version ranges, generated from `package.json`. The optional `typescript` peer serves `repo-contract/affected` only, which needs version 5 or 6 (TypeScript 7 ships no compiler API). CI's `typescript-compat` job checks the peer's floor and the newest release of 5, 6 and 7. Importing `repo-contract/affected` fails under 7, and every other entry point type-checks under all four. Below the floor, a CommonJS project with `module: "nodenext"` cannot type-check the package's declarations. A unit test fails when the floor and the job's list disagree.

**Steps.**

1. Check your Node.js version against the table.
2. To use `repo-contract/affected`, install `typescript` 5 or 6.
3. To type-check a config or code that imports repo-contract, install `@types/node` 22 or later. The types use
   Node's own `spawn` and `process.env`, so without it TypeScript reports "Cannot find type definition file
   for 'node'" and "Cannot find module" for each `node:` module the types import, and nothing else.
4. Read [Package managers](#package-managers) for your installer.

<!-- ipc:begin supported-versions -->

| Requirement   | Range      | Needed   |
| ------------- | ---------- | -------- |
| Node.js       | `>=22.0.0` | always   |
| `@types/node` | `>=22`     | optional |
| `typescript`  | `>=5.8.0`  | optional |

<!-- ipc:end supported-versions -->

| Environment                                | Supported                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Node.js `>=22.0.0` (macOS, Linux, Windows) | Yes. CI's `verify` job tests the packed package on all three, and `published-floor` runs it on Node.js 22.0.0 itself.                                                                                                                                                                                                                                                                                                                                                                            |
| Bun (latest release) and Deno 2            | The core only. CI's `runtime-compat` job installs the packed tarball and smoke-tests both entry points (ESM and CommonJS), the `./presets`, `./helpers`, `./affected` and `./metrics` exports, and the CLI's `--version` and `--help`. Every other CLI command and entry point is untested on them. Deno needs `--allow-read --allow-run --allow-env`. `--allow-sys=systemMemoryInfo` is optional: with it the default concurrency also respects memory, and without it one check runs per core. |
| Any other JavaScript runtime               | No. It is untested.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Browser                                    | No: this package executes local processes                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

The library under `dist/` never imports a process-spawning implementation or reads `process.env`; your config supplies both. The `AmbientCapabilities` check scans the packed tarball and fails on either outside `bin/`. The `repo-contract` CLI in `bin/` does both: `affected` and `doctor` run `git` (`doctor --setup` runs nothing), and `quick-start` runs npm and the commands your README marks, each with a copy of `process.env`. `init --install` runs your package manager to install the tier's tools. `npm-script` runs one npm script. `run --tier` runs a tier's checks with Node's `spawn` and `process.env`, as the config `init` writes does, and `run` without it starts your `contract` script. `mutation run` runs Stryker, and `git ls-files` only when its cache is on. See [Process cleanup](specs/execution.md#process-cleanup) for what "tested" covers.

### Package managers

npm is the supported and fully tested package manager: every CI job installs with it. CI's `package-managers` job (`scripts/package-managers-smoke.mjs`) tests one thing for pnpm, Yarn 1 and Yarn Berry with the `node-modules` linker. The packed tarball installs, and every entry point imports, as ESM and as CommonJS. Nothing wider is claimed for them. The job uses the exact versions pinned in the script, so a new manager release can't fail a pull request; a weekly scheduled workflow (`package-managers-latest.yml`) runs the same test with each manager's newest release. Yarn Plug'n'Play and pnpm without `node-modules` hoisting are unsupported.

Next: [Accessibility](#accessibility)

## Accessibility

repo-contract's own surfaces are text: the CLI, the runner `init` writes, and the report writers. Each outcome is a word (`[PASS]`, `[WARN]`, `[FAIL]`, `[SKIP]`, or `passed` and `FAILED` in the Markdown summary), never a colour or a symbol alone, so output reads the same in a screen reader, a log file or a terminal without colour. Nothing prints colour. `test/unit/package/no-colour.test.ts` fails if shipped code gains an ANSI escape or a colour library, and colour, if it is ever added, must honour `NO_COLOR` and `FORCE_COLOR` ([no-color.org](https://no-color.org)).

**Steps.**

1. Read each outcome as a word: `[PASS]`, `[WARN]`, `[FAIL]` or `[SKIP]`. Nothing depends on colour.
2. When you build a dashboard or a comment from the run's documents, test it against WCAG.

Anything you build from the `Evidence` and `Verdict` documents (a dashboard, a PR comment) is your surface, and WCAG conformance applies there.

Next: [Advanced: governed exceptions](#advanced-governed-exceptions)

## Advanced: governed exceptions

**Stable** since [Stability tiers](specs/surface.md#stability-tiers) (see [VERSIONING.md](VERSIONING.md)): a changed signature or behavior is a breaking change. Only the `exceptions-walkthrough` example is Experimental, and `createRepoContractLogs` with its two hooks is listed as beta in `docs/surface.json`.

**Steps.**

1. Classify the finding as `{ group, category }`.
2. Write a policy configuration that says which fields an exception for it needs.
3. Give the helper a function that reads a field's current value off your record.
4. Fill in each record with `repo-contract except <id>`, and keep the check failing while a required field is empty.

`repo-contract/helpers` lets a check permit a specific, named, justified exception to an otherwise-blocking finding. Examples include "this dependency's advisory is a known false positive" and "this network capability is reviewed and accepted". It is the matching, precedence, and field-completeness logic you would otherwise hand-roll, extracted and generalized. It's the same mechanism this repository's own `suppression-governance` check uses to gate `disable-comments.json`.

It decides nothing and matches nothing on its own. You supply a classification (`{ group, category }`), a policy configuration, and a way to read a field's current value off your own record shape. It resolves the strictest applicable policy and tells you which required fields (if any) are empty:

```ts
import { evaluateExceptionRecord } from "repo-contract/helpers"
import type { ExceptionPolicyConfig } from "repo-contract/helpers"

const policy: ExceptionPolicyConfig = {
  socket: {
    rules: {
      critical: { mode: "forbidden" },
      high: { mode: "forbidden" },
      medium: { mode: "exception", requirements: ["justification", "alternatives"] },
    },
  },
}

const determinant = evaluateExceptionRecord({
  record: myFinding,
  classifications: [{ group: "socket", category: myFinding.severity }],
  config: policy,
  globalDefault: { mode: "forbidden" },
  getFieldValue: (record, field) => (record as Record<string, string>)[field] ?? "",
})

// determinant.verdict: "forbidden" | "insufficient" | "permitted"
// determinant.missing: which required fields (if any) are still empty
```

`resolveExceptionPolicy` alone answers "what policy applies to this classification". It tries an exact match, then a glob (via the package's own dependency-free `globMatch`, [The glob matcher](specs/capabilities.md#the-glob-matcher)), then the group's own default, then your global default.

`loadExceptionRegistry` reads and validates one exception-registry file's envelope (`{ "exceptions": [...] }`) from disk against a [Standard Schema](https://standardschema.dev) you supply. A missing file is a normal, empty-registry state, never an error.

`hashRequirementFields` produces a deterministic digest of a set of fields' current values, useful for binding a sign-off to the exact prose it approved.

The helpers deliberately do **not**:

- decide what a "finding" is;
- match a finding to a record by anything but the id you give it;
- derive a canonical identity for either one.

Those stay entirely up to you.

[`examples/exceptions-walkthrough/`](examples/exceptions-walkthrough/README.md) is a runnable end-to-end use of `loadExceptionRegistry`, `reconcileExceptions`, `evaluateExceptionRecord`, `resolveExceptionPolicy` and `hashRequirementFields`.

### The v2 exception record

Every `.repo-contract/exceptions/*.json` registry shares one record core: `id`, `version` and `justification`. A `version: 2` record adds six text fields (`EXCEPTION_V2_FIELD_KEYS`: `ruleBroken`, `attempted`, `constraint`, `whyPreferable`, `residualRisk`, `revisitWhen`) and `expires`, a `YYYY-MM-DD` date or `""`. A security record adds four more: `alternatives`, `remediation`, `method` and `exceptionType`. `EXCEPTION_TYPES` lists the eight exception types, and `EXCEPTION_METHODS` the three ways a claim was checked. A `validated-false-positive` needs `mechanical-reverification`.

`validateExceptionRegistry(value, schema)` checks a registry against an `ExceptionRegistrySchema`: the id namespace, the keys a record may carry, and a validator for the registry's own fields. It names every problem in one pass. A registry fails on an unknown key, an id outside the namespace, a duplicate id, a wrong version or a malformed field. A date that does not exist, such as `2027-02-30`, fails too. A blank field loads: completeness is the owning check's policy, so a fresh stub loads and then fails as incomplete. A `version: 1` record loads, so a registry can migrate one record at a time. `createExceptionRegistryStandardSchema(schema)` wraps the same rules as a Standard Schema for `loadExceptionRegistry`.

`loadAndReconcileExceptionRegistry` reads a registry, reconciles this run's findings against it by id, and writes it back. Each new finding gets a blank stub, and each stale record stays for the policy to fail on. It is the one helper that writes to your tree, and it writes only the registry you name. The `createSecurityDepsCheck()` preset uses it.

Every writer in this package holds the registry while it reads, changes and writes it, so two at the same time never drop each other's change. `updateExceptionRegistry({ path, schema, update })` does that for your own edits: it reads the records under the hold, passes them to `update`, and writes what `update` returns (`undefined` writes nothing). `holdExceptionRegistry({ path })` is the hold alone: a `<path>.lock` file holding the process id and the machine's name, created exclusively and never through a link. A second writer waits up to 30 seconds (`waitMs`) and then fails, naming the process that holds it. A hold this machine wrote whose process has ended is broken and taken. A hold from another machine is never broken, since its process id means nothing here.

`readExceptionRegistries(directory)`, `summarizeExceptionRegistries` and `renderExceptionInventory` count each registry's records by `exceptionType`, and how many are legacy, expired or incomplete. `EXCEPTION_REGISTRY_DIRECTORY` is `.repo-contract/exceptions`. They decide nothing, and an unreadable file becomes an error row, never a throw.

### Fill in and count exception records

A check writes a blank record, a stub, when it finds something a record can excuse. `repo-contract except <id>` fills one in and lists the fields left blank:

```sh
npx repo-contract except dead-code:unused-file:src/a.ts --set expires=2027-06-01
npx repo-contract exceptions              # how many records each registry holds
```

- **`except`** finds the record by id across every registry in `--dir <dir>` (default `.repo-contract/exceptions`). For a `mutation:` id with no record yet, it builds one from `--report <file>` (default `reports/mutation/mutation.json`).
- **`--set <field>=<text>`** sets one field and repeats. Setting a v2 field on a `version: 1` record upgrades it to `version: 2`. `expires` takes a `YYYY-MM-DD` date or `""`.
- **Complete** means `justification` and the six v2 fields have text, plus the four security fields when the record carries them. The command writes only the registry it changed.
- **`--json`** prints the id, the registry, the `state` (`created`, `updated` or `unchanged`), `complete`, the `missing` fields and the record.
- **The exit status** is `0` when the record is complete, `1` when it is incomplete or cannot be written, and `2` for a usage error.

`except` checks only the shared v2 rules and the shape of a mutation id. A registry's own rules, such as the exception types its check accepts, apply when that check next runs. A record `except` calls complete can fail there.

`repo-contract exceptions` prints the inventory from `summarizeExceptionRegistries`: per registry, the records by exception type and how many are legacy, expired or incomplete. `--dir <dir>` reads another directory, and `--json` prints the inventory as JSON. It judges nothing and lists an unreadable registry instead of failing. It exits `0` after printing, `1` when `-C` names no readable directory, and `2` for a usage error. Both commands take `-C <dir>`.

Next: [the README's next steps](README.md#next-steps)
