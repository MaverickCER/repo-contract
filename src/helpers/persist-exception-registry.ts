/**
 * The read, reconcile, write-back sequence every registry-backed check runs. It is the one place a
 * check writes to the consumer's tree: a blank stub for each new finding, and a stale record kept
 * so the check's policy can fail on it.
 */
import { mkdir as mkdirFromFs } from "node:fs/promises"
import path from "node:path"
import type { StandardSchemaV1 } from "../standard-schema/types.js"
import { flattenExceptionRecords } from "./exception-record.js"
import { reconcileExceptions } from "./reconcile-exceptions.js"
import { holdExceptionRegistry } from "./hold-exception-registry.js"
import { loadExceptionRegistry } from "./load-exception-registry.js"
import { writeExceptionRegistry } from "./write-exception-registry.js"

/** A registry after a batch of findings was reconciled against it and written back. */
export interface PersistedExceptionRegistry<TRecord> {
  /** The records that match a finding of this run. */
  readonly activeRecords: readonly TRecord[]
  /** The records no finding matches; kept so the policy can fail on them. */
  readonly staleRecords: readonly TRecord[]
  /** The ids of the blank stubs added for new findings. */
  readonly newStubIds: readonly string[]
}

/** The reconciled registry, or the rationale a check fails with when it cannot be read or written. */
export type PersistExceptionRegistryResult<TRecord> =
  | { readonly ok: true; readonly registry: PersistedExceptionRegistry<TRecord> }
  | { readonly ok: false; readonly rationale: string }

/**
 * Reconciles findings against existing records and writes the registry back: a blank stub for
 * each new finding, a stale record kept for the policy to fail on.
 * It writes the `existing` records it is given and holds nothing, so a change another command made after they were
 * read is overwritten. {@link loadAndReconcileExceptionRegistry} reads and writes under one hold; use it unless the
 * records come from somewhere other than the file.
 * @param options - The arguments, as one object.
 * @param options.registryPath - the registry's absolute path.
 * @param options.registryRelativePath - its repository-relative path, for rationales.
 * @param options.existing - the records already loaded.
 * @param options.findings - this run's findings.
 * @param options.createStub - builds a blank record for a finding.
 * @returns the reconciled registry, or the rationale to fail with.
 * @example
 * ```ts
 * import { createExceptionRegistryStandardSchema, loadExceptionRegistry, reconcileAndPersistExceptionRegistry } from "repo-contract/helpers"
 *
 * interface Waiver {
 *   readonly id: string
 *   readonly version: number
 *   readonly justification: string
 *   readonly owner: string
 * }
 *
 * const schema = createExceptionRegistryStandardSchema<Waiver>({
 *   namespace: "waiver:",
 *   metadataKeys: ["owner"],
 *   validateRecord: ({ core, raw, index, errors }) => {
 *     if (typeof raw.owner !== "string") {
 *       errors.push(`exceptions[${index}].owner must be a string.`)
 *       return undefined
 *     }
 *     return { ...core, owner: raw.owner }
 *   },
 * })
 *
 * const path = "/repo/.repo-contract/exceptions/waivers.json"
 * const loaded = await loadExceptionRegistry({ path, schema })
 * const result = await reconcileAndPersistExceptionRegistry({
 *   registryPath: path,
 *   registryRelativePath: ".repo-contract/exceptions/waivers.json",
 *   existing: loaded.ok ? loaded.records : [],
 *   findings: [{ id: "waiver:src/a.ts" }],
 *   createStub: (_finding, id) => ({ id, version: 2, justification: "", owner: "" }),
 * })
 * if (result.ok) console.log(result.registry.newStubIds)
 * ```
 */
export async function reconcileAndPersistExceptionRegistry<
  TFinding extends { readonly id: string },
  TRecord extends { readonly id: string },
