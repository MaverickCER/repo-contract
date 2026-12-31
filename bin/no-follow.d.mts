/** What `readRegularNoFollow` found at a path. */
export type NoFollowRead =
  | { readonly kind: "file"; readonly bytes: Buffer }
  | { readonly kind: "link" | "directory" | "other" | "absent" }

/** One entry `walkTreeNoFollow` visits. */
export type NoFollowEntry =
  | { readonly relative: string; readonly kind: "file"; readonly bytes: Buffer }
  | { readonly relative: string; readonly kind: "link"; readonly target: string }
  | { readonly relative: string; readonly kind: "other" }

export function readRegularNoFollow(file: string): NoFollowRead
export function readTextNoFollow(file: string): string | undefined
export function walkTreeNoFollow(
  start: string,
  label: string,
  visit: (entry: NoFollowEntry) => void,
): void
export function createFileWithin(root: string, relative: string, content: string): boolean
export function createSetupReaders(dir: string): {
  kindOf: (file: string) => Promise<"file" | "dir" | "link" | "other" | undefined>
  readFile: (file: string) => Promise<string | undefined>
}
