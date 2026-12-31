import fc from "fast-check"
import { describe, expect, it } from "vitest"
import { validateRepoContractConfig } from "../../src/config/validate-config.js"
import {
  InvalidCheckConfigError,
  InvalidRepoContractConfigError,
  RepoContractError,
} from "../../src/errors.js"
import { validateExceptionRegistry } from "../../src/helpers/exception-record.js"
import { SECURITY_DEPS_EXCEPTION_SCHEMA } from "../../src/presets/rules/security-deps-registry.js"
import type { RepoContractConfig } from "../../src/types.js"

/**
 * Fuzz targets for the two places untrusted structure enters: a config (often plain JavaScript, or
 * cast) and an exception registry read from disk. Each generator mixes arbitrary values with
 * near-valid shapes, so the runs reach past the first type test into the field checks. The
 * property: a validator answers with its own documented failure and nothing else, never a
 * TypeError from reading a field of `undefined`.
 */

const field = fc.oneof(
  fc.anything(),
  fc.string(),
  fc.array(fc.string()),
  fc.integer(),
  fc.boolean(),
)

const nearCheck = fc.record(
  {
    run: fc.oneof(fc.string(), fc.array(fc.string()), field),
    policy: fc.oneof(
      fc.constant(() => ({ outcome: "pass", rationale: "ok" })),
      field,
    ),
    shell: field,
    cwd: field,
    env: fc.oneof(fc.dictionary(fc.string(), fc.string()), field),
    timeoutMs: fc.oneof(fc.integer(), field),
    dependsOn: fc.oneof(fc.array(fc.string()), field),
    output: fc.oneof(fc.record({ format: fc.constantFrom("json", "text", "xml") }), field),
    isolated: field,
    expensive: field,
  },
  { requiredKeys: [] },
)

const nearConfig = fc.oneof(
  fc.anything(),
  fc.record(
    {
      checks: fc.oneof(fc.dictionary(fc.string({ minLength: 1 }), nearCheck), field),
      concurrency: fc.oneof(fc.integer(), field),
      dedupe: field,
      redact: field,
      spawn: fc.oneof(
        fc.constant(() => undefined),
        field,
      ),
      env: fc.oneof(fc.dictionary(fc.string(), fc.string()), field),
    },
    { requiredKeys: [] },
  ),
)

describe("validateRepoContractConfig: fuzz", () => {
  it("accepts a config or throws only a repo-contract config error", () => {
    fc.assert(
      fc.property(nearConfig, (config) => {
        try {
          validateRepoContractConfig(config as RepoContractConfig)
        } catch (error) {
          expect(error).toBeInstanceOf(RepoContractError)
          expect(
            error instanceof InvalidRepoContractConfigError ||
              error instanceof InvalidCheckConfigError,
          ).toBe(true)
        }
      }),
      { numRuns: 2000 },
    )
  })
})

const nearRecord = fc.record(
  {
    id: fc.oneof(
      fc.string(),
      fc
        .tuple(fc.string(), fc.string(), fc.string())
        .map(([pkg, range, advisory]) => `security-deps:${pkg}@${range}#${advisory}`),
      field,
    ),
    version: fc.oneof(fc.constantFrom(1, 2), field),
    justification: fc.oneof(fc.string(), field),
    package: fc.oneof(fc.string(), field),
    range: fc.oneof(fc.string(), field),
    advisory: fc.oneof(fc.string(), field),
    severity: fc.oneof(fc.constantFrom("low", "moderate", "high", "critical"), field),
    detected: fc.oneof(fc.constant("2026-12-23"), fc.string(), field),
    expires: fc.oneof(fc.constant("2027-01-31"), fc.string(), field),
  },
  { requiredKeys: [] },
)

describe("validateExceptionRegistry: fuzz", () => {
  it("answers { ok } for any value, with at least one message whenever it refuses", () => {
    fc.assert(
      fc.property(fc.oneof(fc.anything(), fc.array(fc.oneof(nearRecord, field))), (value) => {
        const result = validateExceptionRegistry(value, SECURITY_DEPS_EXCEPTION_SCHEMA)
        if (result.ok) {
          expect(Array.isArray(value)).toBe(true)
          for (const record of result.records)
            expect(record.id.startsWith("security-deps:")).toBe(true)
        } else {
          expect(result.errors.length).toBeGreaterThan(0)
          for (const message of result.errors) expect(typeof message).toBe("string")
        }
      }),
      { numRuns: 2000 },
    )
  })
})
