export interface PresetScanEntry {
  readonly arity: number
  readonly load: () => Promise<{ usage: string; scan: (input: Record<string, unknown>) => void }>
}
export const PRESET_SCANS: Readonly<Record<string, PresetScanEntry>>
export function runPresetScan(input: {
  name: string
  usage: string
  arity: number
  scan: (input: Record<string, unknown>) => void
  argv: readonly string[]
  version: string
  cp: { execFileSync: (...args: never[]) => unknown; spawnSync: (...args: never[]) => unknown }
  processEnv: Record<string, string | undefined>
  cwd: string
  stdout: (text: string) => void
  stderr: (text: string) => void
}): number
