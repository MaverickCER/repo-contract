import type * as TypeScript from "typescript"
import {
  flattenExceptionRecords,
  validateExceptionRegistry,
  EXCEPTION_TYPES,
  SECURITY_EXCEPTION_FIELD_KEYS,
  validateSecurityExceptionFields,
} from "./exception-record.js"
import type {
  ExceptionRegistrySchema,
  ExceptionType,
  SecurityExceptionFields,
} from "./exception-record.js"
import type { ExceptionRegistryHold } from "./hold-exception-registry.js"
import { reconcileExceptions } from "./reconcile-exceptions.js"
import {
  NETWORK_CORE_MODULES,
  NETWORK_GLOBALS,
  NETWORK_THIRD_PARTY_PACKAGES,
  RESTRICTED_NAMED_IMPORTS,
} from "./network-surface.js"
import { checkOneOf, checkPositiveInteger, checkRepoPath } from "./record-fields.js"
import { listSourceFiles } from "./source-files.js"
import type { ReadSourceDirectory } from "./source-files.js"
import type { StandardSchemaV1 } from "../standard-schema/types.js"

/** The TypeScript compiler API, passed in by the caller so this package never imports it at run time. */
export type TypeScriptApi = typeof TypeScript

/** What kind of prohibited or unverifiable capability a finding is. */
export type NetworkCapabilityKind =
  | "restricted-module-import"
  | "restricted-named-import"
  | "restricted-global-usage"
  | "dynamic-import-non-literal-specifier"

/**
 * One prohibited or unverifiable capability found in one source file. It is reported whether or
 * not an exception record backs it. `id` is the key a record must carry to waive it.
 */
export interface NetworkCapabilityFinding {
  /** `security-network:<capability>:<file>:<line>:<column>`. */
  readonly id: string
  /** The offending file, relative to the repository root. */
  readonly file: string
  /** The 1-based line of the offending syntax. */
  readonly line: number
  /** The 1-based column of the offending syntax. */
  readonly column: number
  /** Which capability this is. */
  readonly capability: NetworkCapabilityKind
  /** What was found and why it is prohibited. */
  readonly detail: string
}

/** One row of the network exception registry. */
export interface NetworkExceptionRecord extends SecurityExceptionFields {
  /** Must equal `deriveNetworkExceptionId` of the record's own fields. */
  readonly id: string
  /** The registry format. */
  readonly version: 1
  /** Why this capability is deliberately permitted, and that the finding is real. */
  readonly justification: string
  /** Which capability the record waives. */
  readonly capability: NetworkCapabilityKind
  /** The file it waives. */
  readonly file: string
  /** The 1-based line it waives. */
  readonly line: number
  /** The 1-based column it waives. */
  readonly column: number
}

/**
 * The network scan's full evidence. `activeExceptions` holds the live record for each finding, by
 * finding id, so the two sets of ids are equal. `staleExceptions` are records whose finding is
 * gone. `registryError` is set, and reconciling skipped, when the registry could not be read,
 * reconciled or written.
 */
export interface NetworkScanEvidence {
  /** The registry file, relative to the repository root. */
  readonly registryPath: string
  /** How many files the scan read. */
  readonly filesScanned: number
  /** Every finding, none filtered. */
  readonly findings: readonly NetworkCapabilityFinding[]
  /** The live record for each finding, by finding id. */
  readonly activeExceptions: Readonly<Record<string, NetworkExceptionRecord>>
  /** Records whose finding is gone. */
  readonly staleExceptions: readonly NetworkExceptionRecord[]
  /** The ids of the blank records this run added. */
  readonly scaffoldedIds: readonly string[]
  /** Why the registry could not be used, when it could not. */
  readonly registryError?: readonly string[]
}

