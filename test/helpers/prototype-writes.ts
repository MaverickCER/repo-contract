// Finds every write to a built-in prototype in a test file: a define, delete, set, assign or update (`++`, `--`) whose
// target is `<global constructor>.prototype` (also as `Object["prototype"]` or `globalThis.Object.prototype`),
// `<anything>.constructor.prototype`, a `__proto__` (named by a string or a template literal),
// `Object.getPrototypeOf(…)` or `Reflect.getPrototypeOf(…)`, or a name bound to one of those, such as
// `const OP = Object.prototype as Record<string, unknown>` or `const { prototype } = Object`; a writer reached through
// `.call`, `.apply` or `.bind`; a prototype handed to a call that may write to it or kept in a list or an object; and
// an assignment to `__proto__` itself, which sets a prototype.
// The package's pollution meta test allows them only in its copy of polluted-prototype.ts, which restores before any
// assertion runs, and in the plan given to the `runWithPollutedPrototype` imported from it. This reads syntax only.
// This file is a fleet copy (pollution v6): copy it byte for byte, never edit it.
import * as ts from "typescript"

/** One write: the file, its 1-based line, and its shape, such as `Object.defineProperty(Object.prototype)`. */
export interface PrototypeWrite {
  readonly file: string
  readonly line: number
  readonly shape: string
}

/**
 * The global constructors whose prototype every object in the realm may inherit from. A fixed list, so the rows are the
 * same on every Node version and in every environment: each capitalized global constructor of Node.js 22, 24 and 26,
 * getters included, and the core DOM constructors a browser test environment adds.
 */
const BUILT_INS: ReadonlySet<string> = new Set(
  [
    "AbortController AbortSignal AggregateError Array ArrayBuffer AsyncDisposableStack BigInt BigInt64Array",
    "BigUint64Array Blob Boolean BroadcastChannel Buffer ByteLengthQueuingStrategy CloseEvent CompressionStream",
    "CountQueuingStrategy Crypto CryptoKey CustomEvent DOMException DataView Date DecompressionStream",
    "DisposableStack Error ErrorEvent EvalError Event EventTarget File FinalizationRegistry Float16Array",
    "Float32Array Float64Array FormData Function Headers Int16Array Int32Array Int8Array Iterator Map",
    "MessageChannel MessageEvent MessagePort Navigator Number Object Performance PerformanceEntry PerformanceMark",
    "PerformanceMeasure PerformanceObserver PerformanceObserverEntryList PerformanceResourceTiming Promise Proxy",
    "QuotaExceededError RangeError ReadableByteStreamController ReadableStream ReadableStreamBYOBReader",
    "ReadableStreamBYOBRequest ReadableStreamDefaultController ReadableStreamDefaultReader ReferenceError RegExp",
    "Request Response Set SharedArrayBuffer Storage String SubtleCrypto SuppressedError Symbol SyntaxError",
    "TextDecoder TextDecoderStream TextEncoder TextEncoderStream TransformStream TransformStreamDefaultController",
    "TypeError URIError URL URLPattern URLSearchParams Uint16Array Uint32Array Uint8Array Uint8ClampedArray",
    "WeakMap WeakRef WeakSet WebSocket WritableStream WritableStreamDefaultController WritableStreamDefaultWriter",
    // The DOM core.
    "Attr CSSStyleDeclaration CSSStyleSheet CharacterData Comment DOMParser Document DocumentFragment Element",
    "FocusEvent HTMLCollection HTMLElement History InputEvent IntersectionObserver KeyboardEvent Location",
    "MouseEvent MutationObserver NamedNodeMap Node NodeList PointerEvent ResizeObserver ShadowRoot Text Window",
    "XMLHttpRequest",
  ]
    .join(" ")
    .split(" "),
)

/** The names the global object goes by, so `globalThis.Object.prototype` is `Object.prototype`. */
const GLOBALS: ReadonlySet<string> = new Set(["globalThis", "global", "self", "window"])

/** The files the helper is imported from: any path ending in `polluted-prototype`, with or without an extension. */
const HELPER_MODULE = /(^|\/)polluted-prototype(\.[cm]?[jt]s)?$/

/**
 * Calls that only read what they are given, or that create a new object from it. A prototype passed to any other
 * call is reported, since the callee may write to it, as a local `pollute(target, …)` does. `vi.spyOn` is left out
 * on purpose: vitest restores spies, and a spy is not a value another test can read.
 */
