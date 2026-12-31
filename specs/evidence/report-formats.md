# Evidence: report formats and the Windows install path

Each record follows Dev/_briefs/RESEARCH_STANDARD_2026-12-23.md: the question, the sources for and against, what
decided, the confidence, the read date and what would change it. Every source below was downloaded raw with `curl`
on 2026-12-23, and each quoted phrase was found verbatim in it with `grep`. The first 16 hex digits of each file's
SHA-256:

| Source                | URL                                                                                                                     | SHA-256 prefix     |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------ |
| CTRF spec             | `https://raw.githubusercontent.com/ctrf-io/ctrf/main/spec/ctrf.md`                                                      | `4f7a36c43c3a58c8` |
| CTRF CHANGELOG        | `https://raw.githubusercontent.com/ctrf-io/ctrf/main/CHANGELOG.md`                                                      | `9cd2f07a47f710d1` |
| CWE-798               | `https://cwe.mitre.org/data/definitions/798.html`                                                                       | `0be5fb97e4c70736` |
| CWE-1395              | `https://cwe.mitre.org/data/definitions/1395.html`                                                                      | `aed2a26d76f98c6b` |
| GitHub SARIF support  | `https://docs.github.com/en/code-security/code-scanning/integrating-with-code-scanning/sarif-support-for-code-scanning` | `827e86191713e133` |
| Node `npm.cmd`        | `https://raw.githubusercontent.com/nodejs/node/main/deps/npm/bin/npm.cmd`                                               | `21b46c69ad6e2f23` |
| Node `corepack.cmd`   | `https://raw.githubusercontent.com/nodejs/node/main/deps/corepack/shims/corepack.cmd`                                   | `c50dc5168eff5c1e` |
| OpenVEX spec          | `https://raw.githubusercontent.com/openvex/spec/main/OPENVEX-SPEC.md`                                                   | `9375415ccb351260` |
| OpenVEX schema        | `https://raw.githubusercontent.com/openvex/spec/main/openvex_json_schema.json`                                          | `9373597734ed1d3e` |
| in-toto test-result   | `https://raw.githubusercontent.com/in-toto/attestation/main/spec/predicates/test-result.md`                             | `69908e4283311276` |
| in-toto Statement     | `https://raw.githubusercontent.com/in-toto/attestation/main/spec/v1/statement.md`                                       | `cbe684a18b812b8b` |
| actions/attest        | `https://raw.githubusercontent.com/actions/attest/main/README.md`                                                       | `126485fd4507e056` |
| gh attestation verify | `https://cli.github.com/manual/gh_attestation_verify`                                                                   | `108441ddae80788c` |
| Node release schedule | `https://raw.githubusercontent.com/nodejs/Release/main/schedule.json`                                                   | `50fe35a4df02398f` |

## CTRF `specVersion`

- **Question:** which CTRF version should `renderCtrf` declare?
- **For 0.4.0:** the spec text (`spec/ctrf.md` in github.com/ctrf-io/ctrf) heads itself "Version: 0.4.0" and says
  the version "corresponds directly to the CTRF `specVersion` field". The CHANGELOG's latest entry is `[0.4.0]`, the
  newest tag is `v0.4.0`, and the docs at ctrf.io say their examples follow 0.4.0.
- **Against or open:** the schema accepts any `MAJOR.MINOR.PATCH`, so it does not pin a version. The spec is a
  Working Draft, and before 1.0 a minor release may break compatibility. The tag and CHANGELOG dates differ by two
  days.
- **Decision:** `0.4.0`, because the normative spec text says so. A test validates the output against the published
  schema.
- **Confidence:** high. **Would change it:** a later CTRF tag, or a spec change to `specVersion`'s meaning.

## CWE ids in `renderSarif`

