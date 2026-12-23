// Which files an app's bundler ships for one dist entry: the entry plus every chunk it imports,
// directly or through another chunk. tsup's code splitting moves shared code into `chunk-*.js` and
// `chunk-*.cjs` files, so an entry file alone undercounts what it costs.

import path from "node:path"

/**
 * A relative import or require of a chunk file: `from "./chunk-X.js"`, `import "./chunk-X.js"`, `require("../chunk-X.cjs")`.
 * tsup writes every chunk at the top of dist/, so an entry reaches one as `./chunk-*` or `../chunk-*`.
 */
const CHUNK_IMPORT = /(?:\bfrom|\bimport|\brequire\()\s*["'](\.{1,2}\/chunk-[\w-]+\.c?js)["']/g

/**
 * @param {string} entry - The entry file, relative to the package root, with `/` separators.
 * @param {(file: string) => string | undefined} read - Reads a file by that relative path; `undefined` when it is missing.
 * @returns {string[]} The entry and each chunk it reaches, in the order first reached, each once; `[]` for a missing entry.
 */
export function bundleOf(entry, read) {
  const seen = []
  const queue = [entry]
  while (queue.length > 0) {
    const file = queue.shift()
    if (file === undefined || seen.includes(file)) continue
    const text = read(file)
    if (text === undefined) continue
    seen.push(file)
    for (const [, specifier] of text.matchAll(CHUNK_IMPORT)) {
      queue.push(path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier)))
    }
  }
  return seen
}
