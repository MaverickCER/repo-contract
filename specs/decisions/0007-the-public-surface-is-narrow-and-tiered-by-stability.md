# ADR 7: the public surface is narrow and tiered by stability, and the command line scaffolds and reports but does not run checks

## Status

Accepted

## Context

How much should a package expose before it has been through a real feedback cycle? Three questions share that shape.

### Ready-made checks versus a small core

The package never decides what good code is. A repository's config does. Every adopter still hand-writes the same
boilerplate for common tools: a linter, a formatter, a type checker, a dependency audit. This repository already had
well-tested internal examples of that boilerplate. Publishing them gives adopters a head start. It also commits the
package to behaviour that has not been tuned by real use.

### A command line versus a library

Onboarding with a library alone needs two hand-written files and a `package.json` edit before any value shows. Comparable
tools offer one command. A command that runs checks would need its own way to load a TypeScript config and to supply
`spawn` and `env`. The library entry points must stay free of ambient capability
([ADR 4](0004-no-package-owned-ambient-capabilities.md)).

### Named bars versus an owner's conventions

A stranger who adopts repo-contract without internal-package-contract (IPC) has no named bar to start from. IPC holds the
fullest set of checks, and it mixes general rules with the owner's vendors, conventions and plumbing. A rule that only one
owner wants must not become a default for everyone.

### How firm each promise is

After 1.0, a caret range accepts any 1.x. A surface with no compatibility promise that the whole toolkit builds on would
mislead.

## Decision

The rules are in [surface.md](../surface.md).

### Three stability tiers of surface

Stable: the root entry point and `repo-contract/helpers`. Private: the engine internals (`src/execution/`, `src/parsing/`,
`src/policy/` and the lower-level pieces of `src/config/`), and this repository's own tool selection. Experimental: `repo-contract/presets`, `tiers`, `config`,
`affected` and `metrics`, and the detection table and output of `init`. A change to an Experimental surface can break in a
minor or patch release. The exceptions system is built on `helpers`, which has taken additive changes only, so it is
Stable. Presets are still being tuned, so they are Experimental. Consumers that cannot accept a changed preset pin a tilde
range.

### Presets encode how to run a tool, never what good is

A preset is spreadable and overridable in every field. An option that changes execution appears in the command line. One
purpose-built module wraps each tool. Every spawned command has a reviewed record. `createAiReviewCheck()` takes its agent command
from the consumer, parses scored JSON in three steps with a warning fallback, and keeps credentials in `env`.

### A command line that scaffolds and reports

`bin/repo-contract.mjs` ships `init`, `affected`, `merge-mutation`, `metrics`, `doctor`, `cache`, `quick-start`, `explain`,
`except`, `exceptions`, `mutation`, `npm-script`, `security-network` and `suppression-governance`. It runs no check and
evaluates no policy. A hand-written contract and a generated one are equally first-class, and `init` is never a prerequisite.
Commands follow command-line conventions: data on stdout, diagnostics on stderr, exit `0`, `1` or `2`, no prompts.

### Four tiers of checks, each a general rule

`basic`, `app`, `library` and `strict` each add checks to the tier before. A tier holds rules that apply to every
codebase of its kind. There is no `fleet` tier: IPC hardens `createStrictTier()` with its own rules. A check turned off stays in
the run as a pass that names the override, and `explainTier` lists every loosened setting. Checks that are named in a tier
and not yet built are listed by `getPlannedChecks`.

## Consequences

- An adopter goes from hand-writing every check to importing a few presets, with the same spread-and-override model.
- This repository's own contract runs the same published presets, which closes the gap between the package that validates
  itself and the package another repository would install.
- The Experimental surfaces carry no backward-compatibility gate of their own. The label is the mitigation for now. The
  compatibility gate covers the root entry point.
- A published preset that breaks a consumer in a patch is not a semver violation while Experimental. A consumer pins a
  tilde range.
- A change to a Stable surface is a major release from 1.0 on. The helpers vocabulary may grow in a minor.
- The command line is a surface to maintain and test. Each command is a file with injected capabilities, so unit tests
  start no process.
