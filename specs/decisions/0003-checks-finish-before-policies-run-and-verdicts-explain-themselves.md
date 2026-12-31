# ADR 3: every check finishes before any policy runs, and every verdict must explain itself

## Status

Accepted

## Context

The package runs a repository's commands and then judges what they printed. Four forces pull against each other.

### A policy wants the whole picture, and a run wants to show progress

A policy such as "enforce the mutation threshold only if the tests passed" must read a sibling check's evidence. That is
only safe if the sibling has finished. Judging each check the moment its own process ends would show results sooner. It
would also let a policy read a sibling that is still running.

A check's process can also end in several ways: a normal exit that may be non-zero, a timeout, an abort, an external
signal, or a failure to start. The package needs one rule for which of these it judges.

### A verdict that cannot explain itself is not useful

A policy that returns only pass or fail has no way to say why, and a passing policy has no way to say that it saw
something worth a look. A free-text failure string can be as useless as "see output above". Every policy runs on its
own, so a verdict cannot lean on context printed elsewhere in the run.

### Speed wants everything to run at once, and some checks cannot

Running every check in one unordered pool is fastest. Two things break it. A resource-heavy check that starts its own
workers starves the timing margins of the checks beside it. Two checks that share a file (one writes it, one reads it)
race, and the result depends on scheduling. Expressing "run this one alone" and "run this after those" must not mean a
long hand-kept list on every check.

### Types cannot follow every check's output, and tools print what they like

TypeScript does not reliably carry each check's own output format into its own policy when many checks of different
formats sit in one record. A tool's JSON may also be missing a field that a policy reads, which surfaces as a `TypeError`
deep inside the policy.

## Decision

The full rules are in [execution.md](../execution.md) and [architecture.md](../architecture.md).

### Strict phases

`runRepoContract` runs three phases in order: `runChecks`, `buildEvidence`, `runPolicies`. No policy is invoked until
every check has finished and its evidence is one immutable object. Every configured check's policy is invoked once,
whatever state its process ended in. `CheckEvidence.status` says why it ended and is not a judgment. The package does
not decide that a timeout is a failure. A policy that tests the exit code treats it as one, since `exitCode` is `null`.

### A verdict is plain data with a reason

A policy returns `{ outcome: "pass" | "fail" | "warn", rationale }`. `warn` surfaces a condition without failing the run.
The `rationale` is required for every outcome and must carry specific detail. A returned value that is not that shape, or
a rationale that matches a known vague phrase such as "see output above", is treated as a thrown policy error. Evidence
and verdict stay two objects, and the caller reads both.

### Two scheduling primitives and an ordered config

`dependsOn` orders execution against a named check's evidence. `isolated` is a barrier at the check's own declared
position. Declaration order in the `checks` object is the topological order, so a `dependsOn` that names a later check is
a configuration error and a cycle cannot exist. A race between two checks is fixed with an ordering edge, never a retry.

### Output stays `unknown`, and a schema is opt-in

A parsed output value is `unknown` for every format. A check may supply a Standard Schema. It validates and may reshape
the parsed value at run time, and a failure is reported as data.

### Reporting is an input

`onEvidence` and `onVerdict` receive each result as it becomes final. They cannot change a run.

## Consequences

- A policy reads a sibling's evidence with no race, by construction. A reviewer can read one policy and know what it
  judges.
- No API streams policy results while checks are still running. The run's real time is in the processes. The policy phase
  is in-process code with no I/O.
- A policy author writes a rationale for every outcome, including a pass. That is more writing, and it is what lets a
  person or an agent act on the verdict without rerunning the command.
- A fixed list of vague phrases catches the common deferrals and cannot judge specificity. Length is not a proxy for it.
- A policy that reads `result.output.value` must narrow or cast it, or supply a schema. The per-id keys of
  `evidence.checks` and `verdict.checks` stay typed, so a mistyped check id is a compile error.
- Reordering the `checks` object can change what a check waits for. Moving one earlier or later is not cosmetic. This
  repository's config needed reordering to meet the rule.
- A dependent check that follows a slow dependency costs the dependency's time on its critical path. That is the price of
  ordering by data.
- A partial run that requests only a reader of a build sees what is on disk, not a fresh build. A caller that needs a
  fresh build declares `dependsOn: ["build"]` on that reader.
