import { describe, expect, it, vi } from "vitest"
import { validateRepoContractConfig } from "../../../src/config/validate-config.js"
import {
  DependencyDeclaredLaterError,
  InvalidCheckConfigError,
  InvalidRepoContractConfigError,
} from "../../../src/errors.js"
import type { PolicyResult, RepoContractConfig, Spawner } from "../../../src/types.js"
import { callableSchema, successSchema } from "../standard-schema/fixtures.js"

const okPolicy = (): PolicyResult => ({ outcome: "pass", rationale: "ok" })

// `spawn`/`env` are required RepoContractConfig fields (see
// specs/capabilities.md).
// They are validated *before* per-check or dependency-graph validation. Most
// tests below need a valid stand-in for both to reach the logic they exercise.
// The exceptions are tests of spawn/env/concurrency/checks-shape rejection.
// validateRepoContractConfig only checks the shape of these fields and never
// calls them. So a throwing stub is fine for `okSpawn`.
const okSpawn: Spawner = () => {
  throw new Error("okSpawn should never actually be invoked by validateRepoContractConfig.")
}
const okEnv: NodeJS.ProcessEnv = {}

/** Casts a deliberately-malformed plain object into `RepoContractConfig` for a validation test: `validateRepoContractConfig` exists precisely to catch shapes the type system alone can't rule out (plain JS callers, widened/cast values). */
function malformed(value: unknown): RepoContractConfig {
  return value as RepoContractConfig
}

