import { defineConfig, mergeConfig } from "vitest/config"
import baseConfig, { COVERAGE_INCLUDE } from "./vitest.base.config.ts"

// Execution boundary: test/integration/**.
export default mergeConfig(
  baseConfig,
  defineConfig({
    test: {
      name: "integration",
      // test/integration/attacks/ holds the white-box attack tests: each starts real processes or touches real files.
      include: ["test/integration/**/*.test.ts"],
      exclude: ["**/node_modules/**"],
      coverage: {
        provider: "v8",
        // See vitest.unit.config.ts's comment on this same option.
        reportOnFailure: true,
        include: COVERAGE_INCLUDE,
        exclude: ["src/types.ts"],
        // No "text" reporter: see vitest.unit.config.ts's comment.
        reporter: ["html", "lcov", "json", "json-summary"],
        reportsDirectory: "coverage/integration",
      },
    },
  }),
)
