/**
 * The registry-lifecycle half of `repo-contract/helpers`. `reconcileExceptions` diffs a check's
 * raw findings against its already-loaded exception registry. `serializeExceptionRegistry`
 * renders the reconciled records back to their canonical on-disk form. Both are pure; the only
 * I/O is `writeExceptionRegistry`, in a separate module. See
 * specs/exceptions.md's "The exception registry is the review
 * surface" section for the model these serve. A check emits 100% of its findings. Reconciliation
 * maintains one record per finding (a fresh stub for a new one). Stale records are surfaced,
 * never removed.
 */

import { required } from "../parsing/required.js"

/**
 * The three fields every exception record in `.repo-contract/exceptions/*.json` carries, whatever
 * the owning check. A registry adds its typed fields on top; this is the shared core the
 * generic machinery (`reconcileExceptions`, `serializeExceptionRegistry`,
 * `validateExceptionRegistry` in `exception-record.ts`) relies on.
 * @public
 */
export interface ExceptionRecordCore {
  /** The check-namespaced semantic identity of the finding this record waives (e.g. `"suppression:eslint:no-console:src/foo.ts:<module>"`). Equals the finding id; a record whose id matches no current finding is stale. Never derived from prose. */
  readonly id: string
  /** Record-schema version. */
  readonly version: number
  /** The one human-authored field: why this guardrail is deliberately bypassed, and what was checked to confirm the finding is real. `""` in a freshly scaffolded stub (the policy, not the validator, rejects a blank/placeholder value). */
  readonly justification: string
}

/**
 * The outcome of reconciling one run's findings against one exception registry.
 * @public
 */
export interface ExceptionReconciliation<TFinding, TRecord> {
  /** Each finding paired with the existing record it matched, in `findings` order. */
  readonly matchedPairs: readonly { readonly finding: TFinding; readonly record: TRecord }[]
  /** Every record to persist as live: matched records verbatim, plus one fresh `createStub` per unmatched finding. Never contains a stale record. */
  readonly activeRecords: readonly TRecord[]
  /** Existing records whose id matched no finding this run. They are surfaced for the policy to fail on and **never removed** here: retiring one is an explicit human edit. */
  readonly staleRecords: readonly TRecord[]
  /** The ids of the stubs created this run: a subset of `activeRecords`' ids. */
  readonly newStubIds: readonly string[]
}

/**
 * Reconciles this run's raw findings against the check's already-loaded, already-validated
 * exception registry. Pure and add-only: it never mutates a matched record and never removes a
 * stale one.
 *
 * `deriveId` must be **injective** over `findings`: every independently-governable finding needs
 * a distinct id, or the mechanism cannot tell which finding a record's `justification` belongs to.
 * A collision is returned as `{ ok: false }`, naming both finding indices so the check can point a
 * developer at them. It is a condition a check must surface: the source holds two identical
 * directives.
 *
 * `createStub(finding, id)` is handed the canonical id, and its result's `id` is asserted equal to
 * it. A `createStub` that derives its identity differently gets a `{ ok: false }` bug report, never
 * a silently-mismatched record.
 *
 * Precondition: `existing` has already passed the check's registry validator (unique ids, correct
 * namespace). This function does not re-validate it.
 * @param input - The already-loaded registry, this run's findings, and the check-owned identity + stub callbacks.
 * @param input.existing - The validated records currently on disk.
 * @param input.findings - Every raw finding this run produced: nothing filtered.
 * @param input.deriveId - The finding's check-namespaced semantic id. Must be injective over `findings`.
 * @param input.createStub - Builds a fresh record for an unmatched finding; receives the canonical id and must return a record carrying it.
 * @returns The reconciliation, or the first integrity problem found.
 * @example
 * ```ts
 * import { reconcileExceptions } from "repo-contract/helpers"
 *
 * const existing = [{ id: "waiver:a", version: 2, justification: "Reviewed." }]
 * const reconciled = reconcileExceptions({
 *   existing,
 *   findings: [{ file: "a" }, { file: "b" }],
 *   deriveId: (finding) => `waiver:${finding.file}`,
 *   createStub: (_finding, id) => ({ id, version: 2, justification: "" }),
 * })
 * if (reconciled.ok) console.log(reconciled.reconciliation.newStubIds) // ["waiver:b"]
 * ```
 * @public
 */
