# Layered organizational governance

A minimal, runnable example of `repo-contract` as the enforcement layer beneath an
organizational standard and a project boilerplate.

The point it demonstrates: **a repository should not reinvent its engineering
standards.** An organization, team, or individual developer defines a standard once
per project type. Every project of that type inherits it, and is free to add
its own requirements.

## The organizational model

Engineering standards should generally be established at the organization, team,
project-type, or individual-practice level, not independently reinvented by every
repository. An organization typically maintains several standards, one per project
type:

```text
Organization
    |
    +-- Server contract      -----> service A, service B, service C
    +-- Package contract     -----> package A, package B
    +-- Frontend contract    -----> app A, app B
    +-- TanStack contract    -----> app C, app D
```

Each project consumes the standard for its type and may extend it locally. The
baseline is inherited, never copied.

## The layers

`internal-boilerplate-contract` here is the **contract that defines the standard the
boilerplate implements**, not "the boilerplate's contract."

| Layer                                                                      | Owns                                           | Answers                                                  |
| -------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------- |
| [`repo-contract`](../README.md)                                            | execution, evidence, and policy mechanism      | _How_ is a requirement evaluated into a verdict?         |
| [`internal-boilerplate-contract`](internal-boilerplate-contract/README.md) | the organization's standard for a project type | _What_ must a project of this type continuously satisfy? |
| [`boilerplate`](boilerplate/README.md)                                     | the starting state of a new project            | _How_ does a project of this type start?                 |
| a real project                                                             | project-specific checks and implementation     | _What_ else does this one repository require?            |

Boilerplate and shared contracts are complementary. Boilerplate establishes
conventions at creation time. The shared contract enforces durable requirements as
the project evolves, including on projects created from an older boilerplate
version. See
[Review-driven contract growth](../specs/exceptions.md#review-driven-contract-growth).

## What each package here shows

```text
boilerplate
    |
    |  devDependency: internal-boilerplate-contract   (its ONLY direct dependency)
    v
internal-boilerplate-contract
    |
    |  dependency: repo-contract + prettier + typescript + eslint + ...
    v
repo-contract
```

- **[`internal-boilerplate-contract/`](internal-boilerplate-contract/README.md)**
  - `contract.ts`: three read-only checks: `Format`, `Types`, `Lint`.
  - `bin/contract.mjs`: a runnable entry point, so the consumer's `package.json`
    only needs `"scripts": { "contract": "internal-boilerplate-contract" }`.
  - `eslint.config.ts`, `prettier.config.ts`, `tsconfig.json`: baselines exported
    via the `./eslint`, `./prettier`, `./tsconfig` subpaths.
  - `.github/workflows/contract.yml`: a reusable workflow (`on: workflow_call`).
- **[`boilerplate/`](boilerplate/README.md)**
  - `src/index.ts`: one `console.log`. The example is about wiring, not code.
  - `eslint.config.ts`, `prettier.config.ts`, `tsconfig.json`: each extends the
    exported baseline in one line, then adds only project-specific pieces.
  - `.github/workflows/contract.yml`: a thin caller that references the reusable
    workflow.

## Two deeper walkthroughs

`internal-boilerplate-contract` + `boilerplate` above show the wiring. These two
packages each pick up one thing an organization does _after_ the wiring is in
place. Each has its own `README.md` and a runnable `npm run walkthrough`.

- **[`day-one-walkthrough/`](day-one-walkthrough/README.md)**: rolling out a **new** shared
  requirement across every repository at once. It arrives as a dated `warn` → `fail`
  instead of an immediate red build. The `exampleAdoptionPolicy` wrapper it defines is
  ordinary policy code you could keep in your own shared contract, not a
  `repo-contract` feature.
- **[`exceptions-walkthrough/`](exceptions-walkthrough/README.md)**: _Advanced._
  A governed, justified waiver for one specific finding, without weakening the check
  for everything else. It is built on `repo-contract/helpers` (`loadExceptionRegistry`,
  `reconcileExceptions`, `evaluateExceptionRecord`, `resolveExceptionPolicy`,
  `hashRequirementFields`).

- **[`affected-scope/`](affected-scope/README.md)**: run only what a pull request can affect.
  A real git repository is built and a function is changed. The `repo-contract affected`
  commands then show:
  - which tests it reaches (and why);
  - which files mutation testing must cover;
  - how that work splits across CI jobs;
  - when repo-contract widens to everything;
  - what `doctor` flags.

  `npm run walkthrough` fails if the affected set, the shard split, the widening or the
  `doctor` verdict differs from its README.

- **[`monorepo/`](monorepo/README.md)**: one contract per workspace, only the workspaces a change reaches, and one
  summary. `npm run walkthrough` fails if the summary differs from its README.

## How execution context works

```text
consumer repository
        |
        |  npm run contract
        v
internal-boilerplate-contract/bin/contract.mjs
        |
        |  loads its own contract.ts   (the contract DEFINITION comes from the package)
        v
runRepoContract(config)                (no cwd override)
        |
        v
process.cwd()  ==  consumer repository (the EXECUTION CONTEXT comes from the consumer)
```

The package owns the contract definition. The consumer owns the execution context.
That is what lets one published standard govern many repositories without any of
them vendoring the checks.

## Running it

Requires Node >= 24. The exported configs are TypeScript, and Prettier loads a
`.ts` config only on a Node with native type stripping.

```sh
# 1. Build repo-contract once (CONTRIBUTING already has you do this).
npm install

# 2. Wire the example workspace.
cd examples
npm install

# 3. Run the organization's contract against the boilerplate.
npm run contract -w boilerplate
```

All three checks (`Format`, `Types`, `Lint`) run against `boilerplate/` and pass.

This is a self-contained example workspace. It is **not** part of the
`repo-contract` package or its own `npm run contract`, and nothing here is published.
CI's `examples` job installs it and runs each example's main command
(`scripts/run-examples.mjs`), checking the exit code and the output lines shown.
Follow-up steps a README describes, such as fixing a file and rerunning, are not run.

The `file:` dependencies point back at this repository so the dependency
relationships are visible in source. In a real organization, `internal-boilerplate-contract`
is published to an internal registry (or linked as a workspace). A new project then
depends on that one package and receives `repo-contract` plus every executor
transitively. That is why the executors are regular `dependencies` of the
contract package.

## Design principle

```text
Define once
     |
     v
Organizational contract  (shared config + shared checks + shared tooling + shared CI)
     |
     v
Organizational boilerplate
     |
     +----------+----------+
     v          v          v
  project    project    project
```

`repo-contract` remains the generic contract execution and evidence layer. It does
not define or own an organization's standards. `internal-boilerplate-contract` is
the opinionated layer, and it lives here as an example, not in `repo-contract`
itself.

## See also

- [Review-driven contract growth](../specs/exceptions.md#review-driven-contract-growth)
- [The `repo-contract` README](../README.md)
- [`demo/`](demo/README.md): a smaller, unrelated example. It is the tiny, real contract behind the main
  README's opening demo (three published presets, one deliberately imperfect file, real
  pass/fail/warn output).
- [`release-gate/`](release-gate/README.md): one policy that reads the evidence of several checks to decide
  whether a release is permitted, and names the check that blocks it.
