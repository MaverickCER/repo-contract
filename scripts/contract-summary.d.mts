/** Where a capped step summary says the whole summary is (see contract-summary.mjs). */
export const FULL_TEXT_AT: string

/** Writes the full contract summary file and the capped step summary (see contract-summary.mjs). */
export function writeContractSummary(input: {
  readonly evidence: unknown
  readonly verdict: unknown
  readonly root: string
  readonly stepSummary: string | undefined
  readonly render: (
    verdict: never,
    evidence: never,
    options: { readonly maxBytes?: number; readonly fullTextAt?: string },
  ) => string
  readonly onProblem: (message: string) => void
}): Promise<void>
