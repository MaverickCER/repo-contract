import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it } from "vitest"
import { runDeadCodeCheck } from "../../../scripts/dead-code/check.js"
import { expectNonEmpty } from "../../helpers/expect-non-empty.js"

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url))
const REGISTRY_PATH = path.join(REPO_ROOT, ".repo-contract/exceptions/dead-code.json")

/**
 * Runs `runDeadCodeCheck()` for real (no mocking of `cross-spawn` or the `knip` binary) against
 * this repository's source tree. This is the self-hosted path `checks/dead-code.ts` spawns in CI.
 * `scripts/dead-code/check.ts`'s doc comment explains why this repository does not use the
 * published `createDeadCodeCheck()` preset. Real-behavior-over-mocking is this repository's house style (see
 * `test/integration/preset-commands/scan.integration.test.ts`).
 *
 * `runDeadCodeCheck` always reconciles and writes its registry (the check has no dry-run mode), so
 * the test hands it a copy of the committed registry in a temporary folder. The repository's own
 * file is never written, whatever knip finds. On a fully-governed tree the copy comes back
 * byte-identical: asserted here directly, not assumed.
 */
describe("runDeadCodeCheck: full real path", () => {
  const scratch: string[] = []
  afterEach(() => {
    for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  it(
    "runs knip against this repository and its registry reconciles clean, writing nothing",
    async () => {
      const before = readFileSync(REGISTRY_PATH, "utf8")
      const dir = mkdtempSync(path.join(tmpdir(), "rc-dead-code-"))
      scratch.push(dir)
      const copy = path.join(dir, "dead-code.json")
      copyFileSync(REGISTRY_PATH, copy)

      const evidence = await runDeadCodeCheck(REPO_ROOT, { registryFile: copy })

      expect(evidence.ok ? undefined : evidence.error, "knip could not report").toBeUndefined()
      if (!evidence.ok) return
      expect(evidence.registryError).toBeUndefined()

      // A fully-governed tree scaffolds nothing and carries no stale record: every finding
      // knip reports right now already has a justified record in the committed registry.
      expect(evidence.scaffoldedIds).toEqual([])
      expect(evidence.staleExceptions).toEqual([])

      for (const finding of expectNonEmpty(evidence.findings, "evidence.findings")) {
        expect(evidence.activeExceptions[finding.id]?.justification.trim().length).toBeGreaterThan(
          0,
        )
      }

      // The write went to the copy, and on this clean tree it produced byte-identical content.
      expect(readFileSync(copy, "utf8")).toBe(before)
      expect(readFileSync(REGISTRY_PATH, "utf8")).toBe(before)
    },
    // Headroom above knip's 5-minute internal deadline, since knip walks the whole project graph.
    // This avoids an ambiguous Vitest 20s cutoff mid-spawn.
    6 * 60 * 1000,
  )
})
