export const EDITORCONFIG_SCAN_USAGE: string
export function scanEditorconfig(input: {
  args: readonly string[]
  cp: { execFileSync: (...args: never[]) => unknown }
  cwd: string
  stdout: (text: string) => void
}): void
