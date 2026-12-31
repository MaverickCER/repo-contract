// scripts/github-actions/actionlint.mjs hands this repository's actionlint runs to internal-package-contract's
// verified runner. These cases pin what it adds: where the runner is, where the binary is cached, and that a
// binary of the caller's own (`ACTIONLINT_BIN`, which the runner would run unverified) never reaches it.
import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  ACTIONLINT_CACHE,
  IPC_ACTIONLINT_RUNNER,
  createRunnerEnv,
} from "../../../scripts/github-actions/actionlint.mjs"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")

describe("the actionlint runner script", () => {
  it("names internal-package-contract's runner at a path that exists, so a moved runner fails here first", () => {
    expect(existsSync(IPC_ACTIONLINT_RUNNER)).toBe(true)
  })

  it("caches the binary in this repository's node_modules, whatever the working folder", () => {
    expect(ACTIONLINT_CACHE).toBe(
      path.join(ROOT, "node_modules", ".cache", "internal-package-contract", "actionlint"),
    )
    expect(createRunnerEnv({ PATH: "/bin" })).toEqual({
      PATH: "/bin",
      IPC_ACTIONLINT_CACHE: ACTIONLINT_CACHE,
    })
    expect(createRunnerEnv({ IPC_ACTIONLINT_CACHE: "" }).IPC_ACTIONLINT_CACHE).toBe(
      ACTIONLINT_CACHE,
    )
  })

  it("keeps a cache folder the caller names", () => {
    expect(createRunnerEnv({ IPC_ACTIONLINT_CACHE: "/tmp/cache" }).IPC_ACTIONLINT_CACHE).toBe(
      "/tmp/cache",
    )
  })

  it("drops ACTIONLINT_BIN, so the runner always uses the verified binary", () => {
    const env = createRunnerEnv({ ACTIONLINT_BIN: "/usr/local/bin/actionlint", PATH: "/bin" })
    expect(Object.hasOwn(env, "ACTIONLINT_BIN")).toBe(false)
    expect(env.PATH).toBe("/bin")
  })
})
