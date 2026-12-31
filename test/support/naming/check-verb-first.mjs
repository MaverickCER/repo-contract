// Naming check for tool files (scripts/, ci/, benchmarks/, test helpers, and any other file given): every top-level
// or exported function name starts with a verb. The verbs are internal-package-contract's own Naming list, copied byte
// for byte beside this file as naming-verbs.txt (built from WordNet 3.1; provenance in its header), plus the package's
// additions in package.json "internal-package-contract"."naming"."verbs", read as IPC's Naming check reads them: each
// { name, reason } with a verb from wordnet-verbs.txt, copied beside this file too. So this check and IPC's agree.
// `is` and `has` are not verbs: a predicate is getIsX or getHasX.
//
// Each file is parsed with the package's own TypeScript, resolved from the working folder as IPC resolves it, so a
// name in a string or a comment is never read and an arrow's types never hide it. A function is a top-level function
// declaration (`declare function` included), or a top-level variable whose value is a function expression or an arrow
// function (typed, generic or async), once parentheses, `as`, `satisfies` and type assertions are removed (IPC's
// unwrap). `(await import(…)).default` and an IIFE's result are not functions. As in IPC's scan, a PascalCase name
// in a .tsx or .jsx file is a React component and keeps its name; in any other file it fails.
//
// Usage: node check-verb-first.mjs [--package <package.json>] <file>...   (run it from the package folder)
// Prints one line per name that fails, then `VERB-FIRST <n> checked, <m> failing`. Exit 1 when any fails or the
// package's additions are malformed; exit 2 when a verb file beside this one is not the pinned copy, or when the
// working folder resolves no typescript.
import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const VERBS_FILE = path.join(HERE, "naming-verbs.txt")
export const DICTIONARY_FILE = path.join(HERE, "wordnet-verbs.txt")
/** The full sha256 of IPC's verbs.txt and wordnet-verbs.txt this copy must equal. */
export const VERBS_SHA256 = "398c422a76f0c073630095b28ea23baff39161de62a6a2b314491b9cf4f9d938"
export const DICTIONARY_SHA256 = "f33511a90b18ac6b411a05f6412c13ba78cd413d9e12780d1901367e35ed4a54"

/** The words of a verb file: one per line, `#` lines and blank lines left out (as IPC's readVerbs). */
export function readVerbs(text) {
  return new Set(
    text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#")),
  )
}

/** The file's text when its sha256 is `sha256`; otherwise undefined. */
export function readPinned(file, sha256) {
  const bytes = readFileSync(file)
  return createHash("sha256").update(bytes).digest("hex") === sha256 ? bytes.toString("utf8") : undefined
}

/**
 * The package's own verbs from package.json "internal-package-contract"."naming"."verbs", and what is wrong with
 * them, as IPC's readNamingConfig reads them: each entry `{ name, reason }`, `name` a verb in the dictionary.
 */
export function readPackageVerbs(manifest, dictionary) {
  const where = 'package.json "internal-package-contract"."naming"'
  const naming = manifest?.["internal-package-contract"]?.["naming"]
  if (naming === undefined) return { verbs: [], errors: [] }
  if (naming === null || typeof naming !== "object" || Array.isArray(naming))
    return { verbs: [], errors: [`${where} is not an object. Write { "verbs": [...], "platformNames": [...] }.`] }
  const { verbs = [], platformNames: _names, componentTypes: _types, ...rest } = naming
  const errors = Object.keys(rest).map(
    (key) => `${where}.${key} is not a setting. The settings are verbs, platformNames and componentTypes.`,
  )
  const list = []
  if (!Array.isArray(verbs)) errors.push(`${where}.verbs is not a list. Write a list of { "name", "reason" } entries.`)
  else
    for (const entry of verbs) {
      const name = entry !== null && typeof entry === "object" ? entry.name : undefined
      const reason = entry !== null && typeof entry === "object" ? entry.reason : undefined
      if (typeof name !== "string" || typeof reason !== "string" || reason.trim() === "")
        errors.push(
          `${where}.verbs: ${JSON.stringify(entry)} needs a "name" (the verb) and a "reason" (why the package's names start with it).`,
        )
      else if (!dictionary.has(name))
        errors.push(`${where}.verbs: ${JSON.stringify(name)} is not a verb in WordNet 3.1 (wordnet-verbs.txt).`)
      else list.push(name)
    }
  return { verbs: list, errors }
}