// Each kind is its own value, so the compiler refuses a kind left out, misspelled or added.
const CAPABILITY_KIND_SET = {
  "restricted-module-import": "restricted-module-import",
  "restricted-named-import": "restricted-named-import",
  "restricted-global-usage": "restricted-global-usage",
  "dynamic-import-non-literal-specifier": "dynamic-import-non-literal-specifier",
} as const satisfies { readonly [Kind in NetworkCapabilityKind]: Kind }
const CAPABILITY_KINDS: readonly NetworkCapabilityKind[] = Object.values(CAPABILITY_KIND_SET)

const ALLOWED_EXCEPTION_TYPES: readonly ExceptionType[] = EXCEPTION_TYPES

/**
 * The identity of one finding.
 * @param finding - the finding's identity fields.
 * @param finding.capability - which capability it is.
 * @param finding.file - the repository-relative POSIX path.
 * @param finding.line - the 1-based line.
 * @param finding.column - the 1-based column.
 * @returns `security-network:<capability>:<file>:<line>:<column>`.
 * @beta
 */
export function deriveNetworkExceptionId(finding: {
  readonly capability: NetworkCapabilityKind
  readonly file: string
  readonly line: number
  readonly column: number
}): string {
  return `security-network:${finding.capability}:${finding.file}:${String(finding.line)}:${String(finding.column)}`
}

/**
 * Builds a blank record for a finding that has none yet.
 * @param finding - the unmatched finding.
 * @param id - the id the reconciler computed, equal to `finding.id`.
 * @returns the record, with every hand-written field empty.
 * @beta
 */
export function createNetworkStub(
  finding: NetworkCapabilityFinding,
  id: string,
): NetworkExceptionRecord {
  return {
    id,
    version: 1,
    justification: "",
    alternatives: "",
    remediation: "",
    method: "",
    exceptionType: "",
    capability: finding.capability,
    file: finding.file,
    line: finding.line,
    column: finding.column,
  }
}

/** The schema of the network exception registry, for `validateExceptionRegistry`. */
export const NETWORK_EXCEPTION_SCHEMA: ExceptionRegistrySchema<NetworkExceptionRecord> = {
  namespace: "security-network:",
  metadataKeys: [...SECURITY_EXCEPTION_FIELD_KEYS, "capability", "file", "line", "column"],
  validateRecord({ core, raw, index, errors }) {
    const at = `exceptions[${String(index)}]`
    const { capability, file, line, column } = raw

    const capabilityValid = checkOneOf(capability, CAPABILITY_KINDS, at, "capability", errors)
    const fileValid = checkRepoPath(file, at, errors)
    const lineValid = checkPositiveInteger(line, at, "line", errors)
    const columnValid = checkPositiveInteger(column, at, "column", errors)

    const security = validateSecurityExceptionFields({
      raw,
      index,
      allowedExceptionTypes: ALLOWED_EXCEPTION_TYPES,
      errors,
    })

    if (!capabilityValid || !fileValid || !lineValid || !columnValid || security === undefined) {
      return undefined
    }

    const identity = {
      capability,
      file: file,
      line: line,
      column: column,
    }
    const derived = deriveNetworkExceptionId(identity)
    if (derived !== core.id) {
      errors.push(
        `${at}.id ${JSON.stringify(core.id)} does not match the id derived from its own capability/file/line/column (${JSON.stringify(derived)}).`,
      )
      return undefined
    }

    return {
      id: core.id,
      version: 1,
      justification: core.justification,
      ...security,
      ...identity,
    }
  },
}

const RESTRICTED_MODULE_SPECIFIERS: ReadonlySet<string> = new Set([
  ...NETWORK_CORE_MODULES,
  ...NETWORK_CORE_MODULES.map((name) => `node:${name}`),
  ...NETWORK_THIRD_PARTY_PACKAGES,
])

const RESTRICTED_GLOBAL_NAMES: ReadonlySet<string> = new Set(NETWORK_GLOBALS)

// The names the global object goes by in Node: a restricted global is reachable as a member of either.
const GLOBAL_OBJECTS: ReadonlySet<string> = new Set(["globalThis", "global"])