- **Question:** which CWE entries describe a committed secret, and a dependency with a known vulnerability?
- **Secrets:** CWE-798 "Use of Hard-coded Credentials" (Base, mapping ALLOWED "with careful review of mapping
  notes"). Its children CWE-259 (password) and
  CWE-321 (cryptographic key) are narrower. The secrets check finds keys and tokens of many kinds, so the parent fits.
- **Dependencies:** CWE-1395 "Dependency on Vulnerable Third-Party Component" (Class, mapping ALLOWED-WITH-REVIEW;
  its page says it has no Base-level children). Against: CWE-937 is a grouping whose mapping is PROHIBITED, and
  CWE-1104 is about unmaintained components, not known vulnerabilities.
- **Decision:** 798 and 1395, each replaceable through the `weaknesses` option.
- **Confidence:** high for 798; medium for 1395, since MITRE asks for review when mapping to it. **Would change it:**
  a Base-level child of 1395, or a mapping change on either page.

## SARIF `suppressions` in GitHub code scanning

- **Question:** what does GitHub code scanning do with a result that carries a SARIF `suppressions` array?
- **Found:** GitHub's "SARIF support for code scanning" page says "code scanning will only use the following
  supported properties", and the word "suppression" appears nowhere on the page.
- **Not found:** no GitHub page that says such a result is hidden or dismissed.
- **Decision:** `renderSarif` writes suppressions as SARIF 2.1.0 defines them, and its documentation says code
  scanning may show those results as open alerts and to leave `waived` out for that upload. This is a judgement.
- **Confidence:** medium. **Would change it:** GitHub documenting the property, or an upload test in CI.

## Windows: starting a package manager without a shell

- **Question:** on Windows, how can `init --install` start npm, pnpm or Yarn with no shell?
- **Found:** Node's `deps/npm/bin/npm.cmd` runs `%~dp0\node_modules\npm\bin\npm-cli.js` with `%~dp0\node.exe`, but
  first prefers an npm under the global prefix. `deps/corepack/shims/corepack.cmd` runs `..\dist\corepack.js`. An
  npm, pnpm or Yarn that launches a command sets `npm_execpath` to its own entry script.
- **Not verified:** the MSI installer's layout; this rests on the shims' relative paths.
- **Decision:** use `npm_execpath` when it names this manager's script, else the bundled npm or corepack script
  beside `node.exe`.
- **Confidence:** medium until a Windows CI run of `init --install`. **Would change it:** that run failing.

## OpenVEX statuses from exception types

- **Question:** which OpenVEX status and fields does each exception type map to?
- **Found:** OpenVEX 0.2.0 requires `not_affected` to carry a `justification` label or an `impact_statement`, and
  `affected` to carry an `action_statement`. `component_not_present` means "the component is not included".
- **Decision:** `dev-only-not-shipped` is `not_affected` with `component_not_present`, since a dev dependency is not
  in the published tarball. `validated-false-positive` is `not_affected` with the record's justification as the impact
  statement, since no single label fits every false positive. Every other type is `affected`, with the remediation as
  the action statement. This is a judgement about what each exception type means, not a rule the spec states.
- **Confidence:** medium. **Would change it:** a record schema field that names the OpenVEX justification directly.

## in-toto and signing

- **Question:** how should a verdict be attested and signed?
- **Found:** the test-result predicate (v0.1) has `result` (`PASSED`, `WARNED` or `FAILED`), `configuration`,
  `url` and the three test-name lists. A Statement's subjects "MUST have `digest` set". `actions/attest` builds the
  Statement itself from `subject-path` and takes `predicate-type` and `predicate-path` for a custom predicate.
  `gh attestation verify` enforces `https://slsa.dev/provenance/v1` by default, and `--predicate-type` selects
  another.
- **Decision:** `renderTestResultAttestation` writes the whole Statement, and the Guide passes its `.predicate` to
  `actions/attest`, pinned to v4.2.2 by its tag's commit (`git ls-remote`).
- **Confidence:** high for the formats. Signing has not been run in this repository's CI.
