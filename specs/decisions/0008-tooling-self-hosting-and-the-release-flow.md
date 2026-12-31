# ADR 8: the package validates itself with its own public API, installs its tools by package alone, and shares a standard with three sibling repositories through a bounded cycle

## Status

Accepted

## Context

A package that judges other repositories' quality should meet its own bar in the same way. That raises choices about tools,
test layout, local gates, releases and how the sibling repositories depend on each other.

### The package is its own first consumer

This repository's `repo-contract.config.ts` uses the real public API, with one check per verification category. The bar is
that a clean checkout satisfies the whole suite through `npm install` alone, with no separately installed system binary.
Each tool choice must meet that bar, and the choices that need a young or heavy tool must say what the risk is.

### Test categories and one coverage number

Unit, integration, property and end-to-end tests once ran as one invocation, with no way to run one category alone and
nothing to stop a test landing in the wrong category except naming convention. Once each category runs on its own,
"coverage" stops being one number from one run.

### A gate must be fast enough to keep on

Running the whole contract on every commit takes about 5 to 6 minutes and needs the network for some checks. A gate that
slow trains people to skip it. Running nothing until a push lets a broken commit into branch history, where the fix is an
interactive rebase.

### Versions, releases and the standard

A release process that asks contributors for an extra file per change adds friction. A published package that carries an
install script is flagged by supply-chain scanners. And four repositories form one toolkit:

| Package                           | npm name                | Role                                                               |
| --------------------------------- | ----------------------- | ------------------------------------------------------------------ |
| `repo-contract`                   | `repo-contract`         | The mechanism: runs checks, assembles evidence, evaluates policy.  |
| `internal-package-contract` (IPC) | none (a git dependency) | The standard that every publishable package must keep satisfying.  |
| `env-cap`                         | `@maverickcer/env-cap`  | A package governed by the standard: configuration as a capability. |
| `data-cap`                        | `data-cap`              | A package governed by the standard: data as a capability.          |

IPC depends on repo-contract, because every IPC check is a repo-contract check. repo-contract depends on IPC for its own
self-contract, its shared release and Pages workflows and its API-contract engine. That is a cycle, and a pin bump in one
can start a release in the other. Package names are also uneven: `env-cap` is scoped, and `repo-contract` and `data-cap` are
not.

## Decision

The rules are in [tooling.md](../tooling.md).

### Self-hosting with tools that install by package

The checks use tools that install with npm:

- `crap4ts` for complexity and risk, chosen after a spike against hand-counted fixtures;
- `secretlint` for secrets;
- `pa11y` for accessibility of the docs page;
- TypeDoc for the API reference, through IPC.

The CRAP gate reads two numbers that this repository owns, the CRAP score and a raw complexity
ceiling. A contributor who changes a tool re-verifies the property that motivated the choice.

### Independent test categories, and coverage as a union

Each category owns its directory and its own runner config. A static check keeps every test file in exactly one category.
Coverage is the union of the locations that any contributing category ran. Percentages are never summed or averaged. A
category that runs bundled output does not contribute. One place enforces thresholds.

### Local gates are fast subsets, and CI is the authority

Three git hooks run: `commit-msg` lints the message, `pre-commit` runs a fast offline subset of the checks, and `pre-push`
runs the full contract. `npm run setup` installs them. The published package has no install script.

### Commits and releases

Conventional Commits are the commit convention, enforced locally and in CI. Changesets, through a shared workflow in IPC,
makes the version bump and the changelog, and a person merges the release pull request. A check fails a pull request whose
declared bump is lower than its API change requires.

### Architectural change leaves a trace

A branch that changes the engine (`src/execution/`, `src/policy/`, `src/affected/`, `src/metrics/`) must touch the ADR
folder or cite an ADR that exists.

### A bounded cycle with a fixed order

IPC resolves the published repo-contract through a tilde range. repo-contract resolves IPC from a git release tag and runs
its self-contract against its own freshly built `dist/`. A breaking change goes in order: publish repo-contract, release IPC,
re-pin repo-contract. A pin bump is a `chore` with no changeset and starts no release. Releases go in waves. A person merges
every release pull request. Names stay as published.

