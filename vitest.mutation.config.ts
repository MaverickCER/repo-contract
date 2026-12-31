import { defineConfig, mergeConfig } from "vitest/config"
import aggregate from "./vitest.config.ts"

/**
 * Suites that check this repository's own committed tree: its registries reconcile with the real source, its
 * own src/ and bin/ scan clean, and the API site's page list (read with `git ls-files`, which lists nothing inside
 * the git-ignored .stryker-tmp/) names the root pages, and docs/errors.md matches src/errors.ts read as text (the
 * sandbox holds that file instrumented). Stryker runs the tests in a copy of the project under .stryker-tmp/ that holds only
 * what mutation needs, so these suites have nothing true to read there. Mutation leaves them out by path, and every
 * other run (the test-integration check, CI) runs them unconditionally. test/unit/meta/mutation-excluded.test.ts
 * keeps this list to exactly these six files, each of which must exist.
 */
export const OUTSIDE_SANDBOX_SUITES = [
  "test/integration/dead-code/check.integration.test.ts",
  "test/integration/preset-commands/scan.integration.test.ts",
  "test/integration/security-network/scan.integration.test.ts",
  "test/integration/suppression-governance/real-source.integration.test.ts",
  "test/unit/docs/error-catalog-current.test.ts",
  "test/unit/docs/project-documents.test.ts",
]

// Stryker's test target (stryker.config.mjs, vitest.configFile): the dev aggregate without those suites.
export default mergeConfig(
  aggregate,
  defineConfig({
    test: {
      exclude: [...OUTSIDE_SANDBOX_SUITES],
    },
  }),
)
