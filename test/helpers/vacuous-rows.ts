import * as ts from "typescript"

/**
 * One loop in a test file that can let a row through without asserting anything.
 * - `skip`: a `continue`, `break` or `return` leaves the row before any `expect` in its block ran.
 * - `conditional`: the row's only assertions sit inside an `if` or a `?:` with no asserting other branch.
 * - `unguarded-collection`: the loop reads a collection built at run time (findings, events, files) with
 *   no `expectNonEmpty` around it and no length assertion just before it, so an empty one asserts nothing.
 */
export interface VacuousRow {
  readonly file: string
  readonly line: number
  /** The loop's header with whitespace collapsed: the key an exemption names. */
  readonly header: string
  readonly kinds: readonly ("skip" | "conditional" | "unguarded-collection")[]
}

const LENGTH_MATCHERS =
  "toHaveLength|toBeGreaterThan|toBeGreaterThanOrEqual|toBe|toEqual|toStrictEqual|toHaveSize"

function getIsExpectCall(node: ts.Node): boolean {
  return ts.isCallExpression(node) && /^expect\b/.test(node.expression.getText())
}

function getHasExpect(node: ts.Node): boolean {
  if (getIsExpectCall(node)) return true
  return ts.forEachChild(node, (child) => (getHasExpect(child) ? true : undefined)) === true
}

function getIsLoop(node: ts.Node): boolean {
  return (
    ts.isForOfStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isForStatement(node) ||
    ts.isWhileStatement(node) ||
    ts.isDoStatement(node)
  )
}