const READERS =
  /^(Object\.(getOwnPropertyDescriptors?|getOwnPropertyNames|getOwnPropertySymbols|keys|values|entries|getPrototypeOf|isFrozen|isSealed|isExtensible|hasOwn|create|is)|Reflect\.(getOwnPropertyDescriptor|ownKeys|get|has|getPrototypeOf|isExtensible)|expect|vi\.spyOn|String|JSON\.stringify|inspect)$|\.(isPrototypeOf|hasOwnProperty|propertyIsEnumerable|toString|toBe|toEqual|toStrictEqual|has|includes|indexOf)$/

const WRITERS =
  /^(Object|Reflect)\.(defineProperty|defineProperties|deleteProperty|set|setPrototypeOf|assign)$/

/**
 * @param node - An expression.
 * @returns `node` without the parentheses, casts, `satisfies` and non-null marks around it.
 */
function stripWrappers(node: ts.Expression): ts.Expression {
  let inner = node
  while (
    ts.isParenthesizedExpression(inner) ||
    ts.isAsExpression(inner) ||
    ts.isSatisfiesExpression(inner) ||
    ts.isNonNullExpression(inner) ||
    ts.isTypeAssertionExpression(inner)
  ) {
    inner = inner.expression
  }
  return inner
}

/**
 * @param node - A property name or an element access's argument.
 * @returns The name it gives, when it is an identifier, a string or a template literal with no substitutions.
 */
function readKeyText(node: ts.Node): string | undefined {
  if (
    ts.isIdentifier(node) ||
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node)
  ) {
    return node.text
  }
  return undefined
}

/**
 * @param node - A property access or an element access.
 * @returns The member name it reads, when written as a name or a literal; undefined for anything else.
 */
function readMemberName(node: ts.Expression): string | undefined {
  if (ts.isPropertyAccessExpression(node)) return node.name.text
  if (ts.isElementAccessExpression(node)) return readKeyText(node.argumentExpression)
  return undefined
}

/**
 * @param node - An expression.
 * @returns The global constructor `node` names, as `Object` or `globalThis.Object` (or `globalThis["Object"]`) do.
 */
function findBuiltIn(node: ts.Expression): string | undefined {
  const inner = stripWrappers(node)
  if (ts.isIdentifier(inner)) return BUILT_INS.has(inner.text) ? inner.text : undefined
  if (!ts.isPropertyAccessExpression(inner) && !ts.isElementAccessExpression(inner))
    return undefined
  const owner = stripWrappers(inner.expression)
  const name = readMemberName(inner)
  return ts.isIdentifier(owner) &&
    GLOBALS.has(owner.text) &&
    name !== undefined &&
    BUILT_INS.has(name)
    ? name
    : undefined
}

/**
 * @param node - An expression.
 * @param file - Its source file.
 * @param aliases - Each name bound to a prototype, with the prototype it names.
 * @returns The prototype `node` names, as text, or undefined when it names none.
 */
function findPrototype(
  node: ts.Expression,
  file: ts.SourceFile,
  aliases: ReadonlyMap<string, string> = new Map(),
): string | undefined {
  const inner = stripWrappers(node)
  if (ts.isIdentifier(inner)) {
    const target = aliases.get(inner.text)
    return target === undefined ? undefined : `alias ${inner.text} (${target})`
  }
  const name = readMemberName(inner)
  if (name === "__proto__") return "__proto__"
  if (
    name === "prototype" &&
    (ts.isPropertyAccessExpression(inner) || ts.isElementAccessExpression(inner))
  ) {
    const owner = stripWrappers(inner.expression)
    const constructor = findBuiltIn(owner)
    if (constructor !== undefined) return `${constructor}.prototype`
    // `({}).constructor.prototype` is Object.prototype; any `.constructor.prototype` may be a built-in's.
    if (readMemberName(owner) === "constructor") return "constructor.prototype"
  }
  if (ts.isCallExpression(inner)) {
    const callee = stripWrappers(inner.expression).getText(file)
    if (callee === "Object.getPrototypeOf" || callee === "Reflect.getPrototypeOf") {
      return `${callee}()`
    }
  }
  return undefined
}

/**
 * @param node - The left side of an assignment, or the operand of `delete`.
 * @param file - Its source file.
 * @param aliases - Each name bound to a prototype.
 * @returns The prototype a member chain such as `Object.prototype.x` or `(Object.prototype as T)["x"]` writes
 *   through, or undefined.
 */
function findChainTarget(
  node: ts.Expression,
  file: ts.SourceFile,
  aliases: ReadonlyMap<string, string>,
): string | undefined {
  let inner = stripWrappers(node)
  while (ts.isPropertyAccessExpression(inner) || ts.isElementAccessExpression(inner)) {
    const target = findPrototype(inner.expression, file, aliases)
    if (target !== undefined) return target
    inner = stripWrappers(inner.expression)
  }
  return undefined
}