/**
 * Finds every prohibited or unverifiable network capability in one source file. It reads the
 * syntax tree and runs nothing.
 * @param ts - the TypeScript compiler API, from the project being scanned.
 * @param relativePath - the file's repository-relative path, used to label findings and to pick the parser.
 * @param text - the file's source text.
 * @returns every finding in the file, in source order.
 * @example
 * ```ts
 * import * as ts from "typescript"
 * import { scanNetworkSource } from "repo-contract/helpers"
 *
 * const findings = scanNetworkSource(ts, "a.ts", 'import http from "node:http"')
 * // [{ capability: "restricted-module-import", file: "a.ts", line: 1, column: 1, ... }]
 * ```
 * @beta
 * @remarks
 * It throws nothing of its own, and TypeScript parses a file with syntax errors without throwing.
 */
export function scanNetworkSource(
  ts: TypeScriptApi,
  relativePath: string,
  text: string,
): readonly NetworkCapabilityFinding[] {
  const findings: NetworkCapabilityFinding[] = []
  // TypeScript picks the parser from the extension, in any case: `.jsx`, `.tsx`, `.js`, `.mjs` and
  // `.cjs` read JSX, and every other name reads TypeScript, where `<T>x` is a type assertion.
  const sourceFile = ts.createSourceFile(relativePath, text, ts.ScriptTarget.Latest)

  /**
   * @param node - the node the finding is anchored to.
   * @param capability - which capability it is.
   * @param detail - what was found and why it is prohibited.
   */
  function addFinding(
    node: TypeScript.Node,
    capability: NetworkCapabilityKind,
    detail: string,
  ): void {
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
    const column = character + 1
    findings.push({
      id: deriveNetworkExceptionId({ capability, file: relativePath, line: line + 1, column }),
      file: relativePath,
      line: line + 1,
      column,
      capability,
      detail,
    })
  }

  /**
   * Checks a module specifier. A static import, a re-export, a dynamic `import(...)` and a bare
   * `require(...)` all resolve a module by one.
   * @param specifier - the specifier expression, or `undefined` when there is none.
   * @param namedElements - the named elements of a static import or export, or `undefined` for a form that cannot name one.
   * @param wholeNode - the node a finding without a more specific location attaches to.
   */
  function checkModuleSpecifier(
    specifier: TypeScript.Expression | undefined,
    namedElements: readonly (TypeScript.ImportSpecifier | TypeScript.ExportSpecifier)[] | undefined,
    wholeNode: TypeScript.Node,
  ): void {
    if (specifier === undefined) return

    if (!ts.isStringLiteral(specifier)) {
      addFinding(
        wholeNode,
        "dynamic-import-non-literal-specifier",
        "Module specifier is not a string literal and cannot be statically verified safe.",
      )
      return
    }

    const specifierText = specifier.text

    if (RESTRICTED_MODULE_SPECIFIERS.has(specifierText)) {
      addFinding(
        wholeNode,
        "restricted-module-import",
        `Imports "${specifierText}", which performs network I/O.`,
      )
    }

    const namedRestriction = RESTRICTED_NAMED_IMPORTS.find((r) => r.specifier === specifierText)
    if (namedRestriction !== undefined) {
      if (namedElements !== undefined) {
        for (const element of namedElements) {
          const importedName = (element.propertyName ?? element.name).text
          if (namedRestriction.importedNames.includes(importedName)) {
            addFinding(
              element,
              "restricted-named-import",
              `Imports "${importedName}" from "${specifierText}", which can synthesize dynamic module loading by a computed string.`,
            )
          }
        }
      } else {
        // A namespace import, a default import, a dynamic import and a require each hand back the
        // whole module object, and the restricted name is reachable from it.
        addFinding(
          wholeNode,
          "restricted-named-import",
          `Imports "${specifierText}" in a form that exposes its whole module object (namespace, default, dynamic import, or require), including ${namedRestriction.importedNames.join()}, which can synthesize dynamic module loading by a computed string.`,
        )
      }
    }
  }

  /**
   * @param node - any node.
   * @returns the module reference the node loads or re-exports, with its named elements, if it is one.
   */
  function moduleReferenceOf(node: TypeScript.Node):
    | {
        readonly specifier: TypeScript.Expression | undefined
        readonly namedElements:
          readonly (TypeScript.ImportSpecifier | TypeScript.ExportSpecifier)[] | undefined
      }
    | undefined {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause
      const namedBindings = clause?.namedBindings
      // A default binding beside the names (`import m, { a } from ...`) still hands back the whole module.
      return {
        specifier: node.moduleSpecifier,
        namedElements:
          clause?.name === undefined &&
          namedBindings !== undefined &&
          ts.isNamedImports(namedBindings)
            ? namedBindings.elements
            : undefined,
      }
    }
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      // `import x = require("...")` is a declaration, so the `require(...)` call branch never sees it.
      return { specifier: node.moduleReference.expression, namedElements: undefined }
    }
    if (ts.isExportDeclaration(node)) {
      const { exportClause } = node
      return {
        specifier: node.moduleSpecifier,
        namedElements:
          exportClause !== undefined && ts.isNamedExports(exportClause)
            ? exportClause.elements
            : undefined,
      }
    }
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))
    ) {
      return { specifier: node.arguments[0], namedElements: undefined }
    }
    return undefined
  }

  /**
   * @param node - any node.
   * @returns the restricted global the node calls or constructs, as written (`fetch` or
   *   `globalThis.fetch`), if it calls one.
   */
  function restrictedGlobalOf(node: TypeScript.Node): string | undefined {
    if (!ts.isCallExpression(node) && !ts.isNewExpression(node)) return undefined
    const callee = node.expression
    if (ts.isIdentifier(callee)) {
      return RESTRICTED_GLOBAL_NAMES.has(callee.text) ? callee.text : undefined
    }
    const member = memberOf(callee)
    return member !== undefined &&
      GLOBAL_OBJECTS.has(member.object) &&
      RESTRICTED_GLOBAL_NAMES.has(member.name)
      ? `${member.object}.${member.name}`
      : undefined
  }

  /**
   * @param callee - what a call or `new` invokes.
   * @returns the object and the member, when the callee is `object.name` or `object["name"]` on a bare identifier.
   */
  function memberOf(
    callee: TypeScript.Expression,
  ): { readonly object: string; readonly name: string } | undefined {
    if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)) {
      return { object: callee.expression.text, name: callee.name.text }
    }
    if (
      ts.isElementAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      ts.isStringLiteralLike(callee.argumentExpression)
    ) {
      return { object: callee.expression.text, name: callee.argumentExpression.text }
    }
    return undefined
  }

  /**
   * @param node - the node to inspect, with its whole subtree.
   */
  function visit(node: TypeScript.Node): void {
    const reference = moduleReferenceOf(node)
    if (reference !== undefined) {
      checkModuleSpecifier(reference.specifier, reference.namedElements, node)
    } else {
      const global = restrictedGlobalOf(node)
      if (global !== undefined) {
        addFinding(
          node,
          "restricted-global-usage",
          `Uses global "${global}", which performs network I/O.`,
        )
      }
    }

    ts.forEachChild(node, visit)
  }

  visit(sourceFile)
  return findings
}

