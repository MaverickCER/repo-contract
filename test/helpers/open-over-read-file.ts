import path from "node:path"

/**
 * An `open` for a test that mocks `node:fs/promises`' `readFile`. The code under test reads
 * through a no-follow handle; this handle serves whatever the `readFile` mock gives for the path,
 * so the test keeps controlling the bytes.
 * @param read - the test's `readFile` mock.
 * @returns an `open` whose handle is a regular file holding those bytes.
 */
export function openOver(read: (file: string, encoding?: string) => Promise<unknown>) {
  return (file: string) =>
    Promise.resolve({
      stat: () => Promise.resolve({ isFile: () => true }),
      readFile: async () => String(await read(file, "utf8")),
      close: () => Promise.resolve(),
    })
}

/**
 * The `realpath` that goes with {@link openOver}. Windows has no no-follow flag, so there the code
 * compares the opened file's real path with the expected one. These files are not links, so each path
 * is its own real path, in the system's own separators, as the real call gives it.
 * @param file - the path asked about.
 * @returns the same path, normalized.
 */
export function realpathOver(file: string): Promise<string> {
  return Promise.resolve(path.normalize(file))
}
