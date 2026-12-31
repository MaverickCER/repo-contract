import path from "node:path"
import type * as TypeScript from "typescript"
import { listOf } from "./memo.js"
import { readFailure } from "./read-failure.js"
import { getConfigRoot } from "./get-config-root.js"
import type { TypeScriptApi, Widening } from "./types.js"

const DEFAULT_FILE = "tsconfig.json"
/** No project has a longer chain of `extends`. Reading stops here, so a cycle cannot loop. */
const MAX_CONFIGS = 64

/**
 * What {@link loadCompilerOptions} reads a tsconfig with: the TypeScript API, a file reader and the config's path.
 */
export interface LoadCompilerOptionsInput {
  /** The TypeScript compiler API, passed in by the caller. */
  readonly ts: TypeScriptApi
  /**
   * Reads a repo-relative file. Resolves to `undefined` only when the file does not exist; a rejection widens the
   * answer (`read-failed`). `readTextIfPresent` from `repo-contract/helpers` has this contract.
   */
  readonly readFile: (path: string) => Promise<string | undefined>
  /**
   * The config to read. Defaults to `tsconfig.json`, which may be absent; a named one may not.
   * @defaultValue `"tsconfig.json"`
   */
  readonly file?: string
}

const failure = (file: string, detail: string): { readonly because: Widening } => ({
  because: { reason: "tsconfig", file, to: "full", detail },
})

/**
 * Where an `extends` specifier lives, relative to the repository.
 * @param spec - The specifier as written.
 * @param from - The config that wrote it.
 * @returns The repo-relative path to read.
 */
function resolveExtends(spec: string, from: string): string {
  const isRelative = spec.startsWith("./") || spec.startsWith("../")
  const base = isRelative
    ? path.posix.join(path.posix.dirname(from), spec)
    : path.posix.join("node_modules", spec)
  if (base.endsWith(".json")) {
    return base
  }
  return isRelative ? `${base}.json` : `${base}/tsconfig.json`
}

const extendsOf = (config: Readonly<Record<PropertyKey, unknown>>): string[] => {
  const value = config.extends
  const list: unknown[] = Array.isArray(value) ? value : [value]
  return list.filter((item): item is string => typeof item === "string")
}

/**
 * Reads the compiler options module resolution depends on (`paths`, `baseUrl`, ...), following
 * `extends` through the repository and `node_modules`. An import written through a path alias
 * looks like a package to the graph. Options that could not be read must widen the answer, not
 * be skipped.
 * @param input - The TypeScript API, a file reader and optionally the config to use.
 * @returns The options (absent when there is no default `tsconfig.json`), or the reason to go full.
 * @example
 * ```ts
 * import ts from "typescript"
 * import { loadCompilerOptions } from "repo-contract/affected"
 * import { readTextIfPresent } from "repo-contract/helpers"
 *
 * const loaded = await loadCompilerOptions({
 *   ts,
 *   readFile: readTextIfPresent,
 * })
 * if ("because" in loaded) console.log(`Running everything: ${loaded.because.reason}`)
 * ```
 */
export async function loadCompilerOptions(
  input: LoadCompilerOptionsInput,
): Promise<{ readonly options?: TypeScript.CompilerOptions } | { readonly because: Widening }> {
  const { ts, readFile } = input
  const root = path.posix.normalize(input.file ?? DEFAULT_FILE)
  const configs = new Map<string, Readonly<Record<PropertyKey, unknown>>>()
  const texts = new Map<string, string>()
  const queue: { file: string; referrer?: { file: string; spec: string } }[] = [{ file: root }]

  let read = 0
  for (let entry = queue.pop(); entry !== undefined; entry = queue.pop()) {
    const { file, referrer } = entry
    if (configs.has(file)) {
      continue
    }
    read += 1
    if (read > MAX_CONFIGS) {
      return failure(root, `extends more than ${String(MAX_CONFIGS)} configs`)
    }
    let text: string | undefined
    try {
      text = await readFile(file)
    } catch (error) {
      return { because: readFailure(file, error) }
    }
    if (text === undefined) {
      if (referrer === undefined && input.file === undefined) {
        return {}
      }
      return referrer === undefined
        ? failure(file, "does not exist")
        : failure(referrer.file, `extends '${referrer.spec}', which does not exist`)
    }
    const config = getConfigRoot(ts.parseConfigFileTextToJson(file, text))
    if (config === undefined) {
      return failure(file, "could not be parsed")
    }
    configs.set(file, config)
    texts.set(file, text)
    for (const spec of extendsOf(config)) {
      queue.push({ file: resolveExtends(spec, file), referrer: { file, spec } })
    }
  }

  // Nothing here reads `include` or `files`, so name casing matters only to TypeScript's internal
  // bookkeeping. Follow the platform it is running on.
  const host: TypeScript.ParseConfigHost = {
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
    readDirectory: () => listOf<string>(undefined),
    // Every path TypeScript asks about is absolute, because the config is given as `/<repo-relative path>`.
    fileExists: (candidate) => texts.has(candidate.slice(1)),
    readFile: (candidate) => texts.get(candidate.slice(1)),
  }
  const rootConfig = configs.get(root) ?? {}
  const parsed = ts.parseJsonConfigFileContent(
    rootConfig,
    host,
    path.posix.join("/", path.posix.dirname(root)),
    undefined,
    path.posix.join("/", root),
  )
  const references = rootConfig.references
  if (Array.isArray(references) && references.length > 0 && parsed.options.paths === undefined) {
    return failure(
      root,
      "uses project references; name the config that holds the paths with --tsconfig",
    )
  }
  return { options: parsed.options }
}
