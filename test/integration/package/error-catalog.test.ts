import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { listPublishedFiles } from "../../helpers/published-files.js"

const root = fileURLToPath(new URL("../../..", import.meta.url))

describe("the error catalog in the published package", () => {
  // `npm pack --dry-run` took 17-34 s per run, measured three times on a loaded machine (load
  // average 33-67), so the 20 s default timed out there twice. It is one npm process, not a hang.
  it("is in the tarball", { timeout: 120_000 }, () => {
    expect(listPublishedFiles(root)).toContain("errors/catalog.json")
  })

  it("resolves as repo-contract/errors/catalog.json", () => {
    const require = createRequire(new URL("../../../package.json", import.meta.url))
    const file = require.resolve("repo-contract/errors/catalog.json")
    const catalog = JSON.parse(readFileSync(file, "utf8")) as { namespace: string }
    expect(catalog.namespace).toBe("REPO_CONTRACT")
  })
})
