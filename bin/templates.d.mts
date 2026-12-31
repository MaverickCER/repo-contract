import type { PresetName } from "./preset-catalog.d.mts"

export declare const CONTRACT_RUNNER_TEMPLATE: string

/** The generated config's `spawn` import and `env` entry, which bin/repo-contract.mjs holds. */
export interface GeneratedConfigLines {
  readonly spawnImport: string
  readonly envEntry: string
}

export declare function buildConfigTemplate(
  detectedPresets: readonly PresetName[],
  lines: GeneratedConfigLines,
): string

export declare function buildTierConfigTemplate(
  tier: "basic" | "app" | "library" | "strict",
  lines: GeneratedConfigLines,
): string

export declare function spreadTierOf(
  text: string,
): "basic" | "app" | "library" | "strict" | undefined

export declare function tierInitHeadline(
  requested: "basic" | "app" | "library" | "strict",
  keptText: string | undefined,
): { lines: string[]; tier: "basic" | "app" | "library" | "strict" | undefined }

export declare const TOOL_CONFIGS: readonly {
  readonly preset: string
  readonly file: string
  readonly alternates: readonly string[]
  readonly content: string
}[]

export declare function buildGithubWorkflow(
  manager: "npm" | "pnpm" | "yarn",
  runCommand: string,
): string

/** Where `init --agents` points agents for the run: a local report file, not committed. */
export declare const AGENTS_REPORT: string

/** Builds AGENTS.md: how an agent runs the contract and reads its verdict. */
export declare function buildAgentsFile(runCommand: string): string