- A schema whose `validate()` throws is a defect in the schema. Config validation cannot find it without calling
  `validate`, so it rejects the run later, with its own error.

## Alternatives considered

- **Judge each check as soon as its process ends.** It would show results sooner. It would either forbid policies that read
  siblings or let them read evidence that is not final. To get early visibility, use the reporting hooks:

  ```ts
  await runRepoContract(config, {
    onEvidence: (id, evidence) => console.log(id, evidence.status),
    onVerdict: (id, result) => console.log(id, result.outcome),
  })
  ```

  To judge one check by itself, call `runRepoContract(config, { checks: ["lint"] })`. A partial run holds the requested
  checks and their `dependsOn`.

- **Fail every status other than "completed" without calling the policy.** It is an opinion about acceptability. To get it,
  write it in a policy:

  ```ts
  policy: ({ result }) =>
    result.status === "completed" && result.exitCode === 0
      ? { outcome: "pass", rationale: "The command exited 0." }
      : {
          outcome: "fail",
          rationale: `The command ended as ${result.status}, exit ${String(result.exitCode)}.`,
        }
  ```

- **One combined object for evidence and result.** A consumer may want the raw evidence for trend analysis whatever a run's
  thresholds were. `serializeRun` returns both documents, and a caller may merge them.
- **A `passed: boolean` beside the outcome.** A boolean that must read `true` next to an outcome that is not `"pass"` is more
  confusing than none. Read `verdict.passed`, or compare `outcome` with `"fail"`.
- **A bare boolean or string verdict.** It cannot carry a reason on a pass. To say less, return a short specific rationale.
  There is no way to return nothing.
- **A minimum length on a rationale.** Length does not measure specificity, and a short rationale such as `exit code 0` can be
  right. There is no setting for it.
- **Fail the check outright when a rationale is vague.** It would need a second mechanism for the same problem, an invalid
  `PolicyResult`. The thrown-policy path already exists. There is no setting.
- **A JSON Schema pattern on `rationale` instead of the run-time check.** It would matter only to a consumer that validates a
  verdict against the schema. The run-time check blocks the value as it is produced.
- **Per-check typing of the output through generics.** Tried with `const` type parameters and other inference techniques,
  and none fixed it. Use a schema for run-time shape and cast the value for the type:

  ```ts
  import { z } from "zod"
  const Report = z.object({ errors: z.number() })
  // output: { format: "json", schema: Report }
  // policy: ({ result }) => { const { errors } = result.output.value as z.infer<typeof Report> }
  ```

- **Reject a throwing schema at config time.** `validate` is only a function reference then. A config check cannot know it will
  throw without calling it, and config validation never calls it.
- **Convert a schema to JSON Schema (`StandardJSONSchemaV1`).** Nothing in the pipeline reads a JSON Schema derived from a
  check's output schema. Convert it in your own policy or script with your schema library.
- **Layer-by-layer scheduling.** It would hold a dependent behind an unrelated slow check in its layer. Use `dependsOn`,
  which the reactive scheduler honours as soon as the named check finishes. There is no layer option.
- **A named exclusive group, or a `phase`, `order` or `isWriteCheck` field.** One use exists today, and declaration order
  already holds the information. Declare the writers first, one `isolated: true` check after them, then the readers.
- **Skip a dependent when its dependency's policy failed.** That ties whether a process starts to whether it passed. A
  dependent that cares reads `ctx.dependencies` and decides in its own command or policy.
- **Make `isolated` add every earlier check to `ctx.dependencies` and to a partial run.** It would add irrelevant evidence to
  every later check and pull in the whole suite for one reader. Name the build as a `dependsOn` on the readers that need it.
- **Retry a check or a run to hide a race.** A retry runs after the first attempt's write has landed, so it passes while the
  defect stays. Add a `dependsOn` edge instead. To retry anyway, wrap the command in your own script.
- **Make the writing check read-only,** with a separate explicit sync command. It also closes a race, and it is a larger
  change than an edge.
- **A built-in logger, or an event or plugin system.** The package would choose where to write, or add a second extension
  model for two moments in a run. To keep a log, use the helpers built on the hooks:

  ```ts
  import { createEvidenceLogHandler, createVerdictLogHandler } from "repo-contract/helpers"
  ```

- **A hook that can veto or change a result.** That is the job of a policy, the one place that explains itself.