/**
 * @param file - a governed source file's path.
 * @returns whether the scan reads it: a declaration file carries no code.
 */
function getIsScannedFile(file: string): boolean {
  const lower = file.toLowerCase()
  return !(lower.endsWith(".d.ts") || lower.endsWith(".d.mts") || lower.endsWith(".d.cts"))
}

/**
 * Collapses findings that are byte-identical, so the registry sees one. Findings that share an id
 * but differ in detail stay, and the reconciler reports them.
 * @param findings - every finding from the scan.
 * @returns the findings without exact duplicates.
 */
function dedupeFindings(
  findings: readonly NetworkCapabilityFinding[],
): readonly NetworkCapabilityFinding[] {
  const seen = new Set<string>()
  const unique: NetworkCapabilityFinding[] = []
  for (const finding of findings) {
    const key = JSON.stringify([finding.id, finding.detail])
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(finding)
  }
  return unique
}

/** The file system and registry access the scan needs. The caller supplies it, so the scan itself touches no file. */
export interface ExceptionScanCapabilities {
  /** Lists one repository-relative directory. */
  readonly readDirectory: ReadSourceDirectory
  /**
   * Reads one repository-relative file as text.
   * @param file - a repository-relative path.
   * @returns the file's text.
   * Reads one repository-relative file as text; the promise rejects if it cannot.
   */
  readonly readFile: (file: string) => Promise<string>
  /**
   * Reads and validates an exception registry. A missing file is an empty registry.
   * @param registryPath - the repository-relative registry path.
   * @param schema - the schema the records must satisfy.
   * @returns the records, or the errors that made the registry unusable.
   */
  readonly loadRegistry: <T>(
    registryPath: string,
    schema: StandardSchemaV1<unknown, readonly T[]>,
  ) => Promise<
    | { readonly ok: true; readonly records: readonly T[] }
    | { readonly ok: false; readonly errors: readonly string[] }
  >
  /**
   * Writes a registry, creating its folder. It leaves the file alone when the text is unchanged.
   * @param registryPath - the repository-relative registry path.
   * @param records - the records to write.
   * @returns whether the write worked, and why not.
   */
  readonly writeRegistry: (
    registryPath: string,
    records: readonly (Record<string, unknown> & { readonly id: string })[],
  ) => Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }>
  /**
   * Holds a registry from before the scan reads it until after it writes it, so a record another command changes at
   * the same time is never overwritten ({@link holdExceptionRegistry}). Optional: without it the scan reads and
   * writes with no hold.
   * @param registryPath - the repository-relative registry path.
   * @returns the hold, or why the registry could not be held.
   */
  readonly holdRegistry?: (registryPath: string) => Promise<ExceptionRegistryHold>
}