/**
 * The names `source` calls the helper by: `runWithPollutedPrototype` as imported from a `polluted-prototype` module,
 * under its own name or an alias, or `<namespace>.runWithPollutedPrototype`. A function of the same name defined in the
 * file, or imported from anywhere else, is not the helper.
 * @param source - The file.
 * @returns Each callee text that calls the helper.
 */
function findHelperCallees(source: ts.SourceFile): ReadonlySet<string> {
  const callees = new Set<string>()
  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      !HELPER_MODULE.test(statement.moduleSpecifier.text) ||
      statement.importClause === undefined
    ) {
      continue
    }
    const bindings = statement.importClause.namedBindings
    if (bindings === undefined) continue
    if (ts.isNamespaceImport(bindings)) {
      callees.add(`${bindings.name.text}.runWithPollutedPrototype`)
      continue
    }
    for (const element of bindings.elements) {
      const imported = element.propertyName ?? element.name
      // A type-only import cannot be called, so the compiler refuses it before this matters.
      if (readKeyText(imported) === "runWithPollutedPrototype") {
        callees.add(element.name.text)
      }
    }
  }
  return callees
}

/**
 * @param node - A node.
 * @param file - Its source file.
 * @param helpers - The callee texts that call the imported helper.
 * @returns True when `node` sits inside the first argument of a call to the imported helper: the plan it restores.
 */
function getIsInPlan(node: ts.Node, file: ts.SourceFile, helpers: ReadonlySet<string>): boolean {
  for (let at: ts.Node = node; !ts.isSourceFile(at); at = at.parent) {
    const parent = at.parent
    if (!ts.isCallExpression(parent)) continue
    if (helpers.has(stripWrappers(parent.expression).getText(file)))
      return parent.arguments[0] === at
  }
  return false
}

/**
 * @param node - A call.
 * @param file - Its source file.
 * @returns The function the call reaches and the arguments that function receives. For `f.call(self, a)` and
 *   `f.bind(self, a)` that is `f` with `a`; for `f.apply(self, [a])` it is `f` with the listed `a`, or none when the
 *   list is not written out. Any other call reaches its own callee with its own arguments.
 */
function resolveReachedCall(
  node: ts.CallExpression,
  file: ts.SourceFile,
): {
  readonly callee: string
  readonly via: string
  readonly args: readonly ts.Expression[]
} {
  const expression = stripWrappers(node.expression)
  const own = {
    callee: expression.getText(file),
    via: "",
    args: node.arguments,
  }
  if (!ts.isPropertyAccessExpression(expression)) return own
  const how = expression.name.text
  if (how !== "call" && how !== "apply" && how !== "bind") return own
  const callee = stripWrappers(expression.expression).getText(file)
  if (how !== "apply") return { callee, via: `.${how}`, args: node.arguments.slice(1) }
  const list = node.arguments[1] === undefined ? undefined : stripWrappers(node.arguments[1])
  const args =
    list !== undefined && ts.isArrayLiteralExpression(list)
      ? list.elements.filter((element) => !ts.isSpreadElement(element))
      : []
  return { callee, via: ".apply", args }
}

/**
 * @param node - A node.
 * @returns True for `++` or `--`, before or after its operand.
 */
function getIsUpdate(node: ts.Node): node is ts.PrefixUnaryExpression | ts.PostfixUnaryExpression {
  return (
    (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
    (node.operator === ts.SyntaxKind.PlusPlusToken ||
      node.operator === ts.SyntaxKind.MinusMinusToken)
  )
}

/**
 * @param kind - An operator.
 * @returns True for `=`, a compound assignment, and `||=`, `&&=` and `??=`, which TypeScript's assignment range holds.
 */
function getIsAssignment(kind: ts.SyntaxKind): boolean {
  return kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment
}

/**
 * @param node - A declaration or an assignment.
 * @param file - Its source file.
 * @param aliases - Each name bound to a prototype.
 * @returns Each name it binds to a prototype, with the prototype: `const P = Object.prototype`, `P = Q` for a bound
 *   `Q`, and `const { prototype: P } = Object`. Empty for any other node.
 */
function listPrototypeBindings(
  node: ts.Node,
  file: ts.SourceFile,
  aliases: ReadonlyMap<string, string>,
): readonly { readonly name: string; readonly target: string }[] {
  if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name)) {
    const constructor = node.initializer === undefined ? undefined : findBuiltIn(node.initializer)
    if (constructor === undefined) return []
    return node.name.elements.flatMap((element) =>
      element.dotDotDotToken === undefined &&
      ts.isIdentifier(element.name) &&
      readKeyText(element.propertyName ?? element.name) === "prototype"
        ? [{ name: element.name.text, target: `${constructor}.prototype` }]
        : [],
    )
  }
  const bound = readBinding(node)
  if (bound === undefined || aliases.has(bound.name)) return []
  const target = findPrototype(bound.value, file, aliases)
  if (target === undefined) return []
  return [
    {
      name: bound.name,
      target: target.startsWith("alias ")
        ? (aliases.get(stripWrappers(bound.value).getText(file)) ?? target)
        : target,
    },
  ]
}