export function reconcileExceptions<TFinding, TRecord extends { readonly id: string }>(input: {
  readonly existing: readonly TRecord[]
  readonly findings: readonly TFinding[]
  readonly deriveId: (finding: TFinding) => string
  readonly createStub: (finding: TFinding, id: string) => TRecord
}):
  | { readonly ok: true; readonly reconciliation: ExceptionReconciliation<TFinding, TRecord> }
  | { readonly ok: false; readonly error: string } {
  const { existing, findings, deriveId, createStub } = input

  const idByFirstIndex = new Map<string, number>()
  const identified: { readonly finding: TFinding; readonly id: string }[] = []
  for (const [index, finding] of findings.entries()) {
    const id = deriveId(finding)
    const prior = idByFirstIndex.get(id)
    if (prior !== undefined) {
      return {
        ok: false,
        error: `deriveId is not injective: findings at index ${String(prior)} and ${String(index)} both map to id ${JSON.stringify(id)}. Every independently-governable finding must have a distinct id. Make the two directives distinguishable.`,
      }
    }
    idByFirstIndex.set(id, index)
    identified.push({ finding, id })
  }

  const existingById = new Map<string, TRecord>()
  for (const record of existing) existingById.set(record.id, record)

  const matchedPairs: { readonly finding: TFinding; readonly record: TRecord }[] = []
  const activeRecords: TRecord[] = []
  const newStubIds: string[] = []

  for (const { finding, id } of identified) {
    const match = existingById.get(id)
    if (match !== undefined) {
      matchedPairs.push({ finding, record: match })
      activeRecords.push(match)
      continue
    }
    const stub = createStub(finding, id)
    if (stub.id !== id) {
      return {
        ok: false,
        error: `createStub returned a record whose id ${JSON.stringify(stub.id)} does not equal the canonical id ${JSON.stringify(id)} it was given.`,
      }
    }
    activeRecords.push(stub)
    newStubIds.push(id)
  }

  const liveIds = new Set(idByFirstIndex.keys())
  const staleRecords = existing.filter((record) => !liveIds.has(record.id))

  return {
    ok: true,
    reconciliation: { matchedPairs, activeRecords, staleRecords, newStubIds },
  }
}

/**
 * Rebuilds one record with a canonical key order: `id`, `version`, `justification`, then every
 * other own key in code-unit order. Records are flat (scalars and scalar arrays). A nested
 * metadata object would keep its inner keys in insertion order until this function is extended.
 * Keys are copied with `Object.defineProperty`, so an own `"__proto__"` key survives as a plain
 * data property. The setter would drop it, and the prototype is never mutated.
 * @param record - The record to reorder.
 * @param record.id - Its id, written first.
 * @returns A new object with the same entries in canonical key order.
 */
function canonicalRecord(record: { readonly id: string }): Record<string, unknown> {
  // Typed as `unknown` values: a record typed with an interface still holds any JSON value.
  const entries: readonly (readonly [string, unknown])[] = Object.entries(record)
  const values = new Map(entries)
  const ordered: Record<string, unknown> = {
    id: record.id,
    version: undefined,
    justification: undefined,
  }
  // A key named above keeps its place and gets its value here. JSON leaves out one that has none.
  for (const key of [...values.keys()].sort()) {
    // `Object.defineProperty`, not `ordered[key] = ...`, so an own `"__proto__"` key is stored as
    // a plain enumerable data property instead of being swallowed by the prototype setter. The
    // resulting object is only serialized and discarded, so leaving `writable`/`configurable` at
    // their `false` defaults is fine.
    Object.defineProperty(ordered, key, { value: values.get(key), enumerable: true })
  }
  return ordered
}

/**
 * One record a registry write accepts: any object with a string `id`. The union admits a record typed with an
 * `interface` (which has no index signature) and an object literal with extra keys (which a bare `{ id }` type
 * would refuse as excess properties).
 * @public
 */
export type ExceptionRegistryRecord =
  { readonly id: string } | (Readonly<Record<string, unknown>> & { readonly id: string })

/**
 * The canonical on-disk form of one exception registry: `{ "exceptions": [ ... ] }`. Records are
 * sorted ascending by `id` (code-unit order, locale-independent), with each record's keys in
 * `canonicalRecord` order. It uses a 2-space indent, `\n` line endings and a trailing newline. The
 * same records always serialize to identical bytes. A reconcile that changes nothing produces no
 * diff, and `writeExceptionRegistry` writes nothing.
 *
 * Assumes `records` have unique ids (the caller reconciled them and validated its registry).
 * @param records - The reconciled records (`activeRecords` plus any `staleRecords`, in any order).
 * @returns The exact file contents to persist.
 * @example
 * ```ts
 * import { writeFileSync } from "node:fs"
 * import { serializeExceptionRegistry } from "repo-contract/helpers"
 *
 * const records = [{ id: "waiver:b", justification: "" }, { id: "waiver:a", justification: "Reviewed." }]
 * writeFileSync("waivers.json", serializeExceptionRegistry(records)) // sorted by id
 * ```
 * @public
 * @throws {TypeError} If a record holds a value JSON cannot write, such as a `BigInt` or a circular reference.
 */
export function serializeExceptionRegistry(records: readonly ExceptionRegistryRecord[]): string {
  // `records` have unique ids by precondition. Ordering the ids (by UTF-16 code units, the
  // default string order) orders the records without a hand-written comparator.
  const byId = new Map(records.map((record) => [record.id, record]))
  const sorted = [...byId.keys()].sort().map((id) => required(byId, id))
  const canonical = sorted.map((record) => canonicalRecord(record))
  return `${JSON.stringify({ exceptions: canonical }, null, 2)}\n`
}
