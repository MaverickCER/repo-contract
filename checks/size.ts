import { createSizeCheck as sizePreset } from "../src/presets/size.js"
import { evaluateSizeBudgets } from "../src/presets/rules/size-budgets.js"
import type { SizeBudget } from "../src/presets/size.js"
import type { CheckDefinitionConfig, PolicyResult } from "../src/types.js"

// The one place the required gzip sizes live. The `createSizeCheck()` preset measures each entry with its
// chunks and matches every budget to its measurement by `file`. `npm run size` still prints the
// figures through scripts/check-size.mjs.
//
// These are regression tripwires. Nothing ships this package to a browser,
// so size matters only as a signal: an inlined runtime dependency blows past
// any sane budget. Each entry is measured with every chunk it imports, gzipped
// together, as an app's bundler ships it (scripts/size-bundle.mjs). Each budget
// sits well above that figure, so ordinary feature work stays under it and an
// inlined dependency or a duplicated module does not. Set a budget from the
// figure `npm run size` prints when a capability grows the bundle.
//
// CJS runs slightly larger than ESM for the same source, because
// of esbuild's interop wrappers (`__toCommonJS` and a getter per named
// export). Both formats share one budget sized for CJS.
export const SIZE_BUDGETS: readonly (SizeBudget & { readonly label: string })[] = [
  // Budgets only this package's compiled source: there are no runtime
  // `dependencies` at all (glob matching is src/helpers/glob-match.ts).
  // Every published `exports` entrypoint is budgeted in both formats, so a
  // regression in either file alone fails this check.
  { label: "index (esm)", file: "dist/index.js", maxGzipBytes: 28.5 * 1024 },
  { label: "index (cjs)", file: "dist/index.cjs", maxGzipBytes: 28.5 * 1024 },
  { label: "presets (esm)", file: "dist/presets.js", maxGzipBytes: 80 * 1024 },
  { label: "presets (cjs)", file: "dist/presets.cjs", maxGzipBytes: 80 * 1024 },
  { label: "helpers (esm)", file: "dist/helpers.js", maxGzipBytes: 29 * 1024 },
  { label: "helpers (cjs)", file: "dist/helpers.cjs", maxGzipBytes: 29 * 1024 },
  { label: "affected (esm)", file: "dist/affected.js", maxGzipBytes: 29 * 1024 },
  { label: "affected (cjs)", file: "dist/affected.cjs", maxGzipBytes: 29 * 1024 },
  { label: "metrics (esm)", file: "dist/metrics.js", maxGzipBytes: 6 * 1024 },
  { label: "metrics (cjs)", file: "dist/metrics.cjs", maxGzipBytes: 6 * 1024 },
  // tiers builds on every preset, so it ships most of presets' chunks.
  { label: "tiers (esm)", file: "dist/tiers.js", maxGzipBytes: 52 * 1024 },
  { label: "tiers (cjs)", file: "dist/tiers.cjs", maxGzipBytes: 52 * 1024 },
  // Each tool-config helper returns a plain object.
  { label: "config (esm)", file: "dist/config.js", maxGzipBytes: 4.5 * 1024 },
  { label: "config (cjs)", file: "dist/config.cjs", maxGzipBytes: 4.5 * 1024 },
  { label: "config/knip (esm)", file: "dist/config/knip.js", maxGzipBytes: 5 * 1024 },
  { label: "config/knip (cjs)", file: "dist/config/knip.cjs", maxGzipBytes: 5 * 1024 },
  { label: "config/stryker (esm)", file: "dist/config/stryker.js", maxGzipBytes: 2 * 1024 },
  { label: "config/stryker (cjs)", file: "dist/config/stryker.cjs", maxGzipBytes: 2 * 1024 },
  { label: "config/tsup (esm)", file: "dist/config/tsup.js", maxGzipBytes: 5 * 1024 },
  { label: "config/tsup (cjs)", file: "dist/config/tsup.cjs", maxGzipBytes: 5 * 1024 },
  { label: "config/typedoc (esm)", file: "dist/config/typedoc.js", maxGzipBytes: 5 * 1024 },
  { label: "config/typedoc (cjs)", file: "dist/config/typedoc.cjs", maxGzipBytes: 5 * 1024 },
  { label: "config/vitest (esm)", file: "dist/config/vitest.js", maxGzipBytes: 2 * 1024 },
  { label: "config/vitest (cjs)", file: "dist/config/vitest.cjs", maxGzipBytes: 2 * 1024 },
]

export interface SizeReportEntry {
  readonly label: string
  readonly file: string
  /** `null` when the entry point didn't exist at check time (e.g. `npm run build` wasn't run first). */
  readonly gzipBytes: number | null
  /** Unused by the verdict: only `SIZE_BUDGETS` decides. */
  readonly maxGzipBytes: number | null
}

export interface SizeReport {
  readonly generatedAt: string
  readonly entries: readonly SizeReportEntry[]
}

/**
 * Judges a measured report against this repository's budgets.
 * @param root0 - the policy input.
 * @param root0.evidence - the measured report: one entry per budgeted file.
 * @returns the pass/fail verdict.
 */
export function evaluateSizePolicy({ evidence }: { readonly evidence: SizeReport }): PolicyResult {
  return evaluateSizeBudgets(SIZE_BUDGETS, evidence.entries, "npm run build")
}

export const SIZE_CHECK: CheckDefinitionConfig = { ...sizePreset({ budgets: SIZE_BUDGETS }) }