/**
 * @param node - A declaration or an assignment.
 * @returns The name it binds and the value bound, or undefined for any other node.
 */
function readBinding(
  node: ts.Node,
): { readonly name: string; readonly value: ts.Expression } | undefined {
  if (
    ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) &&
    node.initializer !== undefined
  ) {
    return { name: node.name.text, value: node.initializer }
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    const left = stripWrappers(node.left)
    if (ts.isIdentifier(left)) return { name: left.text, value: node.right }
  }
  return undefined
}

/**
 * Every name in `source` bound to a prototype, by a declaration or a plain assignment, with the prototype it names. A
 * name bound to such a name is followed too. Names are matched across the whole file, so a name reused for something
 * else is reported as well: rename it.
 * @param source - The file.
 * @returns Each bound name, with the prototype it names.
 */
function findAliases(source: ts.SourceFile): Map<string, string> {
  const aliases = new Map<string, string>()
  let grew = true
  while (grew) {
    grew = false
    const visit = (node: ts.Node): void => {
      for (const { name, target } of listPrototypeBindings(node, source, aliases)) {
        if (aliases.has(name)) continue
        aliases.set(name, target)
        grew = true
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return aliases
}

/**
 * Every prototype write in `text`, in source order.
 * @param file - The name the rows carry, relative to the package root.
 * @param text - The file's source.
 * @returns One row per write.
 * @example
 * findPrototypeWrites("a.ts", "Object.prototype.x = 1") // [{ file: "a.ts", line: 1, shape: "assign Object.prototype" }]
 */
export function findPrototypeWrites(file: string, text: string): PrototypeWrite[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const aliases = findAliases(source)
  const helpers = findHelperCallees(source)
  const writes: PrototypeWrite[] = []
  const add = (node: ts.Node, shape: string): void => {
    writes.push({
      file,
      line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
      shape,
    })
  }
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      // `Object.defineProperty.call(null, Object.prototype, …)` writes as `Object.defineProperty(Object.prototype, …)`.
      const { callee, via, args } = resolveReachedCall(node, source)
      const first = args[0]
      if (WRITERS.test(callee)) {
        const target = first === undefined ? undefined : findPrototype(first, source, aliases)
        if (target !== undefined) add(node, `${callee}${via}(${target})`)
      } else if (!READERS.test(callee)) {
        for (const argument of args) {
          const target = findPrototype(argument, source, aliases)
          if (target !== undefined) add(node, `pass ${target} to ${callee}${via}`)
        }
      }
    }
    // A prototype kept in a list or an object can be written through later, as a table of targets is; only the
    // helper's plan may hold one.
    if (
      !ts.isSourceFile(node) &&
      (ts.isArrayLiteralExpression(node.parent) ||
        ts.isPropertyAssignment(node.parent) ||
        ts.isShorthandPropertyAssignment(node.parent)) &&
      ts.isExpression(node) &&
      !getIsInPlan(node, source, helpers)
    ) {
      const target = findPrototype(node, source, aliases)
      const stored =
        target !== undefined &&
        // A prototype reached through an object, as `Object.getPrototypeOf(error)` is, is only read when kept.
        !/^(Object|Reflect)\.getPrototypeOf/.test(target) &&
        target !== "__proto__" &&
        (!ts.isPropertyAssignment(node.parent) || node.parent.initializer === node)
      if (stored) add(node, `store ${target}`)
    }
    if (ts.isBinaryExpression(node) && getIsAssignment(node.operatorToken.kind)) {
      const target = findChainTarget(node.left, source, aliases)
      if (target !== undefined) add(node, `assign ${target}`)
      // `x.__proto__ = other` changes what x inherits, as Object.setPrototypeOf would.
      else if (findPrototype(node.left, source) === "__proto__") add(node, "set __proto__")
    }
    if (getIsUpdate(node)) {
      const target = findChainTarget(node.operand, source, aliases)
      if (target !== undefined) add(node, `update ${target}`)
    }
    if (ts.isDeleteExpression(node)) {
      const target = findChainTarget(node.expression, source, aliases)
      if (target !== undefined) add(node, `delete ${target}`)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return writes
}