>(options: {
  readonly registryPath: string
  readonly registryRelativePath: string
  readonly existing: readonly TRecord[]
  readonly findings: readonly TFinding[]
  readonly createStub: (finding: TFinding, id: string) => TRecord
}): Promise<PersistExceptionRegistryResult<TRecord>> {
  const { registryPath, registryRelativePath, existing, findings, createStub } = options
  const reconciled = reconcileExceptions<TFinding, TRecord>({
    existing,
    findings,
    deriveId: (finding) => finding.id,
    createStub,
  })
  if (!reconciled.ok) {
    return {
      ok: false,
      rationale: `${registryRelativePath} could not be reconciled: ${reconciled.error}`,
    }
  }
  const { activeRecords, staleRecords, newStubIds } = reconciled.reconciliation

  try {
    await mkdirFromFs(path.dirname(registryPath), { recursive: true })
    const write = await writeExceptionRegistry({
      path: registryPath,
      records: flattenExceptionRecords([...activeRecords, ...staleRecords]),
    })
    if (!write.ok) {
      return { ok: false, rationale: `Writing ${registryRelativePath} failed: ${write.error}` }
    }
  } catch (error) {
    return {
      ok: false,
      rationale: `Could not write ${registryRelativePath}: ${error instanceof Error ? error.message : String(error)}`,
    }
  }

  return { ok: true, registry: { activeRecords, staleRecords, newStubIds } }
}

/**
 * Loads a registry, reconciles findings against it and writes it back, holding the registry throughout
 * ({@link holdExceptionRegistry}), so a record another command changes at the same time is never lost.
 * @param options - The arguments, as one object.
 * @param options.registryPath - the registry's absolute path.
 * @param options.registryRelativePath - its repository-relative path, for rationales.
 * @param options.schema - validates the file's records.
 * @param options.findings - this run's findings.
 * @param options.createStub - builds a blank record for a finding.
 * @returns the reconciled registry, or the rationale to fail with.
 * @example
 * ```ts
 * import { createExceptionRegistryStandardSchema, loadAndReconcileExceptionRegistry } from "repo-contract/helpers"
 *
 * interface Waiver {
 *   readonly id: string
 *   readonly version: number
 *   readonly justification: string
 *   readonly owner: string
 * }
 *
 * const schema = createExceptionRegistryStandardSchema<Waiver>({
 *   namespace: "waiver:",
 *   metadataKeys: ["owner"],
 *   validateRecord: ({ core, raw, index, errors }) => {
 *     if (typeof raw.owner !== "string") {
 *       errors.push(`exceptions[${index}].owner must be a string.`)
 *       return undefined
 *     }
 *     return { ...core, owner: raw.owner }
 *   },
 * })
 *
 * const findings = [{ id: "waiver:src/a.ts" }]
 * const result = await loadAndReconcileExceptionRegistry({
 *   registryPath: "/repo/.repo-contract/exceptions/waivers.json",
 *   registryRelativePath: ".repo-contract/exceptions/waivers.json",
 *   schema,
 *   findings,
 *   createStub: (_finding, id) => ({ id, version: 2, justification: "", owner: "" }),
 * })
 * if (!result.ok) throw new Error(result.rationale)
 * ```
 */
export async function loadAndReconcileExceptionRegistry<
  TFinding extends { readonly id: string },
  TRecord extends { readonly id: string },
>(options: {
  readonly registryPath: string
  readonly registryRelativePath: string
  readonly schema: StandardSchemaV1<unknown, readonly TRecord[]>
  readonly findings: readonly TFinding[]
  readonly createStub: (finding: TFinding, id: string) => TRecord
}): Promise<PersistExceptionRegistryResult<TRecord>> {
  const { registryPath, registryRelativePath, schema, findings, createStub } = options
  // The registry is held from before it is read until after it is written, so a record another command changes in
  // the meantime is never overwritten with the copy read here.
  const hold = await holdExceptionRegistry({ path: registryPath })
  if (!hold.ok) {
    return { ok: false, rationale: `Could not write ${registryRelativePath}: ${hold.error}` }
  }
  try {
    const loaded = await loadExceptionRegistry({ path: registryPath, schema })
    if (!loaded.ok) {
      return {
        ok: false,
        rationale: [
          `${registryRelativePath} failed to load and was left unchanged:`,
          ...loaded.errors.map((error) => `- ${error}`),
        ].join("\n"),
      }
    }
    return await reconcileAndPersistExceptionRegistry({
      registryPath,
      registryRelativePath,
      existing: loaded.records,
      findings,
      createStub,
    })
  } finally {
    await hold.release()
  }
}
