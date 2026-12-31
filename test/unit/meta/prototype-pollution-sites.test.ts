// A test that pollutes a prototype does it only through test/helpers/polluted-prototype.ts, which puts every member
// back before it answers the outcome, so every assertion runs on clean prototypes. This finds every other prototype
// write in the scanned scope (test/helpers/test-scope.ts) by syntax, checks that the scope holds every file the test runner runs,
// and checks the helper itself.
import { subtle } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"
import { createContext, runInContext } from "node:vm"
import { describe, expect, it } from "vitest"
import {
  createAssignedMembers,
  createHiddenMembers,
  createWebCryptoMembers,
  runWithPollutedPrototype,
} from "../../helpers/polluted-prototype.js"
import { findPrototypeWrites } from "../../helpers/prototype-writes.js"
import {
  listRunnerFiles,
  listScope,
  listSources,
  ROOT,
  RUNNABLE,
  RUNNER_CONFIGS,
} from "../../helpers/test-scope.js"

const HELPER = "test/helpers/polluted-prototype.ts"
const SELF = "test/unit/meta/prototype-pollution-sites.test.ts"

/**
 * Prototypes handed on or kept that were read and found to write nothing. Keyed by file and shape, with how many
 * times it occurs; a row nothing matches any more fails as stale.
 */
const REVIEWED: readonly {
  readonly site: string
  readonly times: number
  readonly reason: string
}[] = []