/** What {@link scanSecurityNetwork} needs. */
export interface SecurityNetworkScanInput {
  /** The TypeScript compiler API, from the project being scanned. */
  readonly ts: TypeScriptApi
  /** The repository-relative folders to scan. */
  readonly sources: readonly string[]
  /** The repository-relative path of the exception registry. */
  readonly registryPath: string
  /** File and registry access. */
  readonly capabilities: ExceptionScanCapabilities
}

/**
 * The scan without the registry: reads every governed file under the source folders and reports
 * every raw finding, in file order and then source order. Nothing is filtered or deduplicated.
 * @param input - the compiler API, the folders and the file access. The registry fields are unused.
 * @returns how many files were read, and every finding.
 */
export async function scanNetworkFiles(
  input: Pick<SecurityNetworkScanInput, "ts" | "sources"> & {
    readonly capabilities: Pick<ExceptionScanCapabilities, "readDirectory" | "readFile">
  },
): Promise<{
  readonly filesScanned: number
  readonly findings: readonly NetworkCapabilityFinding[]
}> {
  const { ts, sources, capabilities } = input
  const files = (await listSourceFiles(capabilities.readDirectory, sources)).filter(
    getIsScannedFile,
  )
  const perFile = await Promise.all(
    files.map(async (file) => scanNetworkSource(ts, file, await capabilities.readFile(file))),
  )
  return { filesScanned: files.length, findings: perFile.flat() }
}

const registrySchema: StandardSchemaV1<unknown, readonly NetworkExceptionRecord[]> = {
  "~standard": {
    version: 1,
    vendor: "repo-contract",
    validate: (value: unknown) => {
      const result = validateExceptionRegistry(value, NETWORK_EXCEPTION_SCHEMA)
      return result.ok
        ? { value: result.records }
        : { issues: result.errors.map((message) => ({ message })) }
    },
  },
}

