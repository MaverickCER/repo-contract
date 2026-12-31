# Evidence: the glob and minimatch dev advisories

Read on 2026-12-23 under Dev/_briefs/RESEARCH_STANDARD_2026-12-23.md. Sources are `npm audit`, `npm view` and the
published tarballs, downloaded with `npm pack`.

## glob

- **Question:** can the dev tree move off the glob versions that GHSA-3g3m-2fjr-6pw4, GHSA-qxr8-q827-836c (9.0.0 to
  14.0.5) and GHSA-ph72-6qx5-m2gq (10.4.0 to 15.0.4, read on 2026-12-30 from GitHub's advisory API) cover?
- **Found:** glob 15.0.5 declares the same Node engines as glob 13 (`20 || >=22`). With glob 15.0.20 installed, the five
  packages that load it (linkinator, arborist, map-workspaces, cacache and ts-json-schema-generator) import, and a
  direct `glob()` call returns the files it should.
- **Decision:** the override `"glob@>=9 <15.0.5": "^15.0.5"`, scoped to the affected range so older glob lines stay
  as they are. It stands only if the full gate passes with it.
- **Would change it:** any gate step failing with glob 15.

## minimatch

Read again on 2026-12-30.

- **Question:** can the dev tree move off the minimatch versions that GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4
  cover (7.0.0 to 11.0.7)?
- **For:** `eslint-plugin-import-x@4.20.5` declares `^9.0.9 || ^10.2.6 || ^11.0.12`.
- **Against:** `typedoc@0.28.20`, the latest release, declares `^10.2.5` and calls `matchOne`, which minimatch 11 made
  private.
- **Found:** IPC's TypeDoc configuration loads a plugin, `config/typedoc-minimatch`, that puts `matchOne` back. With
  minimatch 11.0.31 installed, `npm run docs:api:report` writes the same report.
- **Decision:** the overrides `"minimatch@>=7.4.0 <11.0.10": "^11.0.10"` and, under `typedoc`, `"minimatch": "^11.0.8"`.
  The package has no runtime dependencies, so no published code carries minimatch.
- **Revisit:** when typedoc declares minimatch 11: then both overrides can go. Check with
  `npm view typedoc dependencies.minimatch`.