## Consequences

- The package gets the same scrutiny as a consumer, and its own use shows where its API is awkward.
- A young single-maintainer complexity tool is an accepted risk. A fallback tool and a hand-written design are documented.
- `puppeteer` downloads its own Chromium at install, which adds weight that the other tools avoid. It found a real contrast
  failure that markup analysis would have missed.
- A contributor runs `npm install` and then `npm run setup` in a fresh clone. Setup writes two local git settings
  (`core.hooksPath` and `commit.template`), documented and reversible.
- Every commit runs about 15 to 20 seconds of checks. Every push runs the full suite. The pre-commit list is a strict subset
  of the contract, so it can only fail sooner and cannot be more permissive at the gate that matters. Tests run on push and
  in CI.
- The hooks are local, and Git can skip them. CI stays the authoritative gate.
- A check cannot see a behaviour change with an unchanged type signature. Human review does.
- A new `src/execution/` change needs an ADR edit or a citation, which keeps the tradeoffs current.
- IPC's tilde range makes a repo-contract minor an explicit step. A caret range could take an Experimental surface that
  broke in a minor. The wave rules stop a pin bump from starting a release loop.
- The inconsistency in names costs a sentence of documentation. A rename would cost every user something.
- A reader evaluating the toolkit has one page that says how the four relate, and a [glossary](../glossary.md) that fixes
  each shared word.

## Alternatives considered

- **A single shared multi-project test configuration.** It makes each boundary implicit in one file. Keep separate configs.
  A repository that prefers one file can use a Vitest workspace and keep this repository's boundary check as a model.
- **Sum or average coverage across categories.** It is not a coherent measure, and a location counted twice would inflate it.
  There is no setting.
- **Trust glob includes with no guard.** It is the filename convention and discipline that the boundary check replaces.
- **A Go-binary secret scanner, or a hand-written complexity analyser.** The first fails the installation bar, not on detection
  quality. The second was designed in full and not built once a verified tool existed. To use a binary scanner, wrap it:

  ```ts
  {
    run: ["gitleaks", "detect", "--no-banner"]
  }
  ```

- **A static-only accessibility tool.** It cannot compute rendered colours, and the real defect was a rendered contrast
  failure.
- **Keep the whole contract on pre-commit,** or on pre-push only. The first is slow and network-bound. The second lets a
  broken commit into history. To run it all on every commit anyway, call `npm run contract` from your own `pre-commit`
  hook.
- **A read-only pre-commit.** `format` and `lint` are writers by design. Running them in a check-only mode would duplicate
  their invocation contract. Re-staging their fixes to already-staged files costs less.
- **`husky` for hooks, or a `prepare` script.** `husky` adds a devDependency and an install step. A `prepare` entry in the
  published `package.json` reads as an install script to every supply-chain scanner. A repository that wants `husky` can
  point a hook at `npm run precommit`.
- **Strip dev-only scripts from the tarball at pack time.** It keeps a fragile mutate-then-restore step in the release path
  for no gain over not having the script.
- **semantic-release, or release-please, in place of Changesets.** semantic-release publishes on every merge in one job with
  credentials in scope. The shared workflow keeps a credential-free build job before the publish job and a person at the
  release pull request. Releasing here matches data-cap and env-cap instead of a third mechanism.
- **Make `api-contract` advisory.** The point of tying versions to commits and changesets is a bump that a check enforces.
- **Publish IPC to npm.** It would make the standard a public product with a compatibility promise before it has settled,
  and it would not remove the cycle. IPC stays a git dependency.
- **Fold IPC into repo-contract.** repo-contract has no opinion on what a publishable package must satisfy. The standard
  changes on a different cadence. To build your own standard, publish a package of contracts that composes presets and tiers.
- **Vendor IPC's checks into repo-contract.** That is the forked standard that the decision exists to prevent: two copies of
  one check drift.
- **Rename to one scope.** A rename is a new package plus a deprecation for every user. A new package picks a scope on its
  merits.