/** A literal table: an array or object literal, written here or bound to a local name in this file. */
function getIsLiteralTable(expression: ts.Expression, file: ts.SourceFile): boolean {
  if (ts.isArrayLiteralExpression(expression) || ts.isObjectLiteralExpression(expression))
    return true
  if (ts.isAsExpression(expression) || ts.isSatisfiesExpression(expression)) {
    return getIsLiteralTable(expression.expression, file)
  }
  if (
    ts.isCallExpression(expression) &&
    /^Object\.(?:entries|keys|values)$/.test(expression.expression.getText()) &&
    expression.arguments[0] !== undefined
  ) {
    return getIsLiteralTable(expression.arguments[0], file)
  }
  if (ts.isIdentifier(expression)) {
    let literal = false
    const visit = (node: ts.Node): void => {
      if (
        ts.isVariableDeclaration(node) &&
        node.name.getText() === expression.text &&
        node.initializer !== undefined &&
        !ts.isIdentifier(node.initializer) &&
        getIsLiteralTable(node.initializer, file)
      ) {
        literal = true
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
    return literal
  }
  return false
}

function getIsGuarded(expression: ts.Expression): boolean {
  return ts.isCallExpression(expression) && expression.expression.getText() === "expectNonEmpty"
}

/** True when a statement before `loop` in its block asserts the collection's length or contents. */
function getHasLengthAssertionBefore(loop: ts.Node, collection: string): boolean {
  let statement: ts.Node = loop
  while (!ts.isBlock(statement.parent) && !ts.isSourceFile(statement.parent)) {
    statement = statement.parent
  }
  const siblings = statement.parent.statements
  const index = siblings.indexOf(statement as ts.Statement)
  const escaped = collection.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const pattern = new RegExp(
    `expect\\(\\s*${escaped}(?:\\.length|\\.size)?\\s*[,)][\\s\\S]*\\.(?:${LENGTH_MATCHERS})\\(`,
  )
  return siblings.slice(0, index).some((sibling) => pattern.test(sibling.getText()))
}

/** True when the block holding `node` has an `expect` in a statement before it. */
function getIsAssertedEarlierInBlock(node: ts.Node): boolean {
  let statement: ts.Node = node
  while (!ts.isBlock(statement.parent) && !ts.isSourceFile(statement.parent)) {
    if (ts.isIfStatement(statement.parent) || getIsLoop(statement.parent)) return false
    statement = statement.parent
  }
  const siblings = statement.parent.statements
  return siblings.slice(0, siblings.indexOf(statement as ts.Statement)).some(getHasExpect)
}

/** An `if` with no `else` whose branch asserts and then leaves the row: both of its paths assert when the code after it does. */
function getIsAssertThenLeave(statement: ts.IfStatement): boolean {
  const branch = statement.thenStatement
  const last = ts.isBlock(branch) ? branch.statements.at(-1) : branch
  return (
    statement.elseStatement === undefined &&
    getHasExpect(branch) &&
    last !== undefined &&
    (ts.isReturnStatement(last) || ts.isContinueStatement(last))
  )
}

/** True when an `expect` runs on every path through the row body. */
function getHasUnconditionalExpect(body: ts.Node): boolean {
  if (!ts.isBlock(body)) return getIsExpectCall(body) || getHasExpect(body)
  for (const statement of body.statements) {
    if (ts.isExpressionStatement(statement) && getHasExpect(statement)) return true
    if (ts.isIfStatement(statement) && getIsAssertThenLeave(statement)) continue
    if (ts.isIfStatement(statement) || getIsLoop(statement) || ts.isReturnStatement(statement)) {
      return false
    }
  }
  return false
}

function readKinds(body: ts.Node): VacuousRow["kinds"][number][] {
  const kinds = new Set<VacuousRow["kinds"][number]>()
  const always = getHasUnconditionalExpect(body)
  const visit = (node: ts.Node, inNestedLoop: boolean): void => {
    if (node !== body && ts.isFunctionLike(node)) return
    // A return leaves the row from any depth; a continue or break inside a nested loop leaves only
    // that loop's iteration.
    const leavesRow =
      ts.isReturnStatement(node) ||
      (!inNestedLoop && (ts.isContinueStatement(node) || ts.isBreakStatement(node)))
    if (leavesRow && !getIsAssertedEarlierInBlock(node)) kinds.add("skip")
    if (!always) {
      if (
        ts.isIfStatement(node) &&
        getHasExpect(node.thenStatement) &&
        (node.elseStatement === undefined || !getHasExpect(node.elseStatement))
      ) {
        kinds.add("conditional")
      }
      if (
        ts.isConditionalExpression(node) &&
        getHasExpect(node.whenTrue) !== getHasExpect(node.whenFalse)
      ) {
        kinds.add("conditional")
      }
    }
    ts.forEachChild(node, (child) => {
      visit(child, inNestedLoop || (node !== body && getIsLoop(node)))
    })
  }
  ts.forEachChild(body, (child) => {
    visit(child, false)
  })
  return [...kinds]
}

/**
 * Lists the loops in one test file's source that can pass a row without asserting.
 * @param source - The file's text.
 * @param fileName - The repo-relative path reported for each row.
 * @returns Every such loop, in source order.
 */
export function findVacuousRows(source: string, fileName: string): VacuousRow[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true)
  const rows: VacuousRow[] = []
  const lineOf = (node: ts.Node) => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
  const headerOf = (from: ts.Node, to: ts.Node) =>
    source.slice(from.getStart(file), to.getStart(file)).replace(/\s+/g, " ").trim()
  const visit = (node: ts.Node): void => {
    let body: ts.Node | undefined
    let collection: ts.Expression | undefined
    let header = ""
    if (ts.isForOfStatement(node) || ts.isForInStatement(node)) {
      body = node.statement
      collection = ts.isForOfStatement(node) ? node.expression : undefined
      header = headerOf(node, node.statement)
    } else if (ts.isForStatement(node) || ts.isWhileStatement(node)) {
      body = node.statement
      header = headerOf(node, node.statement)
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression
      const callback = ts.isPropertyAccessExpression(callee) ? node.arguments[0] : node.arguments[1]
      const isForEach = ts.isPropertyAccessExpression(callee) && callee.name.text === "forEach"
      const isEach =
        ts.isCallExpression(callee) &&
        /^(?:it|test|describe)(?:\.(?:concurrent|skip|only))?\.each$/.test(
          callee.expression.getText(),
        )
      if (
        (isForEach || isEach) &&
        callback !== undefined &&
        (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))
      ) {
        body = callback.body
        if (isForEach && ts.isPropertyAccessExpression(callee)) collection = callee.expression
        header = (isEach ? callee.getText() : `${callee.getText()}(...)`)
          .replace(/\s+/g, " ")
          .slice(0, 120)
      }
    }
    if (body !== undefined && getHasExpect(body)) {
      const kinds = readKinds(body)
      if (
        collection !== undefined &&
        !getIsGuarded(collection) &&
        !getIsLiteralTable(collection, file) &&
        !getHasLengthAssertionBefore(node, collection.getText())
      ) {
        kinds.push("unguarded-collection")
      }
      if (kinds.length > 0) rows.push({ file: fileName, line: lineOf(node), header, kinds })
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return rows
}
