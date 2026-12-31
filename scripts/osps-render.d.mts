export const STATUSES: Readonly<Record<"checked" | "partial" | "duty" | "retired", string>>
export interface OspsRow {
  readonly id: string
  readonly control: string
  readonly requirement: string
  readonly status: string
  readonly presets: readonly string[]
  readonly how: string
}
export interface OspsMap {
  readonly standard: string
  readonly level: number
  readonly source: string
  readonly commit: string
  readonly read: string
  readonly ids: readonly string[]
  readonly rows: readonly OspsRow[]
}
export function renderOsps(map: OspsMap): string
