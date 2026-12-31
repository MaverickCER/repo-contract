import type { StandardSchemaV1 } from "../standard-schema/types.js"
import { holdExceptionRegistry } from "./hold-exception-registry.js"
import { loadExceptionRegistry } from "./load-exception-registry.js"
import type { ExceptionRegistryRecord } from "./reconcile-exceptions.js"
import { writeExceptionRegistry } from "./write-exception-registry.js"

/** The records `update` asks to write, or `undefined` to leave the registry as it is. */
export type ExceptionRegistryUpdate = readonly ExceptionRegistryRecord[] | undefined

/** What {@link updateExceptionRegistry} did. `stage` says which step stopped it. */
export type UpdateExceptionRegistryResult =
  | { readonly ok: true; readonly written: boolean }
  | {
      readonly ok: false
      readonly stage: "hold" | "load" | "write"
      readonly errors: readonly string[]
    }

/**
 * Reads an exception registry, applies `update` to its records and writes the result, holding the registry the whole
 * time ({@link holdExceptionRegistry}), so that two commands at once never drop each other's change. The write goes
 * through a temporary file and a rename ({@link writeExceptionRegistry}).
 * @param input - the registry and the change.
 * @param input.path - the registry file. A missing file is an empty registry.
 * @param input.schema - the schema its records must satisfy. A registry that fails it is left unchanged.
 * @param input.update - the new records from the current ones, read under the hold; `undefined` writes nothing. It
 *   may throw: the hold is released and the error is rethrown, with nothing written.
 * @param input.waitMs - how long to wait for another holder; 30 seconds by default.
 * @returns whether it wrote, or the stage that stopped it and why.
 * @throws {unknown} whatever `update` throws.
 * @example
 * ```ts
 * import { createExceptionRegistryStandardSchema, updateExceptionRegistry } from "repo-contract/helpers"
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
 * const result = await updateExceptionRegistry({
 *   path: ".repo-contract/exceptions/waivers.json",
 *   schema,
 *   update: (records) => records.map((record) => (record.id === "waiver:a" ? { ...record, owner: "team-a" } : record)),
 * })
 * if (!result.ok) throw new Error(result.errors.join("\n"))
 * ```
 */
export async function updateExceptionRegistry<T>(input: {
  readonly path: string
  readonly schema: StandardSchemaV1<unknown, readonly T[]>
  readonly update: (
    records: readonly T[],
  ) => ExceptionRegistryUpdate | Promise<ExceptionRegistryUpdate>
  readonly waitMs?: number
}): Promise<UpdateExceptionRegistryResult> {
  const { path, schema, update, waitMs } = input
  const hold = await holdExceptionRegistry({ path, waitMs })
  if (!hold.ok) return { ok: false, stage: "hold", errors: [hold.error] }
  try {
    const loaded = await loadExceptionRegistry({ path, schema })
    if (!loaded.ok) return { ok: false, stage: "load", errors: loaded.errors }
    const records = await update(loaded.records)
    if (records === undefined) return { ok: true, written: false }
    const written = await writeExceptionRegistry({ path, records })
    if (!written.ok) return { ok: false, stage: "write", errors: [written.error] }
    return { ok: true, written: written.written }
  } finally {
    await hold.release()
  }
}
