export type PathKind = "file" | "dir" | "link" | "other"
export interface MissingTool {
  readonly check: string
  readonly preset: string
  readonly dependency: string
}
export interface SetupFacts {
  readonly nodeVersion: string
  readonly minimumNode: string
  readonly kinds: Readonly<Record<string, PathKind | undefined>>
  readonly packageJson: string | undefined
  readonly config: string | undefined
  /** The runner's text, when it is a regular file; absent when it was not read. */
  readonly runner?: string | undefined
  readonly getTierChecks: ((tier: string) => readonly string[]) | undefined
  readonly toolsOf: (checks: readonly string[], manifest: object) => readonly MissingTool[]
}
export interface SetupFinding {
  readonly id: string
  readonly severity: "fail" | "warn" | "info"
  readonly message: string
  readonly hint: string
}
export const SETUP_PATHS: {
  readonly files: readonly string[]
  readonly directories: readonly string[]
}
export function diagnoseSetup(facts: SetupFacts): SetupFinding[]
export function gatherSetup(input: {
  readonly kindOf: (file: string) => Promise<PathKind | undefined>
  readonly readFile: (file: string) => Promise<string | undefined>
  readonly nodeVersion: string
  readonly minimumNode: string
  readonly getTierChecks: ((tier: string) => readonly string[]) | undefined
  readonly toolsOf: (checks: readonly string[], manifest: object) => readonly MissingTool[]
}): Promise<SetupFacts>
