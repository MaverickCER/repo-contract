import * as pathModule from "node:path"
import { describe, expect, it } from "vitest"
import { ownConfig, ownEntry, ownFields, parseOwnJson } from "../../../src/parsing/own-fields.js"
import type { RepoContractConfig } from "../../../src/types.js"

describe("ownFields", () => {
  it("copies a plain object into one with no prototype and the same fields", () => {
    const value = { a: 1, nested: { b: [2, { c: 3 }] } }
    const copy = ownFields(value)
    expect(copy).not.toBe(value)
    expect(Object.getPrototypeOf(copy)).toBeNull()
    expect(Object.getPrototypeOf(copy.nested)).toBeNull()
    expect(Object.getPrototypeOf(copy.nested.b[1])).toBeNull()
    expect({
      ...copy,
      nested: { ...copy.nested, b: [2, { ...(copy.nested.b[1] as object) }] },
    }).toEqual(value)
  })

  it("makes a new list, its plain objects copied", () => {
    const item = { a: 1 }
    const list = [item, 2]
    const copy = ownFields(list)
    expect(copy).not.toBe(list)
    expect(copy[0]).not.toBe(item)
    expect(Object.getPrototypeOf(copy[0])).toBeNull()
    expect(copy[1]).toBe(2)
  })

  it("returns primitives and null as they are", () => {
    expect(ownFields(5)).toBe(5)
    expect(ownFields("text")).toBe("text")
    expect(ownFields(null)).toBeNull()
    expect(ownFields<unknown>(undefined)).toBeUndefined()
  })

  it("keeps class instances, module namespaces and Standard Schema objects as they are", () => {
    const pattern = /x/
    const date = new Date(0)
    const schema = { "~standard": { version: 1 }, field: { a: 1 } }
    const copy = ownFields({ pattern, date, schema, module: pathModule })
    expect(copy.pattern).toBe(pattern)
    expect(copy.date).toBe(date)
    expect(copy.schema).toBe(schema)
    expect(copy.module).toBe(pathModule)
  })

  it("keeps a function with no prototype as it is", () => {
    const bare = Object.setPrototypeOf(() => 1, null) as () => number
    expect(ownFields({ bare }).bare).toBe(bare)
    expect(ownConfig(bare as unknown as RepoContractConfig)).toBe(bare)
  })

  it("copies an object with no prototype", () => {
    const bare: Record<string, unknown> = { __proto__: null }
    bare.a = { b: 1 }
    const copy = ownFields(bare)
    expect(copy).not.toBe(bare)
    expect(Object.getPrototypeOf(copy.a)).toBeNull()
  })

  it("copies a list that holds itself once, and the copy holds itself", () => {
    const list: unknown[] = []
    list.push(list)
    const copy = ownFields(list)
    expect(copy).not.toBe(list)
    expect(copy[0]).toBe(copy)
  })

  it("copies an object that holds itself once, and the copy holds itself", () => {
    const value: Record<string, unknown> = { a: 1 }
    value.self = value
    const copy = ownFields(value)
    expect(copy).not.toBe(value)
    expect(copy.self).toBe(copy)
  })

  it("copies an object reached twice into one shared copy", () => {
    const shared = { a: 1 }
    const copy = ownFields({ left: shared, right: shared })
    expect(copy.left).not.toBe(shared)
    expect(copy.left).toBe(copy.right)
  })
})

describe("ownConfig", () => {
  it("copies every field but keeps the run-wide env as the same object", () => {
    const env = { PATH: "/bin" }
    const checks = { lint: { command: "eslint" } }
    const config = { env, checks } as unknown as RepoContractConfig
    const copy = ownConfig(config) as unknown as { env: object; checks: { lint: object } }
    expect(copy).not.toBe(config)
    expect(Object.getPrototypeOf(copy)).toBeNull()
    expect(copy.env).toBe(env)
    expect(copy.checks).not.toBe(checks)
    expect(Object.getPrototypeOf(copy.checks.lint)).toBeNull()
    expect(copy.checks.lint).toEqual({ ...checks.lint })
  })

  it("copies a field named like env but different, such as an empty key", () => {
    const field = { a: 1 }
    const copy = ownConfig({ "": field } as unknown as RepoContractConfig) as unknown as Record<
      string,
      object
    >
    expect(copy[""]).not.toBe(field)
  })

  it("returns a value that is not a plain object as it is, for validation to reject", () => {
    expect(ownConfig(null as unknown as RepoContractConfig)).toBeNull()
    expect(ownConfig("config" as unknown as RepoContractConfig)).toBe("config")
    const list = [{ a: 1 }] as unknown as RepoContractConfig
    expect(ownConfig(list)).toBe(list)
    const bareList = Object.setPrototypeOf([{ a: 1 }], null) as unknown as RepoContractConfig
    expect(ownConfig(bareList)).toBe(bareList)
    expect(ownConfig(pathModule as unknown as RepoContractConfig)).toBe(pathModule)
  })
})

describe("parseOwnJson", () => {
  it("makes every object in the result without a prototype", () => {
    const value = parseOwnJson('{"a":{"b":[{"c":1}]}}') as { a: { b: [object] } }
    expect(Object.getPrototypeOf(value)).toBeNull()
    expect(Object.getPrototypeOf(value.a)).toBeNull()
    expect(Object.getPrototypeOf(value.a.b[0])).toBeNull()
    expect(Array.isArray(value.a.b)).toBe(true)
    expect(parseOwnJson("3")).toBe(3)
  })

  it("keeps an own __proto__ key as data, not as a prototype", () => {
    const value = parseOwnJson('{"__proto__":{"a":1}}') as object
    expect(Object.getPrototypeOf(value)).toBeNull()
    expect(Object.keys(value)).toEqual(["__proto__"])
  })

  it("reads null, inside a list and an object too", () => {
    expect(parseOwnJson("null")).toBeNull()
    expect(JSON.stringify(parseOwnJson('{"a":null,"b":[null]}'))).toBe('{"a":null,"b":[null]}')
  })

  it("refuses text that is not JSON", () => {
    expect(() => parseOwnJson("{")).toThrow(SyntaxError)
  })
})

describe("ownEntry", () => {
  it("reads an own entry and finds nothing for an inherited key", () => {
    expect(ownEntry({ a: 1 }, "a")).toBe(1)
    expect(ownEntry({ a: 1 }, "toString")).toBeUndefined()
  })
})
