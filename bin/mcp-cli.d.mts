export const MODERN_VERSIONS: readonly string[]
export const LEGACY_VERSIONS: readonly string[]
export const ERRORS: {
  readonly parse: number
  readonly invalidRequest: number
  readonly methodNotFound: number
  readonly invalidParams: number
  readonly internal: number
  readonly unsupportedVersion: number
}
export const MCP_USAGE: string
export const DEFAULT_RUN_MINUTES: number
export const RUN_OUTPUT_FOLDER: string
/** Where one contract run writes its JSON: its own file, so two calls at once never share one. */
export function getRunOutput(runId: string): string
export const MAX_LINE_CHARS: number
export interface McpTool {
  readonly name: string
  readonly title: string
  readonly description: string
  readonly inputSchema: {
    readonly type: "object"
    readonly properties: Readonly<Record<string, unknown>>
    readonly required?: readonly string[]
    readonly additionalProperties: false
  }
  readonly annotations: Readonly<Record<string, boolean>>
}
export const TOOLS: readonly McpTool[]
export type ParsedMcpArgs =
  | { kind: "help" }
  | { kind: "version" }
  | { kind: "error"; message: string }
  | { kind: "run"; cwd?: string }
export function parseMcpArgs(argv: readonly string[]): ParsedMcpArgs
export interface ExecResult {
  exitCode: number | null
  timedOut: boolean
  stdout: string
  stderr: string
}
export interface ToolContext {
  exec(
    program: string,
    args: readonly string[],
    options: { cwd: string; timeoutMs: number; shell: boolean; signal: AbortSignal },
  ): Promise<ExecResult>
  readFile(file: string): Promise<string | undefined>
  removeFile(file: string): Promise<void>
  mkdir(dir: string): Promise<void>
  cwd: string
  windows: boolean
  self: { execPath: string; cli: string }
  signal: AbortSignal
  /** Names this call's run output; a random id by default. */
  createRunId?: () => string
}
export type ToolCommand =
  | {
      ok: true
      program: string
      args: string[]
      shell: boolean | "windows"
      timeoutMs: number
      output?: string
    }
  | { ok: false; message: string }
export function commandFor(
  name: string,
  args: Record<string, unknown>,
  self: { execPath: string; cli: string },
  runId?: string,
): ToolCommand
export function summarizeRun(
  run: unknown,
): { passed: boolean; checks: Record<string, unknown>[] } | undefined
export interface ToolResult {
  content: { type: "text"; text: string }[]
  structuredContent?: unknown
  isError: boolean
}
export function callTool(
  name: string,
  args: Record<string, unknown>,
  context: ToolContext,
): Promise<ToolResult>
/** The input `runMcp` reads; the entry point passes it, and tests pass fakes. */
export interface McpInput {
  argv: readonly string[]
  cwd: string
  version: string
  openLines(): AsyncIterable<string>
  stdout(text: string): void
  stderr(text: string): void
  checkDirectory?(dir: string): Promise<string | undefined>
  tools: Omit<ToolContext, "cwd" | "signal">
}
export function runMcp(input: Record<string, unknown>): Promise<number>
