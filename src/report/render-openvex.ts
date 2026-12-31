/**
 * One waived dependency advisory, as a `createSecurityDepsCheck()` exception record holds it, for {@link renderOpenVex}.
 * @public
 */
export interface OpenVexWaiver {
  /** The advisory's id, such as a GHSA id. An id that starts with `via:` names only packages and is left out. */
  readonly advisory: string
  /** The npm package the advisory is against, such as `@scope/name`. */
  readonly package: string
  /** The record's `exceptionType`, which decides the statement's status. */
  readonly exceptionType: string
  /** Why the advisory is accepted. A record with an empty justification waives nothing and is left out. */
  readonly justification: string
  /** What will fix it, written as the action statement of an `affected` statement. */
  readonly remediation: string
}

/**
 * Options for {@link renderOpenVex}.
 * @public
 */
export interface RenderOpenVexOptions {
  /** The document's IRI, such as `https://example.com/vex/my-package-1.2.3`. */
  readonly id: string
  /** The person or organization the statements come from. */
  readonly author: string
  /** When the document is issued, as an ISO 8601 date and time. */
  readonly timestamp: string
  /** The package URL of the product the statements are about, such as `pkg:npm/my-package@1.2.3`. */
  readonly product: string
  /**
   * The document version. Raise it whenever any statement changes.
   * @defaultValue `1`
   */
  readonly version?: number
}

const CONTEXT = "https://openvex.dev/ns/v0.2.0"

/**
 * @param name - An npm package name.
 * @returns Its package URL, with the scope's `@` percent-encoded as the purl spec requires.
 */
function npmPurl(name: string): string {
  return `pkg:npm/${name.replaceAll("@", "%40")}`
}

/**
 * @param waiver - One waiver.
 * @returns The status and the fields that status needs, per OpenVEX 0.2.0.
 */
function verdictOf(waiver: OpenVexWaiver): Record<string, string> {
  // A dev-only dependency is absent from the shipped product: OpenVEX's `component_not_present`.
  if (waiver.exceptionType === "dev-only-not-shipped") {
    return {
      status: "not_affected",
      justification: "component_not_present",
      impact_statement: waiver.justification,
    }
  }
  // No machine label fits every false positive, so the record's reason is the impact statement.
  if (waiver.exceptionType === "validated-false-positive") {
    return { status: "not_affected", impact_statement: waiver.justification }
  }
  // Accepted risk, a scheduled fix, a compensating control: the product is affected for now.
  return {
    status: "affected",
    action_statement: waiver.remediation === "" ? waiver.justification : waiver.remediation,
  }
}

/**
 * @param a - One text.
 * @param b - Another.
 * @returns A negative number, zero or a positive number, by their UTF-8 bytes, the same in every locale.
 */
function compareText(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a), Buffer.from(b))
}

/**
 * @param field - The option's name.
 * @param problem - What is wrong with it.
 * @throws {TypeError} Always.
 */
function refuse(field: string, problem: string): never {
  throw new TypeError(`renderOpenVex: ${field} ${problem}`)
}

/**
 * Turns waived dependency advisories into an OpenVEX 0.2.0 document, so scanners that read VEX stop reporting an
 * advisory you have assessed. A `dev-only-not-shipped` waiver is `not_affected` with `component_not_present`; a
 * `validated-false-positive` is `not_affected` with its justification as the impact statement; every other type is
 * `affected`, with the remediation (or else the justification) as the action statement. Each statement names the
 * product and the dependency as its subcomponent. Statements are sorted by advisory, then package. The status mapping
 * is this package's judgement of what each exception type means; see specs/evidence/report-formats.md. The function writes no file.
 * @example
 * ```ts
 * import { readFileSync, writeFileSync } from "node:fs"
 * import { renderOpenVex } from "repo-contract"
 *
 * const { exceptions } = JSON.parse(readFileSync(".repo-contract/exceptions/security-deps.json", "utf8"))
 * writeFileSync(
 *   "vex.openvex.json",
 *   renderOpenVex(exceptions, {
 *     id: "https://example.com/vex/my-package-1.2.3",
 *     author: "Example Maintainers",
 *     timestamp: new Date().toISOString(),
 *     product: "pkg:npm/my-package@1.2.3",
 *   }),
 * )
 * ```
 * @param waivers - The waived advisories, such as the records of `.repo-contract/exceptions/security-deps.json`.
 * @param options - The document's id, author, time, product and version.
 * @returns The OpenVEX document as JSON text.
 * @throws {TypeError} When `id` or `author` is empty, `product` is not a package URL, `timestamp` is not a date and
 * time, or `version` is not a whole number of at least 1.
 * @public
 */
export function renderOpenVex(
  waivers: readonly OpenVexWaiver[],
  options: RenderOpenVexOptions,
): string {
  const version = options.version ?? 1
  if (options.id === "") refuse("id", "must be the document's IRI, got an empty string.")
  if (options.author === "")
    refuse("author", "must name a person or organization, got an empty string.")
  if (!options.product.startsWith("pkg:")) {
    refuse(
      "product",
      `must be a package URL such as pkg:npm/name@1.0.0, got ${JSON.stringify(options.product)}.`,
    )
  }
  if (Number.isNaN(Date.parse(options.timestamp)) || !options.timestamp.includes("T")) {
    refuse(
      "timestamp",
      `must be an ISO 8601 date and time, got ${JSON.stringify(options.timestamp)}.`,
    )
  }
  if (!Number.isInteger(version) || version < 1) {
    refuse("version", `must be a whole number of at least 1, got ${String(version)}.`)
  }
  const statements = waivers
    .filter((waiver) => waiver.justification !== "" && !waiver.advisory.startsWith("via:"))
    // One advisory can cover several packages, so the package breaks ties.
    .sort((a, b) => compareText(`${a.advisory} ${a.package}`, `${b.advisory} ${b.package}`))
    .map((waiver) => ({
      vulnerability: { name: waiver.advisory },
      products: [{ "@id": options.product, subcomponents: [{ "@id": npmPurl(waiver.package) }] }],
      ...verdictOf(waiver),
    }))
  return `${JSON.stringify(
    {
      "@context": CONTEXT,
      "@id": options.id,
      author: options.author,
      timestamp: options.timestamp,
      version,
      tooling: "repo-contract",
      statements,
    },
    undefined,
    2,
  )}\n`
}