describe("prototype writes in the tests", () => {
  it("finds each shape of write, and no read, spy or write to an object of the test's own", () => {
    const sample = [
      'Object.defineProperty(Object.prototype, "a", { value: 1, configurable: true })',
      "Object.defineProperties(Array.prototype, {})",
      'Reflect.set(Object.prototype, "b", 1)',
      'Reflect.deleteProperty(Object.prototype, "a")',
      "Object.prototype.c = 1",
      '(Object.prototype as Record<string, unknown>)["d"] ??= 2',
      'delete (Object.prototype as Record<string, unknown>)["d"]',
      "const o: { __proto__?: unknown } = {}; o.__proto__.e = 1",
      'Object.defineProperty(Object.getPrototypeOf({}), "f", { value: 1 })',
      "Object.assign(Function.prototype, { g: 1 })",
      "// reads, spies and own objects:",
      "const read = Object.prototype.toString",
      'vi.spyOn(Response.prototype, "json")',
      "class Mine {}; (Mine.prototype as { h?: number }).h = 1",
      'Object.defineProperty({}, "i", { value: 1 })',
      "const code = 'Object.prototype.x = 1'",
      "// names bound to a prototype, prototypes handed on, and plans for a look-alike the file did not import:",
      "const OP = Object.prototype as Record<string, unknown>",
      'OP["j"] = 1',
      'delete OP["j"]',
      'const AP = OP; Reflect.set(AP, "k", 1)',
      'pollute(String.prototype, "l")',
      "const TARGETS = [Array.prototype]",
      "const plan = { target: Array.prototype, members: [] }",
      "runWithPollutedPrototype({ target: Function.prototype, members: [] }, run)",
      'Object.getOwnPropertyDescriptor(Object.prototype, "m")',
      "const shape = { class: Object.getPrototypeOf(error) }",
      'Reflect.set(Reflect.getPrototypeOf({}) as object, "n", 1)',
      '(({}) as Record<string, Record<string, unknown>>)[`__proto__`]["o"] = 1',
      "const kid: { __proto__?: unknown } = {}; kid.__proto__ = null",
      "Function.prototype.bind2 ||= () => 0",
      "Object.prototype.nested.deep = 1",
      "const copy = { ...Object.prototype }",
      'const key = "__proto__"',
    ].join(";\n")
    expect(
      findPrototypeWrites("sample.ts", sample).map(
        (write) => `${String(write.line)} ${write.shape}`,
      ),
    ).toEqual([
      "1 Object.defineProperty(Object.prototype)",
      "2 Object.defineProperties(Array.prototype)",
      "3 Reflect.set(Object.prototype)",
      "4 Reflect.deleteProperty(Object.prototype)",
      "5 assign Object.prototype",
      "6 assign Object.prototype",
      "7 delete Object.prototype",
      "8 assign __proto__",
      "9 Object.defineProperty(Object.getPrototypeOf())",
      "10 Object.assign(Function.prototype)",
      "19 assign alias OP (Object.prototype)",
      "20 delete alias OP (Object.prototype)",
      "21 Reflect.set(alias AP (Object.prototype))",
      "22 pass String.prototype to pollute",
      "23 store Array.prototype",
      "24 store Array.prototype",
      "25 store Function.prototype",
      "28 Reflect.set(Reflect.getPrototypeOf())",
      "29 assign __proto__",
      "30 set __proto__",
      "31 assign Function.prototype",
      "32 assign Object.prototype",
    ])
  })

  it("finds writes through call, apply and bind, a push, an update and other spellings of a prototype", () => {
    const sample = [
      'import { runWithPollutedPrototype as polluted } from "../../helpers/polluted-prototype.js"',
      'Object.defineProperty.call(null, Object.prototype, "a", { value: 1 })',
      'Reflect.set.call(null, Object.prototype, "b", 1)',
      "Object.assign.call(null, Object.prototype, {})",
      'Reflect.set.apply(null, [String.prototype, "c", 1])',
      "const define = Object.defineProperty.bind(null, Array.prototype)",
      "targets.push(Object.prototype)",
      "pollute.call(null, Map.prototype)",
      "Object.prototype.n++",
      "--String.prototype.n",
      'Object["prototype"].x = 1',
      "globalThis.Object.prototype.y = 1",
      "({}).constructor.prototype.z = 1",
      "const { prototype } = Object; prototype.w = 1",
      "const { prototype: AP } = Array; AP.v = 1",
      "Headers.prototype.u = 1",
      "Buffer.prototype.t = 1",
      "// reads, and the plan of the imported helper:",
      'Object.prototype.hasOwnProperty.call(Object.prototype, "s")',
      "polluted({ target: Set.prototype, members: [] }, run)",
      "function runWithPollutedPrototype(plan: unknown) { return plan }",
      "runWithPollutedPrototype({ target: WeakMap.prototype, members: [] })",
      'import { runWithPollutedPrototype as other } from "./elsewhere.js"',
      "other({ target: Date.prototype, members: [] })",
    ].join(";\n")
    expect(
      findPrototypeWrites("sample.ts", sample).map(
        (write) => `${String(write.line)} ${write.shape}`,
      ),
    ).toEqual([
      "2 Object.defineProperty.call(Object.prototype)",
      "3 Reflect.set.call(Object.prototype)",
      "4 Object.assign.call(Object.prototype)",
      "5 Reflect.set.apply(String.prototype)",
      "5 store String.prototype",
      "6 Object.defineProperty.bind(Array.prototype)",
      "7 pass Object.prototype to targets.push",
      "8 pass Map.prototype to pollute.call",
      "9 update Object.prototype",
      "10 update String.prototype",
      "11 assign Object.prototype",
      "12 assign Object.prototype",
      "13 assign constructor.prototype",
      "14 assign alias prototype (Object.prototype)",
      "15 assign alias AP (Array.prototype)",
      "16 assign Headers.prototype",
      "17 assign Buffer.prototype",
      "22 store WeakMap.prototype",
      "24 store Date.prototype",
    ])
  })

  it("scans every file the test runner runs, and prints the list it scanned", () => {
    const scanned = listScope()
    console.info(
      `prototype writes: scanned ${String(scanned.length)} files:\n${scanned.join("\n")}`,
    )
    const missing: string[] = []
    for (const config of RUNNER_CONFIGS) {
      const run = listRunnerFiles(config)
      if (run.length === 0) missing.push(`${config}: the runner listed no files`)
      for (const file of run) if (!scanned.includes(file)) missing.push(`${config}: ${file}`)
    }
    expect(missing, `run but not scanned:\n${missing.join("\n")}`).toEqual([])
  }, 180_000)

  it("writes a prototype only through test/helpers/polluted-prototype.ts", () => {
    const files = listScope().filter((file) => file !== HELPER)
    expect(files.length, "the walk found the test files").toBeGreaterThan(300)
    expect(files).toContain(SELF)
    const found = files.flatMap((file) =>
      findPrototypeWrites(file, readFileSync(path.join(ROOT, file), "utf8")),
    )
    const left = new Map(REVIEWED.map((row) => [row.site, row.times]))
    const writes: string[] = []
    for (const write of found) {
      const site = `${write.file} ${write.shape}`
      const times = left.get(site) ?? 0
      if (times > 0) left.set(site, times - 1)
      else writes.push(`${write.file}:${String(write.line)} ${write.shape}`)
    }
    for (const [site, times] of left) {
      if (times > 0) writes.push(`stale reviewed row: ${site} (${String(times)} left)`)
    }
    expect(writes, `pollute through runWithPollutedPrototype:\n${writes.join("\n")}`).toEqual([])
    // It parses every runnable file, about 20 s idle: the base limit failed it under load, so it gets the scan's limit.
  }, 180_000)
})

