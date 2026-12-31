import path from "node:path"
import * as ts from "typescript"
import { ENTRIES, ROOT } from "./doc-comments.js"

/**
 * Type-checks code that lives only in memory against the package's own sources, with each package
 * specifier (`repo-contract`, `repo-contract/presets`, ...) mapped to its entry file.
 * @param files - absolute virtual file path to its text.
 * @param extra - compiler options laid over the package's own, such as `checkJs` for JavaScript fences.
 * @returns one `file:line: message` per diagnostic in those files.
 */
export function compileVirtual(
  files: ReadonlyMap<string, string>,
  extra: ts.CompilerOptions = {},
): string[] {
  const read = ts.readConfigFile(path.join(ROOT, "tsconfig.json"), (file) => ts.sys.readFile(file))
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
    ...extra,
  }
  const host = ts.createCompilerHost(compilerOptions)
  const getSourceFile = host.getSourceFile.bind(host)
  host.getSourceFile = (file, language, ...rest) => {
    const text = files.get(path.resolve(file))
    return text === undefined
      ? getSourceFile(file, language, ...rest)
      : ts.createSourceFile(file, text, language, true)
  }
  const fileExists = host.fileExists.bind(host)
  host.fileExists = (file) => files.has(path.resolve(file)) || fileExists(file)
  // The virtual files' folder need not exist on disk, and the resolver asks for it before a file.
  const folders = new Set([...files.keys()].map((file) => path.dirname(path.resolve(file))))
  const directoryExists = host.directoryExists?.bind(host)
  host.directoryExists = (folder) =>
    folders.has(path.resolve(folder)) || (directoryExists?.(folder) ?? true)
  const readFile = host.readFile.bind(host)
  host.readFile = (file) => files.get(path.resolve(file)) ?? readFile(file)
  const program = ts.createProgram([...files.keys()], compilerOptions, host)
  return [...files.keys()].flatMap((file) => {
    // A file the program left out (a `.mjs` without `allowJs`) has no diagnostics: say so, not nothing.
    const source = program.getSourceFile(file)
    if (source === undefined)
      return [`${path.basename(file)}: not compiled; the options leave it out.`]
    return ts
      .getPreEmitDiagnostics(program, source)
      .filter((diagnostic) => diagnostic.file?.fileName === file)
      .map((diagnostic) => {
        const where = diagnostic.file?.getLineAndCharacterOfPosition(diagnostic.start ?? 0)
        return `${path.basename(file)}:${String((where?.line ?? 0) + 1)}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`
      })
  })
}

/**
 * Each fenced block of a page in one language (```ts by default), unless the line before it is a
 * `<!-- compile: skip ... -->` comment.
 */
export function listTypescriptBlocks(text: string, language = "ts"): string[] {
  const blocks: string[] = []
  const lines = text.split("\n")
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index]?.trim() !== `\`\`\`${language}`) continue
    const before = lines
      .slice(0, index)
      .reverse()
      .find((line) => line.trim() !== "")
    const end = lines.findIndex((line, at) => at > index && line.trim() === "```")
    const indent = /^\s*/.exec(lines[index] ?? "")?.[0].length ?? 0
    if (!before?.trim().startsWith("<!-- compile: skip")) {
      blocks.push(
        lines
          .slice(index + 1, end)
          .map((line) => line.slice(indent))
          .join("\n"),
      )
    }
    index = end
  }
  return blocks
}
