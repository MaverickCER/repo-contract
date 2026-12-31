import { defineConfig, mergeConfig } from "vitest/config"
import baseConfig from "./vitest.base.config.ts"

// The packed tarball under Bun and Deno (test/e2e/consumer-install-{bun,deno}.test.ts). These suites need a
// runtime besides Node, so they run only here: `npm run test:runtimes`, which CI's `runtime-compat` job runs after
// installing both. A missing runtime fails by name; nothing skips. vitest.e2e.config.ts excludes the two files, so
// the local gate's `test-e2e` check needs no Bun or Deno. Coverage is off for the reason given in vitest.e2e.config.ts.
export const RUNTIME_SUITES = [
  "test/e2e/consumer-install-bun.test.ts",
  "test/e2e/consumer-install-deno.test.ts",
]

export default mergeConfig(
  baseConfig,
  defineConfig({
    test: {
      name: "runtimes",
      include: RUNTIME_SUITES,
      coverage: {
        enabled: false,
      },
    },
  }),
)
