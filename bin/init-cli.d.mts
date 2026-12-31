export const INIT_USAGE: string
export type ParsedInitArgs =
  | { kind: "help" }
  | { kind: "version" }
  | { kind: "error"; message: string }
  | {
      kind: "run"
      tier?: "basic" | "app" | "library" | "strict"
      install: boolean
      dryRun: boolean
      agents: boolean
      ci: "github" | "none"
      cwd?: string
    }
export function parseInitArgs(argv: readonly string[]): ParsedInitArgs
export interface InitOutcome {
  configCreated: boolean
  runnerCreated: boolean
  scriptStatus: "created" | "unchanged" | "conflict" | "tsx-missing"
  detected: readonly string[]
  skipped: readonly { preset: string; dependency: string | readonly string[] }[]
  flat: boolean
  headline: readonly string[]
  tier:
    | {
        name: string
        checks: readonly string[]
        missing: readonly { check: string; dependency: string }[]
      }
    | undefined
  rerun: string
  extraFiles: readonly { path: string; created: boolean }[]
  installed: readonly string[]
  manager: "npm" | "pnpm" | "yarn"
  runCommand: string
}
export declare const TIERS_GUIDE: string
/** Where GUIDE.md shows the AGENTS.md section, for a project that already has the file. */
export declare const AGENTS_GUIDE: string
export interface DryRunPlan {
  files: readonly { path: string; exists: boolean }[]
  scriptStatus: "created" | "unchanged" | "conflict" | "tsx-missing"
  install: { command: string; args: readonly string[] } | undefined
  manager: string
}
export function renderDryRunReport(plan: DryRunPlan): string
export function renderInitReport(outcome: InitOutcome): string
export function runInit(input: {
  argv: readonly string[]
  cwd: string
  version?: string
  capabilityLines: { spawnImport: string; envEntry: string }
  stdout: (text: string) => void
  stderr: (text: string) => void
  loadTiers: () => Promise<{ getTierChecks: (name: string) => readonly string[] }>
  run?: (command: string, args: readonly string[], cwd: string) => Promise<number>
}): Promise<number>
