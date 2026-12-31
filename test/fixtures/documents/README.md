# Documents written by published versions

Each folder holds the `Evidence` and `Verdict` documents that one published version of repo-contract wrote, for
`test/unit/schema/schema-versions.test.ts`: documents a consumer already has must keep validating.

They come from the npm registry tarballs, checked against the registry's `dist.integrity`:

| Version | `dist.integrity`                                                                                  |
| ------- | ------------------------------------------------------------------------------------------------- |
| 0.11.4  | `sha512-U1dcXrzDG3I0MfBB/QOAIUg0gqY7yN4z19UK4pBotNciAO+IPHBoMXXOi5kX9Fs8d5GXKN/oxZAipGjjUiHNfQ==` |
| 0.16.0  | `sha512-Ny0m0A9FJnVxTaJ8FTxG8ALP/RF1GMd0JWx+dw8Z4tw6ztMijECi3fk5LXfikPIqE4CvB5FlMNgNUPvDf9nSRA==` |

Each version ran three checks with Node's own `spawn`: one that exits 0 and passes, one that exits 3 and fails, and
one with JSON output whose policy warns. `serializeRun` wrote the two files. The absolute path of the `node` binary
was replaced with `node`. Add a folder the same way when a version changes a document's shape.