describe("runWithPollutedPrototype", () => {
  it("answers what a synchronous run returned, read while polluted, with Object.prototype clean again", () => {
    const outcome = runWithPollutedPrototype(
      [["pollutedReturn", { value: 7, configurable: true }]],
      (): unknown => Reflect.get({}, "pollutedReturn"),
    )
    const left = Object.hasOwn(Object.prototype, "pollutedReturn")
    expect([outcome, left]).toEqual([{ ok: true, value: 7 }, false])
  })

  it("createAssignedMembers puts each value as a plain assignment would: enumerable, writable and configurable", () => {
    const outcome = runWithPollutedPrototype(
      createAssignedMembers({ pollutedA: 1, pollutedB: "two" }),
      () => {
        const names: string[] = []
        for (const name in {}) names.push(name)
        const a: unknown = Reflect.get({}, "pollutedA")
        return {
          names,
          a,
          descriptor: Object.getOwnPropertyDescriptor(Object.prototype, "pollutedB"),
        }
      },
    )
    const left = ["pollutedA", "pollutedB"].filter((name) => Object.hasOwn(Object.prototype, name))
    expect([outcome, left]).toEqual([
      {
        ok: true,
        value: {
          names: ["pollutedA", "pollutedB"],
          a: 1,
          descriptor: { value: "two", writable: true, enumerable: true, configurable: true },
        },
      },
      [],
    ])
  })

  it("createAssignedMembers lists integer keys first, as Reflect.ownKeys does", () => {
    expect(createAssignedMembers({ b: 1, 2: 2, a: 3 }).map(([key]) => key)).toEqual(["2", "b", "a"])
  })

  it("createAssignedMembers puts a symbol key too", () => {
    const key = Symbol("polluted")
    const outcome = runWithPollutedPrototype(createAssignedMembers({ [key]: 5 }), () =>
      Object.getOwnPropertyDescriptor(Object.prototype, key),
    )
    expect([outcome, Object.hasOwn(Object.prototype, key)]).toEqual([
      { ok: true, value: { value: 5, writable: true, enumerable: true, configurable: true } },
      false,
    ])
  })

  it("refuses, before defining anything, a member that would be left non-configurable", () => {
    let ran = false
    let thrown = ""
    try {
      runWithPollutedPrototype(
        [
          ["pollutedFirst", { value: 1, configurable: true }],
          ["pollutedStuck", { value: 2 }],
        ],
        () => {
          ran = true
        },
      )
    } catch (error) {
      thrown = String(error)
    }
    const left = ["pollutedFirst", "pollutedStuck"].filter((name) =>
      Object.hasOwn(Object.prototype, name),
    )
    expect([ran, left, thrown]).toEqual([
      false,
      [],
      "Error: pollutedStuck could not be put back: give its descriptor configurable: true.",
    ])
  })

  it("lets a descriptor leave configurable out when the member it replaces is configurable", () => {
    const holder = { held: 1 }
    const outcome = runWithPollutedPrototype(
      { target: holder, members: [["held", { value: 2 }]] },
      () => holder.held,
    )
    expect([outcome, Object.getOwnPropertyDescriptor(holder, "held")]).toEqual([
      { ok: true, value: 2 },
      { value: 1, writable: true, enumerable: true, configurable: true },
    ])
  })

  it("createHiddenMembers puts one value that for...in and spreads do not see", () => {
    const outcome = runWithPollutedPrototype(createHiddenMembers("pollutedHidden", 3), () => {
      const names: string[] = []
      for (const name in {}) names.push(name)
      const empty = {}
      const read: unknown = Reflect.get({}, "pollutedHidden")
      return { names, read, spread: { ...empty } }
    })
    expect([outcome, Object.hasOwn(Object.prototype, "pollutedHidden")]).toEqual([
      { ok: true, value: { names: [], read: 3, spread: {} } },
      false,
    ])
  })

  it("replaces a member a prototype holds and puts its own descriptor back", () => {
    const before = Object.getOwnPropertyDescriptor(String.prototype, "indexOf")
    const outcome = runWithPollutedPrototype(
      { target: String.prototype, members: [["indexOf", { value: () => 99, configurable: true }]] },
      () => "abc".indexOf("b"),
    )
    const after = Object.getOwnPropertyDescriptor(String.prototype, "indexOf")
    expect(outcome).toEqual({ ok: true, value: 99 })
    expect(after).toEqual(before)
    expect("abc".indexOf("b")).toBe(1)
  })

  it("reads no descriptor field from a polluted Object.prototype, when it defines or puts back", () => {
    const names = ["get", "set", "writable", "laterMember"]
    let outcome: unknown
    expect(() => {
      outcome = runWithPollutedPrototype(
        [
          ["get", { value: () => "forged", configurable: true, writable: true }],
          ["set", { value: () => undefined, configurable: true, writable: true }],
          ["writable", { value: true, configurable: true, writable: true }],
          ["laterMember", { value: 1, configurable: true }],
        ],
        () => ({}),
      )
    }).not.toThrow()
    expect(outcome).toEqual({ ok: true, value: {} })
    expect(
      Object.getOwnPropertyNames(Object.prototype).filter((name) => names.includes(name)),
    ).toEqual([])
  })

  it("writes no array index while an Array.prototype index is polluted", () => {
    // A member that cannot come back must still be named, though a setter on Array.prototype[0] drops index writes.
    const locked = {}
    let thrown = ""
    try {
      runWithPollutedPrototype(
        [
          {
            target: Array.prototype,
            members: [["0", { get: () => undefined, set: () => undefined, configurable: true }]],
          },
          { target: locked, members: [["kept", { value: 1, configurable: true }]] },
        ],
        // The run locks the member, so it cannot come back.
        () => Object.defineProperty(locked, "kept", { configurable: false }),
      )
    } catch (error) {
      thrown = String(error)
    }
    expect(Object.getOwnPropertyDescriptor(Array.prototype, "0")).toBeUndefined()
    expect(thrown).toContain("A prototype still holds kept")
  })

  it("uses no iterator protocol while polluted", () => {
    const refuse = (name: string): PropertyDescriptor => ({
      get: () => {
        throw new Error(`${name} was read`)
      },
      configurable: true,
    })
    const arrayIterator: unknown = Object.getPrototypeOf([][Symbol.iterator]())
    if (typeof arrayIterator !== "object" || arrayIterator === null) {
      throw new Error("no array iterator prototype")
    }
    let outcome: unknown
    expect(() => {
      outcome = runWithPollutedPrototype(
        [
          { target: Array.prototype, members: [[Symbol.iterator, refuse("Symbol.iterator")]] },
          { target: arrayIterator, members: [["next", refuse("next")]] },
          {
            target: Object.prototype,
            members: [
              ["next", refuse("next")],
              ["return", refuse("return")],
            ],
          },
        ],
        () => 7,
      )
    }).not.toThrow()
    expect(outcome).toEqual({ ok: true, value: 7 })
    expect(typeof Reflect.getOwnPropertyDescriptor(arrayIterator, "next")?.value).toBe("function")
  })

  it("removes a member for an undefined descriptor and puts it back", () => {
    const before = Object.getOwnPropertyDescriptor(Object.prototype, "hasOwnProperty")
    const outcome = runWithPollutedPrototype(
      [["hasOwnProperty", undefined]],
      () => "hasOwnProperty" in {},
    )
    const after = Object.getOwnPropertyDescriptor(Object.prototype, "hasOwnProperty")
    expect(outcome).toEqual({ ok: true, value: false })
    expect(after).toEqual(before)
  })

  it("answers what run threw or rejected with, with the prototypes clean again", async () => {
    const thrown = new Error("thrown while polluted")
    const sync = runWithPollutedPrototype(
      [["pollutedThrow", { value: 1, configurable: true }]],
      () => {
        throw thrown
      },
    )
    const later = await runWithPollutedPrototype(
      [["pollutedReject", { value: 1, configurable: true }]],
      async () => {
        await Promise.resolve()
        throw thrown
      },
    )
    const left = ["pollutedThrow", "pollutedReject"].filter((key) =>
      Object.hasOwn(Object.prototype, key),
    )
    expect([sync, later, left]).toEqual([
      { ok: false, error: thrown },
      { ok: false, error: thrown },
      [],
    ])
  })

  it("keeps a polluted then from changing a synchronous answer", () => {
    const outcome = runWithPollutedPrototype(
      [
        [
          "then",
          {
            value: (resolve: (value: unknown) => void) => {
              resolve("forged")
            },
            configurable: true,
          },
        ],
      ],
      () => ({ kept: true }),
    )
    const left = Object.hasOwn(Object.prototype, "then")
    expect([outcome, left]).toEqual([{ ok: true, value: { kept: true } }, false])
  })

  it("keeps a synchronous run synchronous: a microtask it queues sees a clean prototype", async () => {
    let seen: boolean | undefined
    const outcome = runWithPollutedPrototype(
      [["pollutedTick", { value: 1, configurable: true }]],
      () => {
        queueMicrotask(() => {
          seen = Object.hasOwn(Object.prototype, "pollutedTick")
        })
        return "queued"
      },
    )
    const answeredAt = seen
    await Promise.resolve()
    expect([outcome, answeredAt, seen]).toEqual([{ ok: true, value: "queued" }, undefined, false])
  })

  it("refuses a member it cannot define in a fresh realm, runs nothing, and puts back what it defined", () => {
    // A non-configurable member on another realm's Object.prototype, so this realm's prototypes are never locked.
    const realm = createContext({})
    const realmObjectPrototype: unknown = runInContext(
      'Object.defineProperty(Object.prototype, "locked", { value: 1, configurable: false }); Object.prototype',
      realm,
    )
    if (typeof realmObjectPrototype !== "object" || realmObjectPrototype === null) {
      throw new Error("no realm prototype")
    }
    let ran = false
    let thrown: unknown
    try {
      runWithPollutedPrototype(
        [
          {
            target: Object.prototype,
            members: [["pollutedFirst", { value: 1, configurable: true }]],
          },
          { target: realmObjectPrototype, members: [["locked", { value: 2, configurable: true }]] },
        ],
        () => {
          ran = true
        },
      )
    } catch (error) {
      thrown = error
    }
    const left = Object.hasOwn(Object.prototype, "pollutedFirst")
    const kept: unknown = Object.getOwnPropertyDescriptor(realmObjectPrototype, "locked")?.value
    expect([ran, left, kept, String(thrown)]).toEqual([
      false,
      false,
      1,
      "Error: Cannot define locked on that prototype.",
    ])
  })

  it("tells a target from a pair by its own field, while another plan has polluted target", () => {
    const outcome = runWithPollutedPrototype(createHiddenMembers("target", {}), () =>
      runWithPollutedPrototype([["pollutedInner", { value: 1, configurable: true }]], (): unknown =>
        Reflect.get({}, "pollutedInner"),
      ),
    )
    expect([outcome, Object.hasOwn(Object.prototype, "target")]).toEqual([
      { ok: true, value: { ok: true, value: 1 } },
      false,
    ])
  })

  it("puts back a member that held NaN, which === would call changed", () => {
    const holder = { n: Number.NaN }
    const outcome = runWithPollutedPrototype(
      { target: holder, members: [["n", { value: 1, configurable: true }]] },
      () => holder.n,
    )
    expect([outcome, holder.n]).toEqual([{ ok: true, value: 1 }, Number.NaN])
  })

  it("keeps what run threw, or the define that failed, as the cause when a member does not come back", async () => {
    // A target whose members cannot be deleted: a member it did not hold can never be put back.
    const sticky = (): object => new Proxy({}, { deleteProperty: () => false })
    const thrown = new Error("thrown while polluted")
    const causeOf = (error: unknown): unknown => (error instanceof Error ? error.cause : "no Error")
    let sync: unknown
    try {
      runWithPollutedPrototype(
        { target: sticky(), members: [["k", { value: 1, configurable: true }]] },
        (): number => {
          throw thrown
        },
      )
    } catch (error) {
      sync = error
    }
    let later: unknown
    try {
      await runWithPollutedPrototype(
        { target: sticky(), members: [["k", { value: 1, configurable: true }]] },
        async () => {
          await Promise.resolve()
          throw thrown
        },
      )
    } catch (error) {
      later = error
    }
    let setup: unknown
    try {
      runWithPollutedPrototype(
        [
          { target: sticky(), members: [["k", { value: 1, configurable: true }]] },
          { target: Object.freeze({}), members: [["locked", { value: 2, configurable: true }]] },
        ],
        () => undefined,
      )
    } catch (error) {
      setup = error
    }
    expect([String(sync), causeOf(sync), causeOf(later), String(causeOf(setup))]).toEqual([
      "Error: A prototype still holds k: the run left it so it could not be put back.",
      thrown,
      thrown,
      "Error: Cannot define locked on that prototype.",
    ])
    // As the engine defines it for `new Error(message, { cause })`: own, writable, configurable, not enumerable.
    expect(
      sync instanceof Error ? Object.getOwnPropertyDescriptor(sync, "cause") : "no Error",
    ).toEqual({
      value: thrown,
      writable: true,
      enumerable: false,
      configurable: true,
    })
  })

  it("refuses a plan that names Promise.prototype's constructor or Promise[Symbol.species], and runs nothing", () => {
    let ran = 0
    const refusal = (attempt: () => unknown): string => {
      try {
        attempt()
      } catch (error) {
        return String(error)
      }
      return "no error"
    }
    const constructor = refusal(() =>
      runWithPollutedPrototype(
        {
          target: Promise.prototype,
          members: [["constructor", { value: Object, configurable: true }]],
        },
        () => (ran += 1),
      ),
    )
    const species = refusal(() =>
      runWithPollutedPrototype(
        { target: Promise, members: [[Symbol.species, { value: Object, configurable: true }]] },
        () => (ran += 1),
      ),
    )
    expect([
      ran,
      constructor,
      species,
      Promise.prototype.constructor,
      Reflect.get(Promise, Symbol.species),
    ]).toEqual([
      0,
      "Error: constructor on Promise decides how the helper waits for the run: test it without the helper.",
      "Error: Symbol(Symbol.species) on Promise decides how the helper waits for the run: test it without the helper.",
      Promise,
      Promise,
    ])
  })
})

