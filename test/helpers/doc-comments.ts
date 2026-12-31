// Reads the doc comment of every public export, the text a developer sees on hover, straight from the source with
// the TypeScript compiler. The entry points are the ones tsup builds, so the list matches what npm ships.
import path from "node:path"
import { fileURLToPath } from "node:url"
import * as ts from "typescript"

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

/** Package subpath to the source file tsup builds it from (tsup.config.ts). */
export const ENTRIES: Readonly<Record<string, string>> = {
  "repo-contract": "src/index.ts",
  "repo-contract/presets": "src/presets/index.ts",
  "repo-contract/helpers": "src/helpers/index.ts",
  "repo-contract/affected": "src/affected/index.ts",
  "repo-contract/metrics": "src/metrics/index.ts",
  "repo-contract/tiers": "src/tiers/index.ts",
  "repo-contract/config": "src/tool-config/index.ts",
  "repo-contract/config/tsup": "src/tool-config/tsup.ts",
  "repo-contract/config/typedoc": "src/tool-config/typedoc.ts",
  "repo-contract/config/knip": "src/tool-config/knip.ts",
  "repo-contract/config/vitest": "src/tool-config/vitest.ts",
  "repo-contract/config/stryker": "src/tool-config/stryker.ts",
}

/** Interfaces whose optional members are settings, so each says its default. */
const SETTINGS_NAME = /Options|Init|Props|Config|Settings|Policy|Limits/

export interface PublicExport {
  readonly entry: string
  readonly name: string
  readonly kind: "function" | "interface" | "type" | "variable" | "class" | "enum"
  readonly summary: string
  readonly tags: readonly { readonly name: string; readonly text: string }[]
  /** For a function: whether it returns something a caller reads. */
  readonly returnsValue: boolean
  /** For a settings interface: its optional members and whether each says its default. */
  readonly settings: readonly { readonly name: string; readonly hasDefault: boolean }[]
  readonly file: string
}

let cached: { program: ts.Program; exports: PublicExport[] } | undefined

function createCompilerOptions(): ts.CompilerOptions {
  const configPath = path.join(ROOT, "tsconfig.json")
  const read = ts.readConfigFile(configPath, (file) => ts.sys.readFile(file))
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, ROOT)
  return { ...parsed.options, noEmit: true }
}

const tagText = (tag: ts.JSDocTagInfo): string => ts.displayPartsToString(tag.text ?? [])

function getKindOf(declaration: ts.Declaration): PublicExport["kind"] | undefined {
  if (ts.isFunctionDeclaration(declaration)) return "function"
  if (ts.isInterfaceDeclaration(declaration)) return "interface"
  if (ts.isTypeAliasDeclaration(declaration)) return "type"
  if (ts.isVariableDeclaration(declaration)) return "variable"
  if (ts.isClassDeclaration(declaration)) return "class"
  if (ts.isEnumDeclaration(declaration)) return "enum"
  return undefined
}

function getIsValueReturned(checker: ts.TypeChecker, declaration: ts.FunctionDeclaration): boolean {
  const signature = checker.getSignatureFromDeclaration(declaration)
  if (signature === undefined) return true
  const type = checker.getReturnTypeOfSignature(signature)
  const shown = checker.typeToString(type)
  return !/^(?:void|Promise<void>|never)$/.test(shown)
}

/**
 * @returns every export of every entry point, once per entry that exports it, with its doc comment.
 */
export function listPublicExports(): { program: ts.Program; exports: PublicExport[] } {
  if (cached) return cached
  const files = Object.values(ENTRIES).map((file) => path.join(ROOT, file))
  const program = ts.createProgram(files, createCompilerOptions())
  const checker = program.getTypeChecker()
  const exports: PublicExport[] = []
  for (const [entry, file] of Object.entries(ENTRIES)) {
    const source = program.getSourceFile(path.join(ROOT, file))
    const moduleSymbol = source && checker.getSymbolAtLocation(source)
    if (!moduleSymbol) throw new Error(`cannot read ${file}`)
    for (const exported of checker.getExportsOfModule(moduleSymbol)) {
      const symbol =
        exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported
      const declaration = symbol.declarations?.find((d) => getKindOf(d) !== undefined)
      if (!declaration) continue
      const kind = getKindOf(declaration)!
      const settings: { name: string; hasDefault: boolean }[] = []
      if (kind === "interface" && SETTINGS_NAME.test(exported.name)) {
        const type = checker.getDeclaredTypeOfSymbol(symbol)
        for (const member of checker.getPropertiesOfType(type)) {
          if (!(member.flags & ts.SymbolFlags.Optional)) continue
          const doc = ts.displayPartsToString(member.getDocumentationComment(checker))
          const hasDefault =
            member.getJsDocTags(checker).some((tag) => tag.name === "defaultValue") ||
            /\bdefault/i.test(doc)
          settings.push({ name: member.name, hasDefault })
        }
      }
      exports.push({
        entry,
        name: exported.name,
        kind,
        summary: ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim(),
        tags: symbol.getJsDocTags(checker).map((tag) => ({ name: tag.name, text: tagText(tag) })),
        returnsValue:
          kind === "function"
            ? getIsValueReturned(checker, declaration as ts.FunctionDeclaration)
            : false,
        settings,
        file: path.relative(ROOT, declaration.getSourceFile().fileName),
      })
    }
  }
  cached = { program, exports }
  return cached
}

/**
 * @param item - one export.
 * @returns what its hover lacks, each as one short phrase.
 */
export function listDocGaps(item: PublicExport): string[] {
  const gaps: string[] = []
  if (item.summary === "") gaps.push("no summary")
  if (item.kind === "function") {
    if (item.returnsValue && !item.tags.some((tag) => tag.name === "returns"))
      gaps.push("no @returns")
    if (!item.tags.some((tag) => tag.name === "example" && tag.text.includes("```"))) {
      gaps.push("no @example with a fenced code block")
    }
  }
  for (const setting of item.settings) {
    if (!setting.hasDefault) gaps.push(`option ${setting.name} states no default`)
  }
  return gaps
}

/** One fenced block from an `@example`. */
export interface DocExample {
  readonly owner: string
  readonly entry: string
  readonly index: number
  readonly language: string
  readonly code: string
}

const FENCE = /```(\w*)\n([\s\S]*?)```/g

/**
 * @returns every fenced code block in an `@example` of a public export, once per export name.
 */
export function listDocExamples(): DocExample[] {
  const seen = new Set<string>()
  const examples: DocExample[] = []
  for (const item of listPublicExports().exports) {
    if (seen.has(item.name)) continue
    seen.add(item.name)
    let index = 0
    for (const tag of item.tags) {
      if (tag.name !== "example") continue
      for (const match of tag.text.matchAll(FENCE)) {
        examples.push({
          owner: item.name,
          entry: item.entry,
          index: index++,
          language: match[1] ?? "",
          code: match[2] ?? "",
        })
      }
    }
  }
  return examples
}