describe("validateRepoContractConfig", () => {
  it("accepts a config with zero checks", () => {
    expect(() => {
      validateRepoContractConfig({ checks: {}, spawn: okSpawn, env: okEnv })
    }).not.toThrow()
  })

  it("accepts a config with one check", () => {
    expect(() => {
      validateRepoContractConfig({
        checks: { tests: { run: "npm test", policy: okPolicy } },
        spawn: okSpawn,
        env: okEnv,
      })
    }).not.toThrow()
  })

  it("accepts a config with many checks", () => {
    expect(() => {
      validateRepoContractConfig({
        checks: {
          a: { run: "echo a", policy: okPolicy },
          b: { run: ["echo", "b"], policy: okPolicy },
          c: { run: "echo c", shell: true, policy: okPolicy },
        },
        spawn: okSpawn,
        env: okEnv,
      })
    }).not.toThrow()
  })

  it("accepts a positive integer concurrency", () => {
    expect(() => {
      validateRepoContractConfig({ checks: {}, concurrency: 4, spawn: okSpawn, env: okEnv })
    }).not.toThrow()
  })

  it("accepts a missing spawn/env with an invalid concurrency still rejected on concurrency first", () => {
    // Deliberately omits spawn/env: concurrency is validated before either, so this still exercises
    // the concurrency rejection path, not a spurious "spawn must be a function".
    expect(() => {
      validateRepoContractConfig(malformed({ checks: {}, concurrency: 0 }))
    }).toThrow(/concurrency must be a positive integer/)
  })

  it("rejects a missing spawn", () => {
    expect(() => {
      validateRepoContractConfig(malformed({ checks: {}, env: okEnv }))
    }).toThrow(/spawn must be a function/)
  })

  it.each([5, "spawn", null, {}])("rejects a non-function spawn: %s", (spawn) => {
    expect(() => {
      validateRepoContractConfig(malformed({ checks: {}, spawn, env: okEnv }))
    }).toThrow(/spawn must be a function/)
  })

  it("rejects a missing env", () => {
    expect(() => {
      validateRepoContractConfig(malformed({ checks: {}, spawn: okSpawn }))
    }).toThrow(/env must be an object mapping variable name to value/)
  })

  it.each([5, "env", null, []])("rejects a non-object env: %s", (env) => {
    expect(() => {
      validateRepoContractConfig(malformed({ checks: {}, spawn: okSpawn, env }))
    }).toThrow(/env must be an object mapping variable name to value/)
  })

  it("accepts a config-level env with values", () => {
    expect(() => {
      validateRepoContractConfig(
        malformed({ checks: {}, spawn: okSpawn, env: { PATH: "/usr/bin" } }),
      )
    }).not.toThrow()
  })

  it("accepts a config-level env value that is explicitly undefined: NodeJS.ProcessEnv's own contract, unlike check.env's string-only Record", () => {
    expect(() => {
      validateRepoContractConfig(
        malformed({ checks: {}, spawn: okSpawn, env: { PATH: "/usr/bin", UNSET: undefined } }),
      )
    }).not.toThrow()
  })

  it.each([5, true, null, {}, []])(
    "rejects a config-level env value that is neither a string nor undefined: %s",
    (value) => {
      expect(() => {
        validateRepoContractConfig(malformed({ checks: {}, spawn: okSpawn, env: { BAD: value } }))
      }).toThrow('env["BAD"] must be a string or undefined.')
    },
  )

  it.each([true, false])("accepts a boolean config-level shell: %s", (shell) => {
    expect(() => {
      validateRepoContractConfig(malformed({ checks: {}, spawn: okSpawn, env: okEnv, shell }))
    }).not.toThrow()
  })

  it("rejects a non-boolean config-level shell", () => {
    expect(() => {
      validateRepoContractConfig(
        malformed({ checks: {}, spawn: okSpawn, env: okEnv, shell: "yes" }),
      )
    }).toThrow(/shell must be a boolean/)
  })

  it("accepts a missing killProcessTree (optional)", () => {
    expect(() => {
      validateRepoContractConfig(malformed({ checks: {}, spawn: okSpawn, env: okEnv }))
    }).not.toThrow()
  })

  it("accepts a function killProcessTree", () => {
    expect(() => {
      validateRepoContractConfig(
        malformed({ checks: {}, spawn: okSpawn, env: okEnv, killProcessTree: okSpawn }),
      )
    }).not.toThrow()
  })

  it.each([5, "taskkill", null, {}])(
    "rejects a non-function killProcessTree: %s",
    (killProcessTree) => {
      expect(() => {
        validateRepoContractConfig(
          malformed({ checks: {}, spawn: okSpawn, env: okEnv, killProcessTree }),
        )
      }).toThrow(/killProcessTree must be a function/)
    },
  )

  it("a check's own shell: false overrides a config-level shell: true", () => {
    // Precedence is check.shell ?? config.shell ?? false: an explicit false at the check level
    // must win over a true global default, not just widen it. Exercised here via run-string
    // tokenization: shell: true would accept an unquoted shell operator, shell: false must still
    // reject it even with the global default set to true.
    expect(() => {
      validateRepoContractConfig(
        malformed({
          checks: { a: { run: "echo a && echo b", shell: false, policy: okPolicy } },
          spawn: okSpawn,
          env: okEnv,
          shell: true,
        }),
      )
    }).toThrow(/shell operator/)
  })

  it("a check with no shell of its own inherits a config-level shell: true", () => {
    expect(() => {
      validateRepoContractConfig(
        malformed({
          checks: { a: { run: "echo a && echo b", policy: okPolicy } },
          spawn: okSpawn,
          env: okEnv,
          shell: true,
        }),
      )
    }).not.toThrow()
  })

  it.each([0, -1, 1.5, Number.NaN, "4"])("rejects an invalid concurrency: %s", (concurrency) => {
    expect(() => {
      validateRepoContractConfig(malformed({ checks: {}, concurrency }))
    }).toThrow(/concurrency must be a positive integer/)
  })

  it("rejects a null config", () => {
    expect(() => {
      validateRepoContractConfig(malformed(null))
    }).toThrow(/config must be an object/)
  })

  it("rejects a non-null, non-object config with the config-level message, not the checks-level one", () => {
    expect(() => {
      validateRepoContractConfig(malformed(5))
    }).toThrow(/config must be an object/)
  })

  it("rejects a config missing checks", () => {
    expect(() => {
      validateRepoContractConfig(malformed({}))
    }).toThrow(/checks must be an object/)
  })

  it("rejects checks that is an array", () => {
    expect(() => {
      validateRepoContractConfig(malformed({ checks: [] }))
    }).toThrow(/checks must be an object/)
  })

  function configWith(check: unknown): RepoContractConfig {
    return malformed({ checks: { x: check }, spawn: okSpawn, env: okEnv })
  }

  it("rejects a check definition that is not an object", () => {
    expect(() => {
      validateRepoContractConfig(configWith(5))
    }).toThrow(/check definition must be an object/)
    expect(() => {
      validateRepoContractConfig(configWith(null))
    }).toThrow(/check definition must be an object/)
  })

  it.each(["toString", "constructor", "hasOwnProperty", "__proto__"])(
    "rejects the check id %j, a member of Object.prototype, and says how to fix it",
    (id) => {
      expect(() => {
        validateRepoContractConfig(
          malformed({
            checks: { [id]: { run: "x", policy: okPolicy } },
            spawn: okSpawn,
            env: okEnv,
          }),
        )
      }).toThrow(
        "check id must not name a member of Object.prototype, such as toString or __proto__. Rename the check.",
      )
    },
  )

  it.each(["0", "2", "42", "100"])(
    "rejects the integer-like check id %j with a message naming the reordering contract",
    (id) => {
      try {
        validateRepoContractConfig(
          malformed({
            checks: { [id]: { run: "x", policy: okPolicy } },
            spawn: okSpawn,
            env: okEnv,
          }),
        )
        expect.unreachable("expected an integer-like check id to be rejected")
      } catch (error) {
        expect(error).toBeInstanceOf(InvalidCheckConfigError)
        const message = (error as Error).message
        expect(message).toContain("integer-like")
        expect(message).toContain("declaration-order-is-topological-order")
      }
    },
  )

  it.each(["007", "test-2", "1x", "2fa-check", "v1", "step0a"])(
    "accepts the non-integer-like check id %j",
    (id) => {
      expect(() => {
        validateRepoContractConfig(
          malformed({
            checks: { [id]: { run: "x", policy: okPolicy } },
            spawn: okSpawn,
            env: okEnv,
          }),
        )
      }).not.toThrow()
    },
  )

  it("rejects shell: true with an empty run string", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "   ", shell: true, policy: okPolicy }))
    }).toThrow(/run string is empty or contains only whitespace/)
  })

  it("accepts a fully valid env object with multiple string values", () => {
    expect(() => {
      validateRepoContractConfig(
        configWith({ run: "echo a", env: { A: "1", B: "2" }, policy: okPolicy }),
      )
    }).not.toThrow()
  })

  it("rejects a check with a missing run", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ policy: okPolicy }))
    }).toThrow(/run must be a string or an array of strings/)
  })

  it("rejects a check with a numeric run", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: 5, policy: okPolicy }))
    }).toThrow(/run must be a string or an array of strings/)
  })

  it("rejects a check with an empty run array", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: [], policy: okPolicy }))
    }).toThrow(/run array must not be empty/)
  })

  it("rejects a string run whose first token (the executable) is empty (run: \"''\")", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "''", policy: okPolicy }))
    }).toThrow(/first token .* is empty or contains only whitespace/)
    expect(() => {
      validateRepoContractConfig(configWith({ run: "'  ' build", policy: okPolicy }))
    }).toThrow(/first token .* is empty or contains only whitespace/)
  })

  it("rejects an array run whose first element (the executable) is empty", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: ["", "--flag"], policy: okPolicy }))
    }).toThrow(/first element .* is empty or contains only whitespace/)
  })

  it("rejects an array run whose first element (the executable) is whitespace only", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: ["   ", "--flag"], policy: okPolicy }))
    }).toThrow(/first element .* is empty or contains only whitespace/)
  })

  it("rejects a check with a non-string element in the run array", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: ["echo", 5], policy: okPolicy }))
    }).toThrow(/run array must contain only strings/)
  })

  it("rejects a check whose run string contains an unquoted shell operator without shell: true", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a && echo b", policy: okPolicy }))
    }).toThrow(/shell operator/)
  })

  it("accepts a run string containing a shell operator when shell: true", () => {
    expect(() => {
      validateRepoContractConfig(
        configWith({ run: "echo a && echo b", shell: true, policy: okPolicy }),
      )
    }).not.toThrow()
  })

  it("rejects shell: true combined with array-form run, with the full explanatory message", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: ["echo", "a"], shell: true, policy: okPolicy }))
    }).toThrow(
      "shell: true requires run to be a string. An array of arguments is individually " +
        "escaped for the shell and cannot express shell operators like pipes or redirects, " +
        "so combining the two forms would silently do nothing useful.",
    )
  })

  it("rejects a non-boolean shell", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", shell: "yes", policy: okPolicy }))
    }).toThrow(/shell must be a boolean/)
  })

  it("rejects a non-string cwd", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", cwd: 5, policy: okPolicy }))
    }).toThrow(/cwd must be a string/)
  })

  it("accepts a string cwd", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", cwd: "/tmp", policy: okPolicy }))
    }).not.toThrow()
  })

  it("rejects a non-object env", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", env: "x", policy: okPolicy }))
    }).toThrow(/env must be an object mapping name to value/)
  })

  it("rejects a null env", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", env: null, policy: okPolicy }))
    }).toThrow(/env must be an object mapping name to value/)
  })

  it("rejects a non-string value inside env", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", env: { X: 5 }, policy: okPolicy }))
    }).toThrow(/env\["X"\] must be a string/)
  })

  it("rejects a non-boolean inheritEnv", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", inheritEnv: "yes", policy: okPolicy }))
    }).toThrow(/inheritEnv must be a boolean/)
  })

  it.each([true, false])("accepts a boolean inheritEnv: %s", (inheritEnv) => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", inheritEnv, policy: okPolicy }))
    }).not.toThrow()
  })

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects an invalid timeoutMs: %s",
    (timeoutMs) => {
      expect(() => {
        validateRepoContractConfig(configWith({ run: "echo a", timeoutMs, policy: okPolicy }))
      }).toThrow(/timeoutMs must be a positive number/)
    },
  )

  it("accepts a positive finite timeoutMs", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", timeoutMs: 5000, policy: okPolicy }))
    }).not.toThrow()
  })

  it("rejects a non-object output", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", output: "json", policy: okPolicy }))
    }).toThrow(/output must be an object/)
  })

  it("rejects a null output", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", output: null, policy: okPolicy }))
    }).toThrow(/output must be an object/)
  })

  it("rejects an unrecognized output.format, listing every allowed format in the message", () => {
    expect(() => {
      validateRepoContractConfig(
        configWith({ run: "echo a", output: { format: "xml" }, policy: okPolicy }),
      )
    }).toThrow('output.format must be one of "json", "text".')
  })

  it.each(["json", "text"] as const)("accepts output.format: %s", (format) => {
    expect(() => {
      validateRepoContractConfig(
        configWith({ run: "echo a", output: { format }, policy: okPolicy }),
      )
    }).not.toThrow()
  })

  describe("output.schema", () => {
    it("accepts a well-formed Standard Schema-compliant object", () => {
      expect(() => {
        validateRepoContractConfig(
          configWith({
            run: "echo a",
            output: { format: "json", schema: successSchema() },
            policy: okPolicy,
          }),
        )
      }).not.toThrow()
    })

    it("accepts a callable Standard Schema-compliant schema (e.g. ArkType's Type)", () => {
      expect(() => {
        validateRepoContractConfig(
          configWith({
            run: "echo a",
            output: { format: "json", schema: callableSchema() },
            policy: okPolicy,
          }),
        )
      }).not.toThrow()
    })

    it("accepts an omitted schema", () => {
      expect(() => {
        validateRepoContractConfig(
          configWith({ run: "echo a", output: { format: "json" }, policy: okPolicy }),
        )
      }).not.toThrow()
    })

    it("rejects a non-object, non-function schema", () => {
      expect(() => {
        validateRepoContractConfig(
          configWith({
            run: "echo a",
            output: { format: "json", schema: "not an object" },
            policy: okPolicy,
          }),
        )
      }).toThrow(/output\.schema must be a Standard Schema-compliant object/)
    })

    it("rejects a null schema", () => {
      expect(() => {
        validateRepoContractConfig(
          configWith({
            run: "echo a",
            output: { format: "json", schema: null },
            policy: okPolicy,
          }),
        )
      }).toThrow(/output\.schema must be a Standard Schema-compliant object/)
    })

    it('rejects a schema with no "~standard" property', () => {
      expect(() => {
        validateRepoContractConfig(
          configWith({
            run: "echo a",
            output: { format: "json", schema: {} },
            policy: okPolicy,
          }),
        )
      }).toThrow(/must have a "~standard" property/)
    })

    it('rejects a schema whose "~standard" property is explicitly null', () => {
      // Distinct from the "no ~standard property at all" case above: `typeof null === "object"`
      // is JavaScript's own well-known quirk, so `standard === null` must be checked as its own
      // clause; `typeof standard !== "object"` alone would not catch a null `~standard`.
      expect(() => {
        validateRepoContractConfig(
          configWith({
            run: "echo a",
            output: { format: "json", schema: { "~standard": null } },
            policy: okPolicy,
          }),
        )
      }).toThrow(/must have a "~standard" property/)
    })

    it("rejects a schema whose ~standard.version is not 1", () => {
      expect(() => {
        validateRepoContractConfig(
          configWith({
            run: "echo a",
            output: {
              format: "json",
              schema: { "~standard": { version: 2, vendor: "x", validate: () => ({ value: 1 }) } },
            },
            policy: okPolicy,
          }),
        )
      }).toThrow(/\["~standard"\]\.version must be 1/)
    })

    it("rejects a schema whose ~standard.vendor is not a string", () => {
      expect(() => {
        validateRepoContractConfig(
          configWith({
            run: "echo a",
            output: {
              format: "json",
              schema: { "~standard": { version: 1, vendor: 123, validate: () => ({ value: 1 }) } },
            },
            policy: okPolicy,
          }),
        )
      }).toThrow(/\["~standard"\]\.vendor must be a string/)
    })

    it("rejects a schema whose ~standard.validate is not a function", () => {
      expect(() => {
        validateRepoContractConfig(
          configWith({
            run: "echo a",
            output: {
              format: "json",
              schema: { "~standard": { version: 1, vendor: "x", validate: "not a function" } },
            },
            policy: okPolicy,
          }),
        )
      }).toThrow(/\["~standard"\]\.validate must be a function/)
    })

    it("never invokes a supplied schema's validate() during config validation", () => {
      const validate = vi.fn()
      validateRepoContractConfig(
        configWith({
          run: "echo a",
          output: {
            format: "json",
            schema: { "~standard": { version: 1, vendor: "x", validate } },
          },
          policy: okPolicy,
        }),
      )
      expect(validate).not.toHaveBeenCalled()
    })
  })

  it("accepts a check with no dependsOn", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", policy: okPolicy }))
    }).not.toThrow()
  })

  it("accepts a check depending on an existing sibling check", () => {
    expect(() => {
      validateRepoContractConfig(
        malformed({
          checks: {
            a: { run: "echo a", policy: okPolicy },
            b: { run: "echo b", dependsOn: ["a"], policy: okPolicy },
          },
          spawn: okSpawn,
          env: okEnv,
        }),
      )
    }).not.toThrow()
  })

  it("accepts a valid diamond dependency shape", () => {
    expect(() => {
      validateRepoContractConfig(
        malformed({
          checks: {
            a: { run: "echo a", policy: okPolicy },
            b: { run: "echo b", dependsOn: ["a"], policy: okPolicy },
            c: { run: "echo c", dependsOn: ["a"], policy: okPolicy },
            d: { run: "echo d", dependsOn: ["b", "c"], policy: okPolicy },
          },
          spawn: okSpawn,
          env: okEnv,
        }),
      )
    }).not.toThrow()
  })

  it("rejects a non-array dependsOn", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", dependsOn: "b", policy: okPolicy }))
    }).toThrow(/dependsOn must be an array of check ids/)
  })

  it("rejects a dependsOn array containing a non-string element", () => {
    expect(() => {
      validateRepoContractConfig(
        configWith({ run: "echo a", dependsOn: ["b", 5], policy: okPolicy }),
      )
    }).toThrow(/dependsOn must be an array of check ids/)
  })

  it("rejects a check that depends on its own id", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", dependsOn: ["x"], policy: okPolicy }))
    }).toThrow(/dependsOn must not include the check's own id/)
  })

  it("rejects a dependency on an unknown check id, naming the offending checkId and the unknown id", () => {
    try {
      validateRepoContractConfig(
        malformed({
          checks: { a: { run: "echo a", dependsOn: ["does-not-exist"], policy: okPolicy } },
          spawn: okSpawn,
          env: okEnv,
        }),
      )
      expect.unreachable("expected validateRepoContractConfig to throw")
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidCheckConfigError)
      const typed = error as InvalidCheckConfigError
      expect(typed.checkId).toBe("a")
      expect(typed.message).toContain('unknown check id "does-not-exist"')
    }
  })

  it("rejects a 2-node mutual dependsOn as a forward reference on the first check declared", () => {
    // A former "cycle" is no longer expressible. Declaration order is the required topological
    // order. So whichever of "a"/"b" is declared first has a forward reference the moment it names
    // the other. Once every edge must point backward, no cycle is left to trace (see
    // DependencyDeclaredLaterError, specs/execution.md).
    try {
      validateRepoContractConfig(
        malformed({
          checks: {
            a: { run: "echo a", dependsOn: ["b"], policy: okPolicy },
            b: { run: "echo b", dependsOn: ["a"], policy: okPolicy },
          },
          spawn: okSpawn,
          env: okEnv,
        }),
      )
      expect.unreachable("expected validateRepoContractConfig to throw")
    } catch (error) {
      expect(error).toBeInstanceOf(DependencyDeclaredLaterError)
      const typed = error as DependencyDeclaredLaterError
      expect(typed.checkId).toBe("a")
      expect(typed.dependencyId).toBe("b")
    }
  })

  it("rejects a longer dependency chain the same way, on the first forward reference reached", () => {
    try {
      validateRepoContractConfig(
        malformed({
          checks: {
            a: { run: "echo a", dependsOn: ["b"], policy: okPolicy },
            b: { run: "echo b", dependsOn: ["c"], policy: okPolicy },
            c: { run: "echo c", dependsOn: ["a"], policy: okPolicy },
          },
          spawn: okSpawn,
          env: okEnv,
        }),
      )
      expect.unreachable("expected validateRepoContractConfig to throw")
    } catch (error) {
      expect(error).toBeInstanceOf(DependencyDeclaredLaterError)
      const typed = error as DependencyDeclaredLaterError
      expect(typed.checkId).toBe("a")
      expect(typed.dependencyId).toBe("b")
    }
  })

  it("names exactly the violating check and dependency id, not an unrelated valid check", () => {
    try {
      validateRepoContractConfig(
        malformed({
          checks: {
            valid: { run: "echo valid", policy: okPolicy },
            a: { run: "echo a", dependsOn: ["b"], policy: okPolicy },
            b: { run: "echo b", policy: okPolicy },
          },
          spawn: okSpawn,
          env: okEnv,
        }),
      )
      expect.unreachable("expected validateRepoContractConfig to throw")
    } catch (error) {
      expect(error).toBeInstanceOf(DependencyDeclaredLaterError)
      const typed = error as DependencyDeclaredLaterError
      expect(typed.checkId).toBe("a")
      expect(typed.dependencyId).toBe("b")
    }
  })

  it("accepts a check with isolated: true", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", isolated: true, policy: okPolicy }))
    }).not.toThrow()
  })

  it("accepts a check with isolated: false", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", isolated: false, policy: okPolicy }))
    }).not.toThrow()
  })

  it("rejects a non-boolean isolated value", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", isolated: "true", policy: okPolicy }))
    }).toThrow(/isolated must be a boolean/)
  })

  it("accepts a prepare function and rejects any other type", () => {
    const validate = (prepare: unknown) => () => {
      validateRepoContractConfig(configWith({ run: "echo a", prepare, policy: okPolicy }))
    }
    expect(validate(() => undefined)).not.toThrow()
    for (const prepare of ["mkdir reports", {}, null]) {
      expect(validate(prepare)).toThrow(/prepare must be a function when provided\./)
    }
  })

  it("accepts a boolean expensive value and rejects any other", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", expensive: true, policy: okPolicy }))
    }).not.toThrow()
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", expensive: false, policy: okPolicy }))
    }).not.toThrow()
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", expensive: "yes", policy: okPolicy }))
    }).toThrow(/expensive must be a boolean/)
  })

  it("accepts an isolated check with an explicit dependsOn on it from a later-declared check: no conflict is possible under the positional model", () => {
    // Under the old, position-independent model, isolated "a"'s implicit dependency on every
    // other check could conflict with "b"'s explicit dependsOn: ["a"] (a real mutual cycle). Under
    // the new positional model, isolated "a" (declared first) only implicitly depends on checks
    // declared *before* it (none here) so there is no implicit edge for "b"'s real, backward
    // dependsOn to conflict with. See specs/execution.md.
    expect(() => {
      validateRepoContractConfig(
        malformed({
          checks: {
            a: { run: "echo a", isolated: true, policy: okPolicy },
            b: { run: "echo b", dependsOn: ["a"], policy: okPolicy },
          },
          spawn: okSpawn,
          env: okEnv,
        }),
      )
    }).not.toThrow()
  })

  it("accepts an isolated check alongside unrelated sibling checks with no dependsOn at all", () => {
    expect(() => {
      validateRepoContractConfig(
        malformed({
          checks: {
            a: { run: "echo a", policy: okPolicy },
            b: { run: "echo b", policy: okPolicy },
            c: { run: "echo c", isolated: true, policy: okPolicy },
          },
          spawn: okSpawn,
          env: okEnv,
        }),
      )
    }).not.toThrow()
  })

  it("accepts two isolated checks in the same run: their implicit 'everyone else' edges must not fold into a false cycle with each other", () => {
    expect(() => {
      validateRepoContractConfig(
        malformed({
          checks: {
            a: { run: "echo a", isolated: true, policy: okPolicy },
            b: { run: "echo b", isolated: true, policy: okPolicy },
            c: { run: "echo c", policy: okPolicy },
          },
          spawn: okSpawn,
          env: okEnv,
        }),
      )
    }).not.toThrow()
  })

  it("accepts an isolated check with an explicit dependsOn on another isolated check", () => {
    expect(() => {
      validateRepoContractConfig(
        malformed({
          checks: {
            a: { run: "echo a", isolated: true, policy: okPolicy },
            b: { run: "echo b", isolated: true, dependsOn: ["a"], policy: okPolicy },
          },
          spawn: okSpawn,
          env: okEnv,
        }),
      )
    }).not.toThrow()
  })

  it("still rejects a genuine mutual dependsOn between two isolated checks, as a forward reference", () => {
    try {
      validateRepoContractConfig(
        malformed({
          checks: {
            a: { run: "echo a", isolated: true, dependsOn: ["b"], policy: okPolicy },
            b: { run: "echo b", isolated: true, dependsOn: ["a"], policy: okPolicy },
          },
          spawn: okSpawn,
          env: okEnv,
        }),
      )
      expect.unreachable("expected validateRepoContractConfig to throw")
    } catch (error) {
      expect(error).toBeInstanceOf(DependencyDeclaredLaterError)
      const typed = error as DependencyDeclaredLaterError
      expect(typed.checkId).toBe("a")
      expect(typed.dependencyId).toBe("b")
    }
  })

  it("rejects a check with a missing policy", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a" }))
    }).toThrow(/policy must be a function/)
  })

  it("rejects a check whose policy is not a function", () => {
    expect(() => {
      validateRepoContractConfig(configWith({ run: "echo a", policy: "true" }))
    }).toThrow(/policy must be a function/)
  })

  it("includes the offending checkId in the thrown error, prefixed identically to InvalidCheckConfigError's own message format", () => {
    try {
      validateRepoContractConfig(
        malformed({
          checks: { "my-check": { run: 5, policy: okPolicy } },
          spawn: okSpawn,
          env: okEnv,
        }),
      )
      expect.unreachable("expected validateRepoContractConfig to throw")
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidCheckConfigError)
      const typed = error as InvalidCheckConfigError
      expect(typed.checkId).toBe("my-check")
      expect(typed.message).toBe(
        'Invalid check config for "my-check": run must be a string or an array of strings.',
      )
    }
  })

  it("InvalidRepoContractConfigError's message is exactly config-prefixed plus the reason", () => {
    try {
      validateRepoContractConfig(malformed(null))
      expect.unreachable("expected validateRepoContractConfig to throw")
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidRepoContractConfigError)
      expect((error as Error).message).toBe(
        "Invalid repo-contract config: config must be an object.",
      )
    }
  })

  describe("redact", () => {
    const check = (redact: unknown) => () => {
      validateRepoContractConfig(malformed({ checks: {}, spawn: okSpawn, env: okEnv, redact }))
    }

    it("accepts settings with only names, only values, or neither", () => {
      expect(check({ getIsSecretName: () => true })).not.toThrow()
      expect(check({ values: ["a"] })).not.toThrow()
      expect(check({})).not.toThrow()
    })

    it("rejects null with the object kind in the message", () => {
      expect(check(null)).toThrow(
        new InvalidRepoContractConfigError(
          "redact must be false or an object with getIsSecretName and values, got object.",
        ),
      )
    })

    it("rejects names that is not a function with the exact message", () => {
      expect(check({ getIsSecretName: "x" })).toThrow(
        new InvalidRepoContractConfigError(
          "redact.getIsSecretName must be a function that takes a variable name and returns true for a secret.",
        ),
      )
    })

    it("rejects values holding any non-string", () => {
      const message = new InvalidRepoContractConfigError(
        "redact.values must be an array of strings.",
      )
      expect(check({ values: ["a", 1] })).toThrow(message)
      expect(check({ values: "a" })).toThrow(message)
    })

    it.each(["hex", "emails"])("accepts %s as true or false and rejects anything else", (name) => {
      expect(check({ [name]: true })).not.toThrow()
      expect(check({ [name]: false })).not.toThrow()
      expect(check({ [name]: "yes" })).toThrow(
        new InvalidRepoContractConfigError(`redact.${name} must be true or false, got string.`),
      )
      expect(check({ [name]: 1 })).toThrow(
        new InvalidRepoContractConfigError(`redact.${name} must be true or false, got number.`),
      )
    })
  })
})