/** A WebCrypto call, or a computed member of `subtle`, by text: a mention in a comment counts too, which only over-asks. */
const WEBCRYPTO_CALL =
  /\bsubtle\s*(\??\.\s*(encrypt|decrypt|sign|verify|digest|generateKey|deriveKey|deriveBits|importKey|exportKey|wrapKey|unwrapKey)\b|\[)/

describe("createWebCryptoMembers", () => {
  it("plants the six WebCrypto optional members with the values that weaken a call leaving them out", () => {
    const members = createWebCryptoMembers().map(([key, descriptor]): unknown[] => {
      const value: unknown = descriptor?.value
      return [key, value]
    })
    expect(members).toEqual([
      ["length", 8],
      ["tagLength", 32],
      ["additionalData", new Uint8Array([1])],
      ["saltLength", 0],
      ["namedCurve", "P-256"],
      ["hash", "SHA-1"],
    ])
  })

  it("gives new additionalData bytes on each call", () => {
    const [first, second] = [createWebCryptoMembers(), createWebCryptoMembers()].map(
      (members): unknown => members.find(([key]) => key === "additionalData")?.[1]?.value,
    )
    expect(first).not.toBe(second)
  })

  it("puts every member back", () => {
    const outcome = runWithPollutedPrototype(createWebCryptoMembers(), () =>
      ["length", "tagLength", "saltLength", "namedCurve", "hash"].map((key): unknown =>
        Reflect.get({}, key),
      ),
    )
    const left = [
      "length",
      "tagLength",
      "additionalData",
      "saltLength",
      "namedCurve",
      "hash",
    ].filter((key) => Object.getOwnPropertyDescriptor(Object.prototype, key) !== undefined)
    expect([outcome, left]).toEqual([{ ok: true, value: [8, 32, 0, "P-256", "SHA-1"] }, []])
  })

  it("leaves a call that sets every member unchanged: the same AES-GCM bytes, polluted and clean", async () => {
    const key = await subtle.importKey("raw", new Uint8Array(32).fill(7), "AES-GCM", false, [
      "encrypt",
    ])
    const encrypt = async (): Promise<number[]> => {
      const params = {
        name: "AES-GCM",
        iv: new Uint8Array(12),
        tagLength: 128,
        additionalData: new Uint8Array(0),
      }
      return [...new Uint8Array(await subtle.encrypt(params, key, new Uint8Array(16)))]
    }
    const clean = await encrypt()
    const polluted = await runWithPollutedPrototype(createWebCryptoMembers(), encrypt)
    expect([clean.length, polluted]).toEqual([32, { ok: true, value: clean }])
  })
})

describe("WebCrypto sites", () => {
  it("has, for each source file that calls WebCrypto, a test that imports it and plants createWebCryptoMembers", () => {
    const sites = listSources().filter((file) =>
      WEBCRYPTO_CALL.test(readFileSync(path.join(ROOT, file), "utf8")),
    )
    const planting = listScope()
      .filter((file) => file !== SELF && RUNNABLE.test(file))
      .map((file) => readFileSync(path.join(ROOT, file), "utf8"))
      .filter((text) => text.includes("createWebCryptoMembers("))
    // A site is covered by a test that plants the members and imports the site's module, by its file name.
    const missing = sites.filter((site) => {
      const stem = path.posix.basename(site).replace(/\.[^.]+$/, "")
      const imports = new RegExp(
        `/${stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\.[cm]?[jt]sx?)?["']`,
      )
      return !planting.some((text) => imports.test(text))
    })
    expect(
      missing,
      `these call WebCrypto, and no test that imports them runs it under createWebCryptoMembers():\n${missing.join("\n")}`,
    ).toEqual([])
  })
})
