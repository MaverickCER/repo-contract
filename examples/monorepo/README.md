# Monorepo: one contract per workspace

This example runs one `repo-contract` per workspace of an npm, pnpm or Yarn monorepo, runs only
the workspaces a change reaches, and prints one combined summary.

```text
packages/core   <- packages/ui   <- apps/web
```

`readWorkspaces` reads the layout from the files you give it: the root `package.json`,
`pnpm-workspace.yaml` for pnpm, and every workspace `package.json`. It is pure, so the example
lists and reads the files itself, from the demo monorepo in `repo/`. The package manager is told by `pnpm-workspace.yaml`, the
`packageManager` field, or a lock file, in that order, and npm is the default.

`getAffectedWorkspaces` takes the changed files. A change in `packages/core` reaches `packages/ui`
and `apps/web`, which depend on it, directly or through another workspace. A changed file outside
every workspace, such as a lock file, runs them all.

`runWorkspaceContracts` runs the contracts one after another in directory order. A workspace whose
contract throws is recorded as failed and the rest run. The summary for the change in
`run.ts`:

```text
[PASS] @mono/web
[PASS] @mono/core
[PASS] @mono/ui
3 of 3 workspaces passed; 0 skipped.
```

Run it from this directory with `npm install && npm run walkthrough`.

## Other package managers

The same code runs a pnpm repository: add `pnpm-workspace.yaml` with a `packages:` list and drop
the `workspaces` field. For Yarn, keep `workspaces` as an array or as `{ "packages": [...] }`.
