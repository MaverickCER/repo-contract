import path from "node:path"
import * as ts from "typescript"
import { describe, expect, it } from "vitest"
import { docExamples, docGaps, ENTRIES, publicExports, ROOT } from "../../helpers/doc-comments.js"

/**
 * The hover a developer reads is the doc comment, so every public export carries one: a summary, `@returns` for a
 * function that returns something, an `@example` with a fenced block, and the default of every optional setting.
 * Each example compiles against the package's own types, so code copied from a hover works.
 */
describe("public doc comments", () => {
  it("give every public export a summary, a function its @returns and @example, a setting its default", () => {
    const seen = new Set<string>()
    const gaps: string[] = []
    for (const item of publicExports().exports) {
      if (seen.has(item.name)) continue
      seen.add(item.name)
      for (const gap of docGaps(item)) gaps.push(`${item.file} ${item.name}: ${gap}`)
    }
    expect(gaps).toEqual([])
  })

  it("compile every TypeScript @example against the package's types", () => {
    const examples = docExamples().filter((example) =>
      ["ts", "typescript", ""].includes(example.language),
    )
    expect(examples.length).toBeGreaterThan(0)
    const folder = path.join(ROOT, "test", ".doc-examples")
    const virtual = new Map(
      examples.map((example) => [
        path.join(folder, `${example.owner}-${String(example.index)}.ts`),
        `${example.code}\nexport {}\n`,
      ]),
    )
    const read = ts.readConfigFile(path.join(ROOT, "tsconfig.json"), (file) =>
      ts.sys.readFile(file),
    )
    const { options } = ts.parseJsonConfigFileContent(read.config, ts.sys, ROOT)
    const paths = Object.fromEntries(
      Object.entries(ENTRIES).map(([specifier, file]) => [specifier, [path.join(ROOT, file)]]),
    )
    const compilerOptions: ts.CompilerOptions = {
      ...options,
      noEmit: true,
      noUnusedLocals: false,
      noUnusedParameters: false,
      paths,
    }
    const host = ts.createCompilerHost(compilerOptions)
    const getSourceFile = host.getSourceFile.bind(host)
    host.getSourceFile = (file, language, ...rest) => {
      const text = virtual.get(path.resolve(file))
      return text === undefined
        ? getSourceFile(file, language, ...rest)
        : ts.createSourceFile(file, text, language, true)
    }
    const fileExists = host.fileExists.bind(host)
    host.fileExists = (file) => virtual.has(path.resolve(file)) || fileExists(file)
    const readFile = host.readFile.bind(host)
    host.readFile = (file) => virtual.get(path.resolve(file)) ?? readFile(file)
    const program = ts.createProgram([...virtual.keys()], compilerOptions, host)
    const problems = [...virtual.keys()].flatMap((file) =>
      ts
        .getPreEmitDiagnostics(program, program.getSourceFile(file))
        .filter((diagnostic) => diagnostic.file?.fileName === file)
        .map((diagnostic) => {
          const where = diagnostic.file?.getLineAndCharacterOfPosition(diagnostic.start ?? 0)
          return `${path.basename(file)}:${String((where?.line ?? 0) + 1)}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`
        }),
    )
    expect(problems).toEqual([])
  })
})