- `init` writes `.mts`, a file extension chosen so it is ESM whatever the consumer's `package.json` says. It does not edit
  the project-wide module type.
- A stranger can adopt a named bar in one line and read in `explainTier` what they loosened.
- A planned check that joins a tier fails some repositories that passed before. It can land in a minor while the package is
  `0.x`, and its changeset says so.
- `createAiReviewCheck()` cannot prove a model's judgment. Its evidence holds the full prompt and the agent's output, so a credential
  that the agent prints reaches the evidence. Redaction covers the reasons only.
- A tier reads `package.json` in the working directory. A check with its own `cwd` in a workspace is judged by the root
  manifest.

## Alternatives considered

- **No presets: every check hand-written.** It keeps the surface minimal and makes every adopter re-derive the same
  boilerplate. To go without, use `createCommandCheck({ id, run })` and write your own policy.
- **Publish the internal check definitions as they are.** Most call this repository's own wrapper scripts, which a consumer
  does not have, and carry repository-specific assumptions. They were generalised first.
- **One generic `run` and `policy` factory by tool name.** Each tool's output and failure modes differ, so it would be too
  weak or would collect special cases. Spread a preset and override its fields:

  ```ts
  checks: { Lint: { ...createLintCheck(), timeoutMs: 120_000 } }
  ```

- **Make presets Stable, or keep `helpers` Experimental and pin consumers to exact versions.** Presets are still being tuned.
  An Experimental `helpers` leaves the most-used surface with no promise and pushes the burden onto every consumer.
- **No command line at all.** Setup friction. The one command, `init`, closes it. To skip it, write
  `repo-contract.config.mts` and `scripts/contract.mjs` by hand.
- **A command line that runs checks, or a general `run`, `ci`, `explain` and `doctor` set.** It reopens config loading, and
  it would contradict the consumer-owned execution rule. A parallel `explain` for checks would be a second source of truth
  beside each check's `rationale` and doc comments. Run checks with `npm run contract`.
- **A separate `create-repo-contract` package or a `repo-contract-init` binary.** A second package to version and keep in step
  for no gain over one `bin` entry.
- **Stack or monorepo detection, SARIF or other output adapters, or a table derived from metadata on every preset.** Each is
  larger than the onboarding problem. Detection stops at "is this devDependency present".
- **Write a CI workflow from `init`.** Pinned action SHAs go stale without a sync tool, and repo-contract has none.
- **A demonstration cross-check policy in every generated contract.** An example that is not grounded in the consumer's real
  state is `init` inventing a standard. The generated config carries a comment that points at GUIDE.md's example.
- **A `fleet` tier that holds IPC's checks.** It would encode one owner's vendors and policy in a package for strangers.
  Build your own standard on `createStrictTier()` and harden it with overrides:

  ```ts
  import { createStrictTier } from "repo-contract/tiers"
  const tier = createStrictTier({ Mutation: { minScore: 100 } })
  ```

- **Port all eight general IPC checks now.** It adds about 19.5 more hours of work and the tiers are Experimental, so they can
  join in a minor.
- **Demand a 100% mutation score in `strict`.** It makes a recorded exception for every equivalent mutant the price of entry.
  IPC keeps 100% for its own packages through an override.
- **Fail library-only checks on a private package.** A private app could then never run `strict`.
- **Drop a turned-off check from `checks`.** The skip would vanish from the verdict, and a `dependsOn` that names it would not
  resolve.
- **Default `agent` of `createAiReviewCheck()` to one vendor's CLI,** or fail on an unreadable reply by default, or parse with the
  runner's `output: { format: "json" }`. The first ties the preset to one vendor. The second lets a flaky model block merges on
  noise. The third cannot recover JSON wrapped in prose. Set your own `agent` and `fallback`:

  ```ts
  createAiReviewCheck({
    agent: ["my-agent", "{prompt}"],
    fallback: { findings: [/* an error finding */], summary: { score: 0 } },
  })
  ```

- **Keep the AI review as example code.** Every adopter re-derives the parser, and the copies drift.
