// The "no network calls" threat model as plain data. scripts/security-network/network-surface.mjs
// holds the same lists for eslint.config.js, which cannot import TypeScript. A test keeps the two
// equal, so the lint layer and the scan layer never disagree about what is banned.

/** Node core network modules, in their bare form. The scan also bans each with a `node:` prefix. */
export const NETWORK_CORE_MODULES: readonly string[] = [
  "http",
  "https",
  "http2",
  "net",
  "tls",
  "dgram",
  "dns",
  "dns/promises",
]

/**
 * Third-party packages whose purpose is making network requests. The list is not exhaustive: a
 * package it does not name must first become a dependency, which is a visible `package.json` change.
 */
export const NETWORK_THIRD_PARTY_PACKAGES: readonly string[] = [
  "undici",
  "ws",
  "axios",
  "node-fetch",
  "got",
  "superagent",
  "request",
  "cross-fetch",
  "isomorphic-fetch",
]

/** A module whose named exports can build network capability indirectly. */
export interface RestrictedNamedImport {
  /** The module specifier. */
  readonly specifier: string
  /** The exports that are banned from it. */
  readonly importedNames: readonly string[]
}

/**
 * Named exports that can build network or arbitrary CommonJS capability by a computed string.
 * `createRequire` lets ESM code make a `require` and load a network module that a specifier check
 * never sees.
 */
export const RESTRICTED_NAMED_IMPORTS: readonly RestrictedNamedImport[] = [
  { specifier: "node:module", importedNames: ["createRequire"] },
  { specifier: "module", importedNames: ["createRequire"] },
]

/** Globals that perform network I/O with no import, in the Node versions this package supports. */
export const NETWORK_GLOBALS: readonly string[] = ["fetch", "WebSocket", "EventSource"]
