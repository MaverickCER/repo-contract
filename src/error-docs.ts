// The link from an error code to its page on the documentation site. Kept out of errors.ts, whose exports are the
// error classes alone.

/** The error pages' base: `docsBase` of the error catalog, `errors/catalog.json`. */
const ERROR_DOCS_BASE = "https://maverickcer.github.io/repo-contract/errors"
/** The catalog's namespace, which every thrown `code` starts with, followed by an underscore. */
const ERROR_NAMESPACE = "REPO_CONTRACT"

/**
 * @param code - an error's `code`, the catalog namespace, an underscore and the catalog's short code.
 * @returns the link to that code's page: the catalog's `docsBase`, then `NAMESPACE.CODE`, as a
 * folder.
 */
export function getErrorDocsUrl(code: string): string {
  return `${ERROR_DOCS_BASE}/${ERROR_NAMESPACE}.${code.slice(ERROR_NAMESPACE.length + 1)}/`
}
