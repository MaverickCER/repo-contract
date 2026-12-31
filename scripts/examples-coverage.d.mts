/** The workspaces of `examples/package.json` that no example command reaches, directly or through a `file:` link (see examples-coverage.mjs). */
export function listUnrunWorkspaces(
  examplesRoot: string,
  runWorkspaces: readonly string[],
): string[]
