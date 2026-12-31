#!/usr/bin/env node
// pollution-sites.v2: finds checks that run while a built-in prototype is polluted, in test files. Parse-only and
// self-contained: it needs only TypeScript's own package, passed by path, so any package can copy it unchanged.
//
// Usage: node pollution-sites.v2.cjs <typescript dir> <root> [--checks a,b,c*] [--helpers h1,h2] <file>...
//   --checks   the calls that assert or throw on a failed check; a name ending in * matches by prefix.
//              Default: expect, ok, expectOk, assert*, dataOf, errorOf, valueOf.
//   --helpers  the restoring helper's names. Default: withPollutedPrototype.
//
// A check is reported when it runs:
//   (1) inside a polluting call: the helper, or a local function that calls it (found to a fixed point), reading the
//       call's function arguments and any local function passed to it by name;
//   (a) inside a call of a local function that writes through a parameter, when that call passes a built-in
//       prototype for it (`planted(Object.prototype, …)`); and after such a call as in (d), unless the function
//       restores through that parameter itself;
//   (c) in a local function that any of the above calls, followed to a fixed point;
//   (d) after a direct write to a built-in prototype, in the same block, up to the statement that restores it; and
//       anywhere in a `try` block whose `finally` restores a built-in prototype. A local function that only writes
//       (pollute()) is a write where it is called, and one that only restores (clean()) is a restore. A local
//       function that writes directly and calls a parameter (polluted(name, value, work)) is a polluting call as in (1).
// A direct write that nothing later in its block restores is a finding too: the pollution outlives the test.
// Prototype writes: Object/Reflect defineProperty, defineProperties, set, setPrototypeOf, assign, an assignment
// through `X.prototype` (X a global constructor), `__proto__` or `Object.getPrototypeOf(…)`. Restores: delete or
// Reflect.deleteProperty through the same.
//
// Prints one line per site and one line per finding, every one (once per site), then
// "pollution sites: N, with a check inside: M, checks while polluted: K, unrestored writes: U". Exit 0 when K and U are
// both 0, 1 when either is not, and 2 when the arguments or a file cannot be read.
"use strict"
const fs = require("fs")
const path = require("path")

const args = process.argv.slice(2)
if (args.length < 3) {
  console.error("usage: pollution-sites.v2.cjs <typescript dir> <root> [--checks a,b*] [--helpers h] <file>...")
  process.exit(2)
}
let ts
try {
  ts = require(args[0])
} catch (error) {
  console.error(`cannot load TypeScript from ${args[0]}: ${error.message}`)
  process.exit(2)
}
const root = args[1]
let checkNames = ["expect", "ok", "expectOk", "assert*", "dataOf", "errorOf", "valueOf"]
let helperNames = ["withPollutedPrototype"]
const files = []
for (let i = 2; i < args.length; i++) {
  if (args[i] === "--checks") checkNames = (args[++i] ?? "").split(",").filter(Boolean)
  else if (args[i] === "--helpers") helperNames = (args[++i] ?? "").split(",").filter(Boolean)
  else files.push(args[i])
}
if (files.length === 0 || checkNames.length === 0 || helperNames.length === 0) {
  console.error("pollution-sites.v2: give at least one file, one check and one helper")
  process.exit(2)
}
const isCheckName = (name) =>
  checkNames.some((pattern) => (pattern.endsWith("*") ? name.startsWith(pattern.slice(0, -1)) : name === pattern))

const BUILT_INS = new Set(
  Object.getOwnPropertyNames(globalThis).filter((name) => {
    const value = Object.getOwnPropertyDescriptor(globalThis, name)?.value
    return typeof value === "function" && /^[A-Z]/.test(name)
  }),
)
const WRITERS = /^(Object|Reflect)\.(defineProperty|defineProperties|set|setPrototypeOf|assign)$/
const RESTORERS = /^Reflect\.deleteProperty$/

let sites = 0
let sitesWithCheck = 0
let findings = 0
let unrestoredWrites = 0
let unreadable = 0

function bare(node) {
  let inner = node
  while (
    ts.isParenthesizedExpression(inner) ||
    ts.isAsExpression(inner) ||
    ts.isSatisfiesExpression(inner) ||
    ts.isNonNullExpression(inner) ||
    ts.isTypeAssertionExpression(inner)
  )
    inner = inner.expression
  return inner
}

