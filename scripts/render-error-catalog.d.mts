/** One error class in `src/errors.ts` that carries a code. */
export interface ErrorEntry {
  /** The class name. */
  readonly name: string
  /** The value of the class's `code` field. */
  readonly code: string
  /** The class's TSDoc summary: when it is thrown. */
  readonly when: string
  /** The class's TSDoc `@remarks`: what to do. Empty when the class has none. */
  readonly todo: string
}

/** Reads the error classes out of the source text of `src/errors.ts`. */
export declare function parseErrors(source: string): ErrorEntry[]
/** The catalog page for these entries. */
export declare function renderCatalog(entries: readonly ErrorEntry[]): string
/** Writes `docs/errors.md`, or with `check` says whether it is current. */
export declare function renderErrorCatalog(options: { root: string; check?: boolean }): {
  stale: boolean
}

/** The parts of an `errors/catalog.json` entry the error pages show. */
export interface ErrorPageEntry {
  readonly category?: string
  readonly publicMessage?: string
  readonly troubleshooting?: { readonly text: string; readonly action?: string } | null
  readonly developerFix: string
  readonly alias?: string
  readonly retry?: { readonly retryable: boolean | "unknown" }
}

/** `errors/catalog.json`, as far as the error pages read it. */
export interface ErrorPageCatalog {
  readonly namespace: string
  readonly docsBase: string
  readonly errors: Readonly<Record<string, ErrorPageEntry>>
}

/** Each page under `errors/` by its path: `index.html` and `<NAMESPACE>.<CODE>/index.html`. */
export declare function renderErrorPages(
  catalog: ErrorPageCatalog,
  entries: readonly ErrorEntry[],
): Map<string, string>
/** Writes the error pages under `<outDir>/errors/` and returns the paths written, relative to outDir. */
export declare function writeErrorPages(options: { root: string; outDir: string }): string[]
/** The problems in a written `errors/` folder; empty when it holds exactly the catalog's pages, each sound. */
export declare function verifyErrorPages(options: {
  catalog: ErrorPageCatalog
  outDir: string
}): string[]
