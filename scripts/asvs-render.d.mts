import type { AsvsMap } from "./asvs-guard.mjs"

/** The README block opens with this line. */
export declare const START: string
/** The README block closes with this line. */
export declare const END: string
/** The heading a README gets its block under when it has none. */
export declare const HEADING: string
/** The public line, shown only while every Level 1 row passes. */
export declare const LINE: string

/** The text of the generated map file. */
export declare function renderMap(map: AsvsMap): string
/** The text of the generated list of the requirements the app meets itself. */
export declare function renderHostList(map: AsvsMap): string
/** The README block, markers included. */
export declare function renderBlock(map: AsvsMap, passes?: boolean): string
/** The README text with the block in place. */
export declare function renderReadme(readme: string, block: string): string
/** The README text without the block. */
export declare function stripBlock(readme: string): string
/** The controls module text: one evidence control per row that applies and is met or partly met. */
export declare function renderControls(map: AsvsMap): string
/** Renders both files; the README block is absent while a Level 1 row fails. */
export declare function renderAll(options: { root: string; map?: string; write?: boolean }): {
  problems: string[]
  stale: string[]
}
