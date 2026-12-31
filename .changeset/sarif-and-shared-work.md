---
"repo-contract": minor
---

Add `renderSarif`, which writes a run's verdict as a SARIF 2.1.0 log for code scanning.
Add `renderReport`, which writes any of them by name, and `--format` and `--output` on the generated runner.
`renderSarif` can mark waived findings as suppressed and links the secrets and dependency checks to CWE ids.
Add `renderJunit`, `renderCtrf`, `renderAnnotations` and `renderBadge` for test tabs, dashboards, pull requests and badges.
Add `renderTestResultAttestation` (an in-toto test-result statement) and `renderOpenVex` (OpenVEX from waived advisories).
Add `cacheStoreConformance`, `createMemoryCacheStore`, `writeFileAtomically` and an optional `environment` in `cacheKey`.
Add the `dedupe` config option: identical non-isolated checks share one spawn and its evidence.
Run logs and merged mutation reports are written atomically.
