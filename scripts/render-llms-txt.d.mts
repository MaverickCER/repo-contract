/** The text of each `## ` heading in a Markdown text, outside fenced code. */
export declare function listSectionHeadings(markdown: string): string[]
/** The llms.txt text for a site description and the Guide's section headings. */
export declare function renderLlmsTxt(input: {
  title: string
  description: string
  headings: readonly string[]
}): string
/** Writes `docs/llms.txt`, or with `check` says whether it is current. */
export declare function writeLlmsTxt(options: { root: string; check?: boolean }): { stale: boolean }