/**
 * Scans the source folders for network capability, then reconciles the exception registry with
 * what it found. It adds a blank record for each new finding, keeps a record whose finding is
 * gone and reports it as stale, and writes the registry back. A clean, fully governed tree
 * produces no change to the registry.
 * @remarks
 * Pure apart from what `capabilities` does: it reads and writes only through them, and loads no
 * TypeScript of its own, so the caller passes the project's compiler. The `createSecurityNetworkCheck()` preset
 * runs it through the `repo-contract security-network` command.
 * @param input - the compiler API, the folders, the registry path and the file access.
 * @returns the evidence for the policy. A problem with the registry does not throw: it is in `registryError`.
 * @throws {Error} Only if reading a directory or a file rejects.
 * @example
 * ```ts
 * import * as ts from "typescript"
 * import { scanSecurityNetwork } from "repo-contract/helpers"
 * import type { ExceptionScanCapabilities } from "repo-contract/helpers"
 *
 * const files: Readonly<Record<string, string>> = { "src/a.ts": 'import http from "node:http"\n' }
 * // In-memory access for the example; a real run reads the repository, as `repo-contract security-network` does.
 * const capabilities: ExceptionScanCapabilities = {
 *   readDirectory: (directory) =>
 *     Promise.resolve(directory === "src" ? [{ name: "a.ts", kind: "file" as const }] : []),
 *   readFile: (file) => Promise.resolve(files[file] ?? ""),
 *   loadRegistry: () => Promise.resolve({ ok: true as const, records: [] }),
 *   writeRegistry: () => Promise.resolve({ ok: true as const }),
 * }
 * const evidence = await scanSecurityNetwork({
 *   ts,
 *   sources: ["src"],
 *   registryPath: ".repo-contract/exceptions/security-network.json",
 *   capabilities,
 * })
 * console.log(evidence.findings.length) // 1: src/a.ts imports node:http
 * ```
 * @beta
 */
export async function scanSecurityNetwork(
  input: SecurityNetworkScanInput,
): Promise<NetworkScanEvidence> {
  const { registryPath, capabilities } = input
  const { filesScanned, findings: raw } = await scanNetworkFiles(input)
  const findings = dedupeFindings(raw)

  const empty: NetworkScanEvidence = {
    registryPath,
    filesScanned,
    findings,
    activeExceptions: {},
    staleExceptions: [],
    scaffoldedIds: [],
  }

  const hold = await capabilities.holdRegistry?.(registryPath)
  if (hold?.ok === false) return { ...empty, registryError: [hold.error] }
  try {
    return await reconcileNetworkRegistry(capabilities, registryPath, findings, empty)
  } finally {
    if (hold?.ok === true) await hold.release()
  }
}

/**
 * Reads the registry, reconciles the findings against it and writes it back.
 * @param capabilities - the file and registry access.
 * @param registryPath - the repository-relative registry path.
 * @param findings - this scan's findings.
 * @param empty - the result with no exceptions, which the registry's records fill in.
 * @returns the scan's result.
 */
async function reconcileNetworkRegistry(
  capabilities: ExceptionScanCapabilities,
  registryPath: string,
  findings: readonly NetworkCapabilityFinding[],
  empty: NetworkScanEvidence,
): Promise<NetworkScanEvidence> {
  const loaded = await capabilities.loadRegistry(registryPath, registrySchema)
  if (!loaded.ok) return { ...empty, registryError: loaded.errors }

  const reconciled = reconcileExceptions<NetworkCapabilityFinding, NetworkExceptionRecord>({
    existing: loaded.records,
    findings,
    deriveId: (finding) => finding.id,
    createStub: createNetworkStub,
  })
  if (!reconciled.ok) return { ...empty, registryError: [reconciled.error] }

  const { activeRecords, staleRecords, newStubIds } = reconciled.reconciliation
  const write = await capabilities.writeRegistry(
    registryPath,
    flattenExceptionRecords([...activeRecords, ...staleRecords]),
  )
  if (!write.ok) return { ...empty, registryError: [write.error] }

  const activeExceptions: Record<string, NetworkExceptionRecord> = {}
  for (const record of activeRecords) activeExceptions[record.id] = record

  return {
    ...empty,
    activeExceptions,
    staleExceptions: staleRecords,
    scaffoldedIds: newStubIds,
  }
}
