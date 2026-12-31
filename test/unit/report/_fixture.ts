import type { Evidence, Verdict } from "../../../src/types.js"

export const verdict: Verdict = {
  version: 2,
  passed: false,
  checks: {
    tests: {
      outcome: "fail",
      rationale: "2 failing\nfoo.test.ts",
      fix: { command: "npm test", docs: "https://example.com/tests" },
    },
    lint: { outcome: "pass", rationale: "0 errors." },
    docs: { outcome: "warn", rationale: "1 link unreachable" },
  },
}

export const evidence = {
  version: 1,
  startedAt: "2026-01-01T00:00:00.000Z",
  completedAt: "2026-01-01T00:00:05.000Z",
  durationMs: 5000,
  checks: {
    tests: { durationMs: 4000 },
    lint: { durationMs: 1234 },
    docs: { durationMs: 10 },
  },
} as unknown as Evidence