/** A name's first word: the leading lowercase run after any underscores or dollar signs (as IPC's getFirstWord). */
export function getFirstWord(name) {
  return /^[_$]*([a-z]+)/u.exec(name)?.[1] ?? ""
}

/** PascalCase, the name form JSX renders as a component (IPC's PASCAL). */
export const PASCAL = /^[A-Z][A-Za-z0-9]*$/u

/** The package's own TypeScript, resolved from `cwd` as IPC resolves it; undefined when none resolves. */
export function loadTypeScript(cwd) {
  try {
    return createRequire(path.join(cwd, "package.json"))("typescript")
  } catch {
    return undefined
  }
}

/** Whether `file` holds React components: a .tsx or .jsx file (IPC's isComponentFile). */
export function getIsComponentFile(file) {
  return /\.(?:tsx|jsx)$/u.test(file)
}

/** Each top-level function name in `text`, in source order, parsed with `ts` as the file's extension says. */
export function listFunctionNames({ file, text, ts }) {
  const kind = getIsComponentFile(file)
    ? ts.ScriptKind.TSX
    : /\.(?:ts|mts|cts)$/u.test(file)
      ? ts.ScriptKind.TS
      : ts.ScriptKind.JS
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind)
  const unwrap = (expression) => {
    let current = expression
    while (
      current !== undefined &&
      (ts.isParenthesizedExpression(current) ||
        ts.isAsExpression(current) ||
        ts.isSatisfiesExpression(current) ||
        ts.isTypeAssertionExpression(current))
    )
      current = current.expression
    return current
  }
  const names = []
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) names.push(statement.name.text)
    else if (ts.isVariableStatement(statement))
      for (const declaration of statement.declarationList.declarations) {
        const value = unwrap(declaration.initializer)
        if (
          ts.isIdentifier(declaration.name) &&
          value !== undefined &&
          (ts.isArrowFunction(value) || ts.isFunctionExpression(value))
        )
          names.push(declaration.name.text)
      }
  }
  return names
}

/** Whether `name` starts with one of `verbs`. `is` and `has` are never verbs, so a predicate is getIs/getHas. */
export function getIsVerbFirst(name, verbs) {
  const first = getFirstWord(name)
  return first !== "is" && first !== "has" && verbs.has(first)
}

/** Whether a function `name` in `file` passes: a React component in a .tsx or .jsx file, or a verb-first name. */
export function getIsNamePassing({ name, file, verbs }) {
  return PASCAL.test(name) ? getIsComponentFile(file) : getIsVerbFirst(name, verbs)
}

function runCommand() {
  const args = process.argv.slice(2)
  const at = args.indexOf("--package")
  const manifestFile = at === -1 ? (existsSync("package.json") ? "package.json" : undefined) : args[at + 1]
  const files = at === -1 ? args : args.filter((_, index) => index !== at && index !== at + 1)
  const listed = readPinned(VERBS_FILE, VERBS_SHA256)
  const dictionaryText = readPinned(DICTIONARY_FILE, DICTIONARY_SHA256)
  if (listed === undefined || dictionaryText === undefined) {
    console.error(`VERBS PIN FAILED: naming-verbs.txt must be ${VERBS_SHA256} and wordnet-verbs.txt ${DICTIONARY_SHA256}`)
    process.exit(2)
  }
  const verbs = readVerbs(listed)
  const manifest = manifestFile === undefined ? {} : JSON.parse(readFileSync(manifestFile, "utf8"))
  const { verbs: added, errors } = readPackageVerbs(manifest, readVerbs(dictionaryText))
  for (const word of added) verbs.add(word)
  for (const error of errors) console.log(`NAMING CONFIG ${error}`)
  const ts = loadTypeScript(process.cwd())
  if (ts === undefined) {
    console.error("TYPESCRIPT NOT FOUND: run this from a package folder whose node_modules holds typescript")
    process.exit(2)
  }
  let checked = 0
  const failing = []
  for (const file of files) {
    for (const name of listFunctionNames({ file, text: readFileSync(file, "utf8"), ts })) {
      checked += 1
      if (!getIsNamePassing({ name, file, verbs })) failing.push(`${file}: ${name}`)
    }
  }
  for (const line of failing) console.log(`NOT VERB-FIRST ${line}`)
  console.log(`VERB-FIRST ${checked} checked, ${failing.length} failing`)
  process.exitCode = failing.length === 0 && errors.length === 0 ? 0 : 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) runCommand()
