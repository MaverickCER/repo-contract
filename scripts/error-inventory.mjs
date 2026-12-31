// Lists every place shipped code fails: each `throw`, each `Promise.reject(...)` and each `reject(...)` call in
// `src`, with its file, line, the enclosing function and what it raises. `--write` refreshes
// `.repo-contract/error-inventory.json`, keeping each site's catalog code; `--check` exits 1 when the file is stale
// or a site has no code. A site is matched to its earlier entry by file, function and message, not by line, so
// moving code keeps its code.
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import ts from "typescript"
import { getIsMain } from "./is-main.mjs"

export const INVENTORY = ".repo-contract/error-inventory.json"

/**
 * @param {string} dir - an absolute folder.
 * @returns {string[]} every `.ts` file below it, sorted, without declaration files.
 */
function listSourceFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts"),
    )
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort()
}

/**
 * @param {ts.Node} node - a node inside a function.
 * @returns {string} the name of the nearest named function, method or variable holding a function, or `(module)`.
 */
function findEnclosingName(node) {
  for (let at = node.parent; at !== undefined; at = at.parent) {
    if ((ts.isFunctionDeclaration(at) || ts.isMethodDeclaration(at)) && at.name !== undefined) {
      return at.name.getText()
    }
    if (ts.isVariableDeclaration(at) && ts.isIdentifier(at.name)) return at.name.text
    if (ts.isPropertyAssignment(at) && !ts.isComputedPropertyName(at.name)) return at.name.getText()
    if (ts.isClassDeclaration(at) && at.name !== undefined) return at.name.text
  }
  return "(module)"
}

/**
 * @param {ts.Expression | undefined} value - what is thrown or rejected with.
 * @returns {{ raises: string, message: string }} the class or form raised and the message's text, with each
 * substitution written `${}`.
 */
function describeValue(value) {
  if (value === undefined) return { raises: "(nothing)", message: "" }
  let target = value
  while (ts.isParenthesizedExpression(target) || ts.isAsExpression(target))
    target = target.expression
  if (ts.isCallExpression(target) && target.expression.getText() === "Object.assign") {
    target = target.arguments[0] ?? target
  }
  if (ts.isNewExpression(target)) {
    const first = target.arguments?.[0]
    return {
      raises: target.expression.getText(),
      message: first === undefined ? "" : readMessageText(first),
    }
  }
  if (ts.isCallExpression(target))
    return { raises: `${target.expression.getText()}()`, message: "" }
  if (ts.isObjectLiteralExpression(target)) {
    // The failure's text: `error`, the first of `errors`, or `rationale`.
    const said = target.properties.find(
      (property) =>
        ts.isPropertyAssignment(property) &&
        ["error", "errors", "rationale"].includes(property.name.getText()),
    )
    let text = said !== undefined && ts.isPropertyAssignment(said) ? said.initializer : undefined
    if (text !== undefined && ts.isArrayLiteralExpression(text)) text = text.elements[0]
    return { raises: "{ ok: false }", message: text === undefined ? "" : readMessageText(text) }
  }
  return { raises: `(value) ${target.getText()}`, message: "" }
}

/**
 * @param {ts.Expression} node - a message argument.
 * @returns {string} its literal text, with each substitution written `${}`; other expressions as written.
 */
function readMessageText(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  if (ts.isTemplateExpression(node)) {
    return node.head.text + node.templateSpans.map((span) => "${}" + span.literal.text).join("")
  }
  return node.getText()
}

/**
 * @param {string} root - the repository root.
 * @returns {{ file: string, line: number, function: string, form: string, raises: string, message: string }[]}
 * every failure site in `src`, in file and line order.
 */
export function scanSites(root) {
  const sites = []
  for (const file of listSourceFiles(path.join(root, "src"))) {
    const text = readFileSync(file, "utf8")
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
    const relative = path.relative(root, file).split(path.sep).join("/")
    const add = (node, form, value) => {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source))
      sites.push({
        file: relative,
        line: line + 1,
        function: findEnclosingName(node),
        form,
        ...describeValue(value),
      })
    }
    const visit = (node) => {
      if (ts.isThrowStatement(node)) add(node, "throw", node.expression)
      else if (ts.isCallExpression(node)) {
        const callee = node.expression.getText(source)
        if (callee === "Promise.reject") add(node, "Promise.reject", node.arguments[0])
        else if (callee === "reject") add(node, "reject", node.arguments[0])
      }
      // A result pair's failure half: an object literal with `ok: false` that a function returns or resolves.
      if (
        ts.isObjectLiteralExpression(node) &&
        node.properties.some(
          (property) =>
            ts.isPropertyAssignment(property) &&
            property.name.getText(source) === "ok" &&
            property.initializer.kind === ts.SyntaxKind.FalseKeyword,
        )
      ) {
        add(node, "result", node)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return sites
}

/**
 * @param {{ file: string, function: string, raises: string, message: string }} site - a failure site.
 * @returns {string} the key that finds the same site again after its line moves.
 */
function createSiteKey(site) {
  return [site.file, site.function, site.raises, site.message].join("\u0000")
}

/**
 * @param {string} file - the file to read.
 * @param {string} fallback - what to return when it cannot be read.
 * @returns {string} the file's text, or the fallback.
 */
function readOr(file, fallback) {
  try {
    return readFileSync(file, "utf8")
  } catch {
    return fallback
  }
}

/**
 * @param {string} root - the repository root.
 * @returns {{ sites: object[], text: string, uncoded: object[] }} the refreshed inventory, keeping each known
 * site's code and note, and the sites still without a code.
 */
export function refreshInventory(root) {
  // No inventory yet: every site starts without a code.
  const previous = JSON.parse(readOr(path.join(root, INVENTORY), '{"sites":[]}')).sites
  const known = new Map()
  for (const entry of previous) {
    const list = known.get(createSiteKey(entry)) ?? []
    list.push(entry)
    known.set(createSiteKey(entry), list)
  }
  const sites = scanSites(root).map((site) => {
    const earlier = known.get(createSiteKey(site))?.shift()
    return {
      ...site,
      code: earlier?.code ?? null,
      ...(earlier?.note === undefined ? {} : { note: earlier.note }),
    }
  })
  const text = `${JSON.stringify({ sites }, null, 2)}\n`
  return { sites, text, uncoded: sites.filter((site) => site.code === null) }
}

if (getIsMain(import.meta.url)) {
  const root = process.cwd()
  const { text, uncoded } = refreshInventory(root)
  if (process.argv.includes("--check")) {
    // A missing inventory is stale.
    const current = readOr(path.join(root, INVENTORY), "")
    if (current !== text)
      console.error(`${INVENTORY} is stale. Run: node scripts/error-inventory.mjs --write`)
    for (const site of uncoded)
      console.error(`${site.file}:${String(site.line)} has no catalog code.`)
    process.exitCode = current === text && uncoded.length === 0 ? 0 : 1
  } else if (process.argv.includes("--write")) {
    writeFileSync(path.join(root, INVENTORY), text)
    console.log(
      `${INVENTORY}: ${String(JSON.parse(text).sites.length)} sites, ${String(uncoded.length)} without a code.`,
    )
  } else {
    process.stdout.write(text)
  }
}
