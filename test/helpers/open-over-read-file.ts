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