for (const file of files) {
  let text
  try {
    text = fs.readFileSync(path.join(root, file), "utf8")
  } catch (error) {
    console.log(`UNREADABLE ${file}: ${error.code ?? error.message}`)
    unreadable++
    continue
  }
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const where = (node) => `${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`

  const calleeName = (call) => {
    let e = bare(call.expression)
    while (ts.isPropertyAccessExpression(e) || ts.isCallExpression(e) || ts.isElementAccessExpression(e))
      e = bare(e.expression)
    return ts.isIdentifier(e) ? e.text : ""
  }
  // The name a call is a check by: its callee when that is a name, or the first name of a chain of names
  // (`assert.equal`). A call on a call's result (`expect(x).toBe(y)`) is not a second check.
  const checkNameOf = (call) => {
    let e = bare(call.expression)
    if (ts.isIdentifier(e)) return e.text
    while (ts.isPropertyAccessExpression(e)) e = bare(e.expression)
    return ts.isIdentifier(e) ? e.text : ""
  }
  const prototypeOf = (node) => {
    const inner = bare(node)
    if (ts.isPropertyAccessExpression(inner)) {
      const owner = bare(inner.expression)
      if (inner.name.text === "prototype" && ts.isIdentifier(owner) && BUILT_INS.has(owner.text)) return true
      if (inner.name.text === "__proto__") return true
    }
    if (ts.isElementAccessExpression(inner) && ts.isStringLiteral(inner.argumentExpression))
      return inner.argumentExpression.text === "__proto__"
    if (ts.isCallExpression(inner) && bare(inner.expression).getText(sf) === "Object.getPrototypeOf") return true
    return false
  }
  const chainTouchesPrototype = (node) => {
    let inner = bare(node)
    while (ts.isPropertyAccessExpression(inner) || ts.isElementAccessExpression(inner)) {
      if (prototypeOf(inner.expression)) return true
      inner = bare(inner.expression)
    }
    return false
  }

  // Local functions by name.
  const functions = new Map()
  const collect = (n) => {
    if (ts.isFunctionDeclaration(n) && n.name && n.body) functions.set(n.name.text, n)
    if (
      ts.isVariableDeclaration(n) &&
      ts.isIdentifier(n.name) &&
      n.initializer &&
      (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))
    )
      functions.set(n.name.text, n.initializer)
    ts.forEachChild(n, collect)
  }
  collect(sf)
  const bodyOf = (fn) => fn.body
  const walkCalls = (node, visit) => {
    const step = (n) => {
      if (ts.isCallExpression(n)) visit(n)
      ts.forEachChild(n, step)
    }
    if (node) step(node)
  }

  // (a) Parameter writers: a local function that writes through, or restores through, one of its parameters.
  const paramWriters = new Map()
  const selfRestoring = new Set()
  for (const [name, fn] of functions) {
    const params = fn.parameters.map((p) => (ts.isIdentifier(p.name) ? p.name.text : null))
    const written = new Set()
    const look = (n) => {
      if (ts.isCallExpression(n) && WRITERS.test(bare(n.expression).getText(sf)) && n.arguments[0]) {
        const first = bare(n.arguments[0])
        if (ts.isIdentifier(first) && params.includes(first.text)) written.add(params.indexOf(first.text))
      }
      if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
        let left = bare(n.left)
        while (ts.isPropertyAccessExpression(left) || ts.isElementAccessExpression(left)) {
          const owner = bare(left.expression)
          if (ts.isIdentifier(owner) && params.includes(owner.text)) written.add(params.indexOf(owner.text))
          left = owner
        }
      }
      ts.forEachChild(n, look)
    }
    if (fn.body) look(fn.body)
    if (written.size > 0) paramWriters.set(name, written)
    let restores = false
    const seekRestore = (n) => {
      if (ts.isCallExpression(n) && RESTORERS.test(bare(n.expression).getText(sf)) && n.arguments[0]) {
        const first = bare(n.arguments[0])
        if (ts.isIdentifier(first) && params.includes(first.text)) restores = true
      }
      if (ts.isDeleteExpression(n)) {
        let e = bare(n.expression)
        while (ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e)) e = bare(e.expression)
        if (ts.isIdentifier(e) && params.includes(e.text)) restores = true
      }
      if (!restores) ts.forEachChild(n, seekRestore)
    }
    if (written.size > 0 && fn.body) seekRestore(fn.body)
    if (restores) selfRestoring.add(name)
  }
  const isPollutingWriterCall = (call) => {
    if (!ts.isIdentifier(bare(call.expression))) return false
    const indexes = paramWriters.get(bare(call.expression).text)
    return indexes !== undefined && [...indexes].some((i) => call.arguments[i] && prototypeOf(call.arguments[i]))
  }

  // Direct prototype writes and restores anywhere inside a node, not looking into nested functions.
  const hasDirect = (node, test) => {
    let yes = false
    const look = (n) => {
      if (test(n)) yes = true
      if (!yes && !ts.isFunctionLike(n)) ts.forEachChild(n, look)
    }
    if (node) ts.forEachChild(node, look)
    return yes
  }
  const isWriteNode = (n) =>
    (ts.isCallExpression(n) && WRITERS.test(bare(n.expression).getText(sf)) && n.arguments[0] !== undefined && prototypeOf(n.arguments[0])) ||
    (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment && chainTouchesPrototype(n.left))
  const isRestoreNode = (n) =>
    (ts.isDeleteExpression(n) && chainTouchesPrototype(n.expression)) ||
    (ts.isCallExpression(n) && RESTORERS.test(bare(n.expression).getText(sf)) && n.arguments[0] !== undefined && prototypeOf(n.arguments[0]))
  const callsOwnParameter = (fn) => {
    const params = new Set(fn.parameters.map((q) => (ts.isIdentifier(q.name) ? q.name.text : "")).filter(Boolean))
    return hasDirect(fn.body, (n) => ts.isCallExpression(n) && ts.isIdentifier(bare(n.expression)) && params.has(bare(n.expression).text))
  }
  // Split helpers: a local function that writes and runs no callback of its own (pollute()) acts as a write where it
  // is called; one that restores (clean()) acts as a restore.
  const writerFunctions = new Set()
  const restorerFunctions = new Set()
  for (const [name, fn] of functions) {
    const writes = hasDirect(fn.body, isWriteNode)
    const restores = hasDirect(fn.body, isRestoreNode)
    if (writes && !restores && !callsOwnParameter(fn)) writerFunctions.add(name)
    if (restores && !writes) restorerFunctions.add(name)
  }

  // (1) Polluting functions: the helpers; local functions that write a prototype directly and call a parameter
  // (polluted(name, value, work)); and local functions that call one of these, to a fixed point.
  const polluting = new Set(helperNames)
  for (const [name, fn] of functions) if (hasDirect(fn.body, isWriteNode) && callsOwnParameter(fn)) polluting.add(name)
  for (let grew = true; grew; ) {
    grew = false
    for (const [name, fn] of functions) {
      if (polluting.has(name)) continue
      let calls = false
      walkCalls(bodyOf(fn), (c) => {
        if (polluting.has(calleeName(c)) && ts.isIdentifier(bare(c.expression))) calls = true
      })
      if (calls) {
        polluting.add(name)
        grew = true
      }
    }
  }
  const pollutingBodies = new Set([...polluting].map((n) => functions.get(n)).filter(Boolean))
  const insidePollutingBody = (n) => {
    for (let p = n.parent; p; p = p.parent) if (pollutingBodies.has(p)) return true
    return false
  }

  // (c) Checks reached from a node: direct check calls, and those in local functions it calls or names, to a fixed
  // point. Each finding names the check and the path that reaches it.
  const checksFrom = (start, origin) => {
    const found = []
    const seen = new Set()
    const queue = [{ node: start, via: "" }]
    while (queue.length > 0) {
      const { node, via } = queue.shift()
      const step = (n) => {
        if (ts.isCallExpression(n)) {
          const name = checkNameOf(n)
          if (name !== "" && isCheckName(name) && !polluting.has(name)) found.push(`${name} at ${where(n)}${via}`)
          const callee = bare(n.expression)
          if (ts.isIdentifier(callee) && functions.has(callee.text) && !polluting.has(callee.text) && !seen.has(callee.text)) {
            seen.add(callee.text)
            queue.push({ node: bodyOf(functions.get(callee.text)), via: `${via} via ${callee.text}()` })
          }
        }
        if (ts.isIdentifier(n) && functions.has(n.text) && !seen.has(n.text) && n.parent && ts.isCallExpression(n.parent) && n.parent.arguments.includes(n)) {
          seen.add(n.text)
          queue.push({ node: bodyOf(functions.get(n.text)), via: `${via} via ${n.text}` })
        }
        ts.forEachChild(n, step)
      }
      if (node) step(node)
    }
    return found
  }
  // A check is reported once per site, however many paths from that site reach it.
  const reported = new Set()
  const report = (kind, node, all) => {
    sites++
    console.log(`site ${kind} ${where(node)}`)
    const found = all.filter((f) => {
      const at = `${f.split(" ").slice(0, 3).join(" ")} ${where(node)}`
      if (reported.has(at)) return false
      reported.add(at)
      return true
    })
    if (found.length > 0) sitesWithCheck++
    for (const f of found) {
      findings++
      console.log(`CHECK WHILE POLLUTED ${f} (site ${kind} ${where(node)})`)
    }
  }

  // Restores: delete or Reflect.deleteProperty through a built-in prototype. A parameter writer that restores through
  // its own parameter ends its pollution itself, so nothing after its call runs polluted.
  const isRestore = (statement) => {
    let yes = false
    const look = (n) => {
      if (ts.isDeleteExpression(n) && chainTouchesPrototype(n.expression)) yes = true
      if (ts.isCallExpression(n) && RESTORERS.test(bare(n.expression).getText(sf)) && n.arguments[0] && prototypeOf(n.arguments[0])) yes = true
      if (ts.isCallExpression(n) && ts.isIdentifier(bare(n.expression)) && restorerFunctions.has(bare(n.expression).text)) yes = true
      if (!yes) ts.forEachChild(n, look)
    }
    look(statement)
    return yes
  }
  // A write is direct when an expression or variable statement makes it; a loop, if or try holding one is visited as
  // its own block instead.
  const isDirectWrite = (statement) => {
    if (!ts.isExpressionStatement(statement) && !ts.isVariableStatement(statement)) return false
    let yes = false
    const look = (n) => {
      if (ts.isCallExpression(n) && WRITERS.test(bare(n.expression).getText(sf)) && n.arguments[0] && prototypeOf(n.arguments[0])) yes = true
      if (ts.isCallExpression(n) && isPollutingWriterCall(n) && !selfRestoring.has(bare(n.expression).text)) yes = true
      if (ts.isCallExpression(n) && ts.isIdentifier(bare(n.expression)) && writerFunctions.has(bare(n.expression).text)) yes = true
      if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment && chainTouchesPrototype(n.left)) yes = true
      if (!yes && !ts.isFunctionLike(n)) ts.forEachChild(n, look)
    }
    look(statement)
    return yes
  }

  const visit = (node) => {
    // (1) A polluting call outside a polluting function's own body.
    if (ts.isCallExpression(node) && ts.isIdentifier(bare(node.expression)) && polluting.has(bare(node.expression).text) && !insidePollutingBody(node)) {
      const found = []
      for (const arg of node.arguments) found.push(...checksFrom(arg, node))
      report(bare(node.expression).text, node, found)
    }
    // (a) A parameter writer given a built-in prototype: its function arguments run polluted.
    if (ts.isCallExpression(node) && isPollutingWriterCall(node) && !insidePollutingBody(node)) {
      const found = []
      for (const arg of node.arguments) if (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg) || ts.isIdentifier(arg)) found.push(...checksFrom(arg, node))
      report(`${bare(node.expression).text}(prototype)`, node, found)
    }
    // (d) Statements after a direct write, up to the restore, in the same block.
    if ((ts.isBlock(node) || ts.isSourceFile(node)) && !insidePollutingBody(node) && !paramWritersBody(node)) {
      const statements = node.statements
      for (let i = 0; i < statements.length; i++) {
        if (!isDirectWrite(statements[i])) continue
        const found = []
        let restored = false
        for (let j = i + 1; j < statements.length; j++) {
          if (ts.isTryStatement(statements[j]) && statements[j].finallyBlock && isRestore(statements[j].finallyBlock)) {
            found.push(...checksFrom(statements[j].tryBlock, statements[j]))
            restored = true
            break
          }
          if (isRestore(statements[j])) {
            restored = true
            break
          }
          if (isDirectWrite(statements[j])) {
            restored = true // the next write's own window carries on from here
            break
          }
          found.push(...checksFrom(statements[j], statements[j]))
        }
        report("direct-write", statements[i], found)
        if (!restored && !writerBodies.has(node) && ![...functions.values()].some((fn) => fn.body === node && writerFunctions.has(nameOf(fn)))) {
          unrestoredWrites++
          console.log(`UNRESTORED WRITE ${where(statements[i])}: nothing in its block restores it, so it outlives the test`)
        }
      }
    }
    // (d) A try whose finally restores: its block runs polluted.
    if (ts.isTryStatement(node) && node.finallyBlock && isRestore(node.finallyBlock) && !insidePollutingBody(node) && !paramWritersBody(node)) {
      const block = node.parent
      const index = block && block.statements ? block.statements.indexOf(node) : -1
      // Already covered when an earlier statement of the block writes and nothing between restores.
      let precededByWrite = false
      for (let k = index - 1; k >= 0 && !isRestore(block.statements[k]); k--)
        if (isDirectWrite(block.statements[k])) {
          precededByWrite = true
          break
        }
      if (!precededByWrite) report("try-finally-restore", node, checksFrom(node.tryBlock, node))
    }
    ts.forEachChild(node, visit)
  }
  const writerBodies = new Set([...paramWriters.keys()].map((n) => functions.get(n)?.body).filter(Boolean))
  const nameOf = (fn) => [...functions.entries()].find(([, f]) => f === fn)?.[0] ?? ""
  function paramWritersBody(n) {
    for (let p = n; p; p = p.parent) if (writerBodies.has(p) || [...writerFunctions].some((w) => functions.get(w)?.body === p)) return true
    return false
  }
  visit(sf)
}

console.log(`pollution sites: ${sites}, with a check inside: ${sitesWithCheck}, checks while polluted: ${findings}, unrestored writes: ${unrestoredWrites}`)
process.exit(unreadable > 0 ? 2 : findings + unrestoredWrites === 0 ? 0 : 1)
