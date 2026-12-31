import type { Stats } from "node:fs"

/** The error the CLI throws for a path that is there but cannot be read: code REPO_CONTRACT_FS_UNREADABLE. */
export type FsUnreadableError = Error & {
  readonly code: "REPO_CONTRACT_FS_UNREADABLE"
  readonly docs: string
  readonly path: string
  readonly errno: string
  readonly developerMessage: string
}
export function ownErrorCode(error: unknown): string | undefined
export function isAbsent(error: unknown): boolean
export function unreadableError(file: string, error: unknown): FsUnreadableError
export function getHasPath(file: string): boolean
export function statIfPresent(file: string): Stats | undefined
export function readTextIfPresent(file: string): Promise<string | undefined>
