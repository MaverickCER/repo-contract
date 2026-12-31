export declare const TARGETS: readonly {
  readonly name: string
  readonly sourceFile: string
  readonly type: string
  readonly outputFile: string
  readonly id: string
  readonly version: number
  readonly title: string
  readonly description: string
}[]
/** The JSON Schema 2020-12 meta-schema URI. */
export declare const DRAFT_2020_12: string
/** The JSON Schema 2020-12 copy of a generated draft-07 schema, and the path it is written to. */
export declare function draft202012Copy(
  target: (typeof TARGETS)[number],
  schema: Record<string, unknown>,
): { file: string; schema: Record<string, unknown> }
/** The copy of a schema pinned to its document `version`, and the path it is written to. */
export declare function createVersionedCopy(
  target: (typeof TARGETS)[number],
  schema: Record<string, unknown>,
): { file: string; schema: Record<string, unknown> }
