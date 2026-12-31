import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import * as ts from "typescript"
import { describe, expect, it } from "vitest"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

// tsconfig.json sets skipLibCheck, so tsc never reports an error inside a declaration file. The
// hand-written declarations (a .d.mts beside each .mjs in bin/, scripts/ and eslint-rules/, and
// test/helpers' .d.ts) are type-checked by tsconfig.declarations.json instead, with skipLibCheck off.
// These tests keep that program honest: it holds exactly those files, it fails on a bad type, and
// each .d.mts declares the values its .mjs exports.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..")
const TSC = path.join(ROOT, "node_modules", "typescript", "bin", "tsc")
const PROGRAM = path.join(ROOT, "tsconfig.declarations.json")

/** @returns Every hand-written declaration file, tracked or new, relative to the root and sorted. */
function listHandWrittenDeclarations(): string[] {
  const files = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "--", "*.d.mts", "*.d.ts"],
    { cwd: ROOT, encoding: "utf8" },
  )
    .split("\n")
    .filter((file) => /^(?:bin|scripts|eslint-rules|test\/helpers)\//.test(file))
    .filter((file) => !file.includes("/fixtures/"))
  return [...new Set(files)].sort()
}

/**
 * @param project - A tsconfig file.
 * @returns The status and output of `tsc --noEmit -p project`, and with `list` the files it reads.
 */
function runTsc(project: string, list = false): { status: number | null; output: string } {
  const result = spawnSync(
    process.execPath,
    [TSC, "--noEmit", "-p", project, ...(list ? ["--listFilesOnly"] : [])],
    { cwd: ROOT, encoding: "utf8" },
  )
  return { status: result.status, output: `${result.stdout}${result.stderr}` }
}

/**
 * The value names a module exports: functions, classes, variables, enums, `export { … }` and
 * `export default`. Types and interfaces are not values and are left out.
 * @param text - A module's source.
 * @param fileName - Its name; `.d.mts` parses as a declaration file.
 * @returns The names, sorted, each once.
 */
export function listValueExports(text: string, fileName: string): string[] {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false)
  const names = new Set<string>()
  const isExported = (node: ts.Node): boolean =>
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
  const isDefault = (node: ts.Node): boolean =>
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)
  for (const statement of source.statements) {
    if (ts.isExportAssignment(statement)) names.add("default")
    else if (ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly || statement.exportClause === undefined) continue
      if (ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements)
          if (!element.isTypeOnly) names.add(element.name.text)
      }
    } else if (!isExported(statement)) continue
    else if (isDefault(statement)) names.add("default")
    else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations)
        if (ts.isIdentifier(declaration.name)) names.add(declaration.name.text)
    } else if (
      (ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement) ||
        ts.isEnumDeclaration(statement)) &&
      statement.name !== undefined
    ) {
      names.add(statement.name.text)
    }
  }
  return [...names].sort()
}

describe("tsconfig.declarations.json", () => {
  it("reads exactly the hand-written declaration files", () => {
    expect(existsSync(PROGRAM)).toBe(true)
    const { status, output } = runTsc(PROGRAM, true)
    expect(status).toBe(0)
    const listed = output
      .split("\n")
      .map((line) => path.normalize(line.trim()))
      // TypeScript prints forward slashes on every system. A declaration may import types from a .ts file, which the program then reads too; only
      // declaration files are compared.
      .filter((line) => line.startsWith(`${ROOT}${path.sep}`) && !line.includes("node_modules"))
      .filter((line) => /\.d\.m?ts$/.test(line))
      .map((line) => path.relative(ROOT, line).split(path.sep).join("/"))
      .sort()
    expect(listed).toEqual(expectNonEmpty(listHandWrittenDeclarations(), "the declarations"))
  })

  // Runs tsc over the declarations program. Measured 2026-12-29, alone, load average 80-90: 3 runs of 9.4, 10.0 and
  // 9.3 s (max 10.0 s), half the 20 s default; a batch run at load average 145-190 failed it. The limit is 6x the max.
  it("fails on a declaration that names an unknown type, as skipLibCheck off requires", () => {
    expect(existsSync(PROGRAM)).toBe(true)
    const scratch = mkdtempSync(path.join(tmpdir(), "rc-planted-declaration-"))
    try {
      writeFileSync(
        path.join(scratch, "planted.d.mts"),
        "export declare const PLANTED: NoSuchType\n",
      )
      writeFileSync(
        path.join(scratch, "tsconfig.json"),
        JSON.stringify({
          extends: PROGRAM,
          // `types: ["node"]` resolves from the config's folder, which is outside the repository here.
          compilerOptions: { typeRoots: [path.join(ROOT, "node_modules", "@types")] },
          include: [],
          files: ["planted.d.mts"],
        }),
      )
      const { status, output } = runTsc(path.join(scratch, "tsconfig.json"))
      expect(status).not.toBe(0)
      expect(output).toContain("Cannot find name 'NoSuchType'")
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  }, 60_000)

  it.each(
    expectNonEmpty(
      listHandWrittenDeclarations().filter((file) => file.endsWith(".d.mts")),
      "the .d.mts files",
    ),
  )("%s declares the values its .mjs exports", (declaration) => {
    const implementation = declaration.replace(/\.d\.mts$/, ".mjs")
    expect(existsSync(path.join(ROOT, implementation))).toBe(true)
    expect(
      listValueExports(readFileSync(path.join(ROOT, declaration), "utf8"), declaration),
    ).toEqual(
      listValueExports(readFileSync(path.join(ROOT, implementation), "utf8"), implementation),
    )
  })
})

describe("listValueExports", () => {
  it.each([
    [
      "functions, variables and classes",
      "export function a() {}\nexport const b = 1, c = 2\nexport class D {}",
      "x.mjs",
      ["D", "a", "b", "c"],
    ],
    [
      "declared values",
      "export declare function a(): void\nexport declare const b: number",
      "x.d.mts",
      ["a", "b"],
    ],
    [
      "no types or interfaces",
      "export type T = 1\nexport interface I {}\nexport declare const v: T",
      "x.d.mts",
      ["v"],
    ],
    [
      "export lists, renamed and default",
      "const a = 1\nconst b = 2\nexport { a, b as c }\nexport default a",
      "x.mjs",
      ["a", "c", "default"],
    ],
    [
      "no type-only export lists",
      "type T = 1\nexport type { T }\nexport { type T as U }",
      "x.d.mts",
      [],
    ],
    ["a default function", "export default function main() {}", "x.mjs", ["default"]],
  ])("reads %s", (_, text, fileName, expected) => {
    expect(listValueExports(text, fileName)).toEqual(expected)
  })

  it("tells a declaration that misses a value from one that matches", () => {
    const implementation = listValueExports("export function a() {}\nexport const b = 1", "x.mjs")
    expect(listValueExports("export declare function a(): void", "x.d.mts")).not.toEqual(
      implementation,
    )
    expect(
      listValueExports("export declare function a(): void\nexport declare const b: 1", "x.d.mts"),
    ).toEqual(implementation)
  })
})
