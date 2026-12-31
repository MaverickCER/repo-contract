# presets

Ready-made checks for common TypeScript and JavaScript tools. Spread a preset into your
`checks` record and override what you need, most often `policy`.

A preset encodes how to run and read one tool, never what counts as good enough
(specs/surface.md). To change
what a factory preset runs, pass it options; overriding `run` directly is the escape hatch.

Experimental, and published under its `./presets` subpath. It is never re-exported from the
package root, and it re-exports nothing from there.

## Interfaces

### AdrGovernanceOptions

Options accepted by [createAdrGovernanceCheck](#createadrgovernancecheck).

#### Properties

##### adrDir?

```ts
readonly adrDir?: string;
```

The folder that holds the ADRs, as files named `NNNN-title.md`. No trailing slash.

###### Default Value

`"docs/decisions"`

##### base?

```ts
readonly base?: string;
```

The ref the branch is compared with. A ref that does not resolve reads as no change.

###### Default Value

`"origin/main"`

##### governed?

```ts
readonly governed?: readonly string[];
```

Path prefixes whose change needs an ADR, relative to the repository root, each ending in `/`.

###### Default Value

`["src/"]`

***

### AiReviewFinding

**`Beta`**

One finding in an AI reviewer's reply.

#### Properties

##### file

```ts
readonly file: string;
```

**`Beta`**

The file the finding is about, relative to the repository root. `""` when it is about no one file.

##### line

```ts
readonly line: number;
```

**`Beta`**

The 1-based line in `file`, or `0` when the finding has no single line.

##### reason

```ts
readonly reason: string;
```

**`Beta`**

What is wrong and why, in the reviewer's words.

##### rule

```ts
readonly rule: string;
```

**`Beta`**

A short name for the concern, such as `no-logging-in-library`.

##### score

```ts
readonly score: number;
```

**`Beta`**

The reviewer's confidence that the finding is real, from 0 to 1.

##### severity

```ts
readonly severity: "warn" | "error" | "info";
```

**`Beta`**

`error` for a defect, `warn` for a concern, `info` for a remark. Only `error` can fail the check.

***

### AiReviewOptions

**`Beta`**

Options accepted by [createAiReviewCheck](#createaireviewcheck). Only `agent` is required.

#### Properties

##### agent

```ts
readonly agent: readonly string[];
```

**`Beta`**

The agent's command line: its executable, then its arguments, for example
`["claude", "-p", "{prompt}"]`. Every `{prompt}` inside an argument becomes the prompt. With no
`{prompt}`, the prompt is appended as the last argument. The evidence records this command line.

##### credentials?

```ts
readonly credentials?: Readonly<Record<string, string | undefined>>;
```

**`Beta`**

Environment variables the agent authenticates with, by name, for example
`{ ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY }`. Each value reaches the agent's process
through the check's `env`, so it works when the runner sets `inheritEnv: false`. A value never
enters the command line, and every occurrence of it in a reason is replaced with `[redacted]`.
The evidence keeps the agent's stdout and stderr, so a value the agent prints lands there.
A name whose value is `undefined` or `""` is left unset and turns a `pass` into a `warn`.
Defaults to `{}`: the agent gets no credentials from the check.

###### Default Value

`{}`

##### cwd?

```ts
readonly cwd?: string;
```

**`Beta`**

The agent's working directory. Defaults to the runner's.

###### Default Value

```ts
the runner's working directory
```

##### errorThreshold?

```ts
readonly errorThreshold?: number;
```

**`Beta`**

An `error` finding at or above this confidence fails the check; below it, the finding warns. From 0 to 1. Defaults to `0.8`.

###### Default Value

`0.8`

##### fallback?

```ts
readonly fallback?: AiReviewReply;
```

**`Beta`**

The review used when the output cannot be parsed into an [AiReviewReply](#aireviewreply). Defaults to one
`warn` finding (rule `unparsed-output`, score 1) whose reason is "the reviewer's output could
not be parsed", so an unusable reply never passes silently. An `error` finding at score 1 here
makes an unusable reply fail the check.

###### Default Value

one `warn` finding, rule `unparsed-output`, score 1

##### files?

```ts
readonly files?: readonly string[];
```

**`Beta`**

Files the review is limited to, listed at the end of a string prompt. Empty by default: the agent reviews the repository's changes.

###### Default Value

`[]` (the repository's changes)

##### label?

```ts
readonly label?: string;
```

**`Beta`**

How the reasons name the reviewer. Defaults to `"The AI reviewer"`.

###### Default Value

`"The AI reviewer"`

##### prompt?

```ts
readonly prompt?: 
  | string
  | {
  file: string;
};
```

**`Beta`**

What the agent is asked. A string is the prompt text. `{ file }` hands the agent that path in
place of the text, for an agent that reads its prompt from a file. The default prompt asks for
[AiReviewReply](#aireviewreply) and shows an example of it. A replacement must ask for the same shape, or
every reply goes to `fallback`.

###### Default Value

a prompt that asks for `AiReviewReply` and shows an example

##### timeoutMs?

```ts
readonly timeoutMs?: number;
```

**`Beta`**

Milliseconds before the agent's process is stopped and the check fails. Defaults to `600_000` (10 minutes).

###### Default Value

`600_000` (10 minutes)

***

### AiReviewReply

**`Beta`**

The JSON reply [createAiReviewCheck](#createaireviewcheck) asks the reviewer for, and the shape of its `fallback`.

#### Properties

##### findings

```ts
readonly findings: readonly AiReviewFinding[];
```

**`Beta`**

Every finding, in any order. Empty when the reviewer found nothing.

##### summary

```ts
readonly summary: {
  score: number;
};
```

**`Beta`**

The reviewer's confidence in the change as a whole, from 0 to 1. The policy gates on `findings` only.

###### score

```ts
readonly score: number;
```

***

### ArethetypeswrongOptions

Options accepted by [createArethetypeswrongCheck](#createarethetypeswrongcheck).

#### Properties

##### ignoreResolutions?

```ts
readonly ignoreResolutions?: readonly AttwResolutionKind[];
```

Resolutions whose problems are dropped before judging. `["node10"]` suits a package that supports only `exports`-aware resolution. Defaults to none.

###### Default Value

`[]`

***

### BrokenLinksOptions

Options accepted by [createBrokenLinksCheck](#createbrokenlinkscheck).

#### Properties

##### maxRateLimited?

```ts
readonly maxRateLimited?: number;
```

The most links that may stay unverified because they answered HTTP 429 (a rate limit) before
the check fails. Setting it also turns on linkinator's `--retry-errors --retry-errors-count 3`,
which retries a 429 or a 5xx answer up to three times with a backoff of 2, 4 and 8 seconds
plus jitter, so a limit or a server error that clears does not fail the check. linkinator
8.1.0 retries a 429 there in its code (build/src/index.js:420-422), though its README names
only 5xx. `--retry` is not used: it waits as long as the host's `retry-after` asks, with no cap.
Left unset, a 429 link warns and is never counted as verified. The `strict` tier sets `0`.

###### Default Value

`undefined` (rate-limited links warn, and nothing is retried)

##### start?

```ts
readonly start?: string | readonly BrokenLinksStart[];
```

Where the crawl starts. A string is one HTML start point. Defaults to `"."`. A list runs one
crawl over every start point, served from the working directory. linkinator's Markdown mode
is all or nothing, so one `"markdown"` start turns it on for the whole crawl.

###### Default Value

`"."`

***

### BrokenLinksStart

One place a crawl starts, and how its files are read.

#### Properties

##### mode?

```ts
readonly mode?: "markdown" | "html";
```

`"markdown"` follows links in Markdown files; `"html"` (the default) reads HTML only.

##### path

```ts
readonly path: string;
```

A file or directory, relative to the working directory.

***

### ChangesetOptions

Options accepted by [createChangesetCheck](#createchangesetcheck).

#### Properties

##### base?

```ts
readonly base?: string;
```

The ref to compare against, as `git diff <base>...HEAD`. Pull-request builds must have fetched it.

###### Default Value

`"origin/main"`

##### paths?

```ts
readonly paths?: readonly string[];
```

Paths (files or directories, relative to the repository root) whose change needs a changeset.

###### Default Value

`["src/"]`

##### skipEnv?

```ts
readonly skipEnv?: string;
```

Name of an environment variable `repo-contract changeset` reads; when it is `"1"` the check passes
without looking at the diff (a "no changeset needed" label mapped to an env var in CI).

###### Default Value

`undefined` (no way to skip)

***

### CodeownersOptions

Options accepted by [createCodeownersCheck](#createcodeownerscheck).

#### Properties

##### requireCoverage?

```ts
readonly requireCoverage?: boolean;
```

When `true`, every file `git ls-files` lists must match a rule that names an owner.

###### Default Value

`false`

***

### CommandOptions

Options accepted by [createCommandCheck](#createcommandcheck).

#### Properties

##### id

```ts
readonly id: string;
```

Names the tool in rationales, such as `"ruff"`. Required and non-empty.

##### pass?

```ts
readonly pass?: CommandPass;
```

What counts as a pass.

###### Default Value

`{ exitCodes: [0] }`

##### run

```ts
readonly run: string | readonly string[];
```

The command to run: a string, split as a check's `run` string is (quotes group words, no shell), or an argv
array used as written.

***

### CommandPass

What counts as a pass for [createCommandCheck](#createcommandcheck).

#### Properties

##### exitCodes?

```ts
readonly exitCodes?: readonly number[];
```

Exit codes that pass. Any other exit code fails.

###### Default Value

`[0]`

##### stdoutMatches?

```ts
readonly stdoutMatches?: RegExp;
```

A regular expression that standard output must match to pass, such as `/no leaks found/`.
It must have no nested unbounded quantifier such as `(a+)+`, which can take super-linear time, and no `g` or
`y` flag.

###### Default Value

`undefined` (standard output is not read)

***

### CoverageOptions

Options accepted by [createCoverageCheck](#createcoveragecheck).

#### Properties

##### summary?

```ts
readonly summary?: string;
```

The `json-summary` report a test run wrote. Defaults to `"coverage/coverage-summary.json"`.

###### Default Value

`"coverage/coverage-summary.json"`

##### thresholds?

```ts
readonly thresholds?: CoverageThresholds;
```

Defaults to 80 on lines and statements. Given, it replaces the default whole.

###### Default Value

`{ lines: 80, statements: 80 }`

***

### CoverageThresholds

Minimum coverage per metric, in percent. A metric left out is not judged.

#### Properties

##### branches?

```ts
readonly branches?: number;
```

The minimum percentage of branches covered; a metric left out is not judged.

##### functions?

```ts
readonly functions?: number;
```

The minimum percentage of functions covered; a metric left out is not judged.

##### lines?

```ts
readonly lines?: number;
```

The minimum percentage of lines covered; a metric left out is not judged.

##### statements?

```ts
readonly statements?: number;
```

The minimum percentage of statements covered; a metric left out is not judged.

***

### CrapOptions

Options accepted by [createCrapCheck](#createcrapcheck).

#### Properties

##### coverage?

```ts
readonly coverage?: string;
```

The Istanbul `coverage-final.json` to score against. Defaults to `"coverage/coverage-final.json"`.

###### Default Value

`"coverage/coverage-final.json"`

##### ignore?

```ts
readonly ignore?: readonly string[];
```

Globs crap4ts skips.
Defaults to `[]`: nothing is skipped.

###### Default Value

`[]`

##### maxComplexity?

```ts
readonly maxComplexity?: number;
```

The highest cyclomatic complexity a function may have, however well covered. Defaults to `20`.

###### Default Value

`20`

##### report?

```ts
readonly report?: string;
```

Where crap4ts writes its JSON report. Defaults to `"reports/crap.json"`.

###### Default Value

`"reports/crap.json"`

##### src?

```ts
readonly src?: string | readonly string[];
```

The source directories to score. Defaults to `"src"`.

###### Default Value

`"src"`

##### threshold?

```ts
readonly threshold?: number;
```

The highest CRAP score a function may have. Defaults to `30`.

###### Default Value

`30`

***

### CspellOptions

Options accepted by [createCspellCheck](#createcspellcheck).

#### Properties

##### config?

```ts
readonly config?: string;
```

A cspell config file, passed as `--config`.
Not set by default: createCspellCheck finds its own config, such as `cspell.json`.

###### Default Value

`undefined` (cspell finds its own config)

##### globs?

```ts
readonly globs?: readonly string[];
```

Globs cspell checks. Files a `.gitignore` excludes are skipped, as cspell does by default.

###### Default Value

`["**/*.md"]`

***

### DistNoUrlsAllowEntry

One allowlisted URL (glob) and the reviewable reason it may ship.

#### Properties

##### reason

```ts
readonly reason: string;
```

Why this URL must ship in the build output. Required and non-empty: an allowlist entry without one fails the check.

##### url

```ts
readonly url: string;
```

A URL, or a glob (`*`, `**`, `?`, `[...]`, `{a,b}`; escape literals with ``) matched against each whole URL found.

***

### DistNoUrlsOptions

Options accepted by [createDistNoUrlsCheck](#createdistnourlscheck).

#### Properties

##### allow?

```ts
readonly allow?: readonly DistNoUrlsAllowEntry[];
```

URLs permitted in the output, each with a reason. Empty by default: the strictest policy is the default.

###### Default Value

`[]`

##### dir?

```ts
readonly dir?: string;
```

Build-output directory to scan, relative to the working directory. Defaults to `"dist"`.

###### Default Value

`"dist"`

***

### DuplicationOptions

Options accepted by [createDuplicationCheck](#createduplicationcheck).

#### Properties

##### maxPercentage?

```ts
readonly maxPercentage?: number;
```

The largest share of scanned lines that may be duplicated, in percent. A pass still lists every block. Defaults to `0`: any duplicated block fails.

###### Default Value

`0`

##### path?

```ts
readonly path?: string;
```

Directory to scan for duplicated code, passed straight through to jscpd as its positional target. Defaults to `"."`: narrow it (e.g. `"src"`) to scope the scan to your source tree.

###### Default Value

`"."`

***

### EditorconfigOptions

Options accepted by [createEditorconfigCheck](#createeditorconfigcheck).

#### Properties

##### exclude?

```ts
readonly exclude?: readonly string[];
```

Globs for paths not to check, matched against each path relative to the repository root, such as `"vendor/**"`:
`*` and `?` stay inside one directory, `**` crosses them, and `\x` is the literal x. editorconfig-checker's `Exclude`
takes regular expressions; globs here mean no pattern can backtrack. They add to the default excludes, which
`ignoreDefaults` turns off.

###### Default Value

`[]`

##### ignoreDefaults?

```ts
readonly ignoreDefaults?: boolean;
```

Check the paths the default excludes leave out too, as editorconfig-checker's `IgnoreDefaults` does. The defaults are
editorconfig-checker's own project rules at v4.1.0: version control folders, lock and generated files, logs, patches,
source maps and minified files.

###### Default Value

`false`

##### paths?

```ts
readonly paths?: readonly string[];
```

Files or directories to check, relative to the repository root.

###### Default Value

`[]` (every file git tracks or would track)

***

### EnginesOptions

Options accepted by [createEnginesCheck](#createenginescheck).

#### Properties

##### matrix?

```ts
readonly matrix?: readonly number[];
```

Node major versions your CI runs, such as `[20, 22]`. Each must be admitted by `engines.node`.

###### Default Value

`[]` (no matrix to compare)

***

### GitHubActionsOptions

Options accepted by [createGithubActionsCheck](#creategithubactionscheck).

#### Properties

##### actionlint?

```ts
readonly actionlint?: GitHubActionsToolMode;
```

Whether to run actionlint over the workflow files.

###### Default Value

`"auto"`

##### actionlintCommand?

```ts
readonly actionlintCommand?: readonly string[];
```

The command that starts actionlint, for an install that is not on the path.

###### Default Value

`["actionlint"]`

##### allowUnpinned?

```ts
readonly allowUnpinned?: readonly UnpinnedAllowEntry[];
```

`uses` values (or globs) allowed to stay unpinned, each with a reason.

###### Default Value

`[]`

##### dirs?

```ts
readonly dirs?: readonly string[];
```

Folders that hold workflow files, relative to the working directory.

###### Default Value

`[".github/workflows"]`

##### permissions?

```ts
readonly permissions?: boolean;
```

Fail a workflow whose job gets the default token: no top-level `permissions`, a job without its
own, or `write-all`.

###### Default Value

`true`

##### pinned?

```ts
readonly pinned?: boolean;
```

Fail an action that is not pinned to a full commit SHA.

###### Default Value

`true`

##### pullRequestTarget?

```ts
readonly pullRequestTarget?: boolean;
```

Fail a `pull_request_target` workflow that checks out the pull request head.

###### Default Value

`true`

##### zizmor?

```ts
readonly zizmor?: GitHubActionsToolMode;
```

Whether to run zizmor over the workflow files.

###### Default Value

`"auto"`

***

### LockfileOptions

Options accepted by [createLockfileCheck](#createlockfilecheck).

#### Properties

##### allowedHosts?

```ts
readonly allowedHosts?: readonly string[];
```

Host names a `resolved` URL may point at, for registry tarballs and `git+https` dependencies alike.
Anything else fails the check.

###### Default Value

`["registry.npmjs.org"]`

##### allowUnresolved?

```ts
readonly allowUnresolved?: boolean;
```

Pass an installed package that has no `resolved` URL. npm then fetches it from whichever registry
its config names (as with `omit-lockfile-registry-resolved`), so its host cannot be checked. Set
this only when you control that config in every place `npm install` runs.

###### Default Value

`false`

***

### MarkdownlintOptions

Options accepted by [createMarkdownlintCheck](#createmarkdownlintcheck).

#### Properties

##### config?

```ts
readonly config?: string;
```

A markdownlint config file, passed as `--config`.
Not set by default: markdownlint-cli2 finds its own config file.

###### Default Value

`undefined` (markdownlint-cli2 finds its own config)

##### glob?

```ts
readonly glob?: string;
```

Glob passed straight through to markdownlint-cli2 as its positional target. Defaults to `"**/*.md"`. Ignored when `globs` is set.

###### Default Value

`"**/*.md"`

##### globs?

```ts
readonly globs?: readonly string[];
```

Globs passed to markdownlint-cli2 in place of `glob`. Explicit globs such as `["*.md", "docs/**/*.md"]` keep the run out of `node_modules`.
Not set by default, so `glob` is used.

###### Default Value

`undefined` (`glob` is used)

##### verdict?

```ts
readonly verdict?: "json" | "exit-code";
```

How the verdict is read. `"json"` (the default) reads the JSON formatter's report file. `"exit-code"` reads the exit code and printed output, so no formatter is needed.

###### Default Value

`"json"`

***

### MutationOptions

Options accepted by [createMutationCheck](#createmutationcheck).

#### Properties

##### cache?

```ts
readonly cache?: "read-write" | "read-only" | "off";
```

Reuse a clean run while nothing it depends on has changed. Defaults to `"off"`; a CI run should keep it off.

###### Default Value

`"off"`

##### config?

```ts
readonly config?: string;
```

The Stryker config file. Defaults to the first `stryker.config.*` or `stryker.conf.*` found.

###### Default Value

the first `stryker.config.*` or `stryker.conf.*` found

##### confirmTimeouts?

```ts
readonly confirmTimeouts?: number;
```

Re-run at most this many timed-out mutants alone before a timeout counts. Defaults to `5`.

###### Default Value

`5`

##### minScore?

```ts
readonly minScore?: number;
```

The lowest mutation score that passes, in percent. `100` demands every mutant detected or recorded. Defaults to `80`.

###### Default Value

`80`

##### mutate?

```ts
readonly mutate?: readonly string[];
```

Mutate only these files. An empty list passes with nothing to mutate.
Defaults to the `mutate` list in the Stryker config.

###### Default Value

the `mutate` list in the Stryker config

##### patchVitestRunner?

```ts
readonly patchVitestRunner?: boolean;
```

Patch `@stryker-mutator/vitest-runner` when Vitest 5 needs it. Defaults to `true`. The patch
changes the runner's test-name separator to Vitest 5's (stryker-js#6210). Without it, every
mutant runs 0 tests. Only an install inside the project is patched. `false` passes
`--no-patch-vitest-runner`.

###### Default Value

`true`

##### registry?

```ts
readonly registry?: string | false;
```

The registry of hand-verified mutants. Defaults to `".repo-contract/exceptions/mutation.json"`; `false` reads none.

###### Default Value

`".repo-contract/exceptions/mutation.json"`

##### report?

```ts
readonly report?: string;
```

Judge this Stryker report and mutate nothing, such as the merged report of a sharded run.
Not set by default: Stryker runs and the preset judges the report it writes.

###### Default Value

`undefined` (Stryker runs)

##### shard?

```ts
readonly shard?: string;
```

Mutate one slice, written `<index>/<total>`. A sharded run cannot call a record stale.
Not set by default: the whole run happens in one job.

###### Default Value

`undefined` (one job)

##### shardTimings?

```ts
readonly shardTimings?: string;
```

With `shard`, cut the slices by the time each file's mutants took in this Stryker report, such
as the merged report of the last full run, instead of by file size. A file the report does not
hold weighs its size at the measured files' time per byte. Every shard must name the same
report. Not set by default: slices are cut by file size.

###### Default Value

`undefined` (cut by file size)

##### timeoutMs?

```ts
readonly timeoutMs?: number;
```

Time the whole run may take, in milliseconds.
No limit by default.

###### Default Value

`undefined` (no limit)

***

### NpmScriptOptions

Options accepted by [createNpmScriptCheck](#createnpmscriptcheck).

#### Properties

##### label?

```ts
readonly label?: string;
```

The name rationales use. Defaults to the script name.

###### Default Value

```ts
the script name
```

##### mustNotChange?

```ts
readonly mustNotChange?: readonly string[];
```

Paths the script must leave byte-identical. Set them for a script that regenerates committed files: a change means the committed copy is stale.
Defaults to `[]`: no path is compared.

###### Default Value

`[]`

##### script

```ts
readonly script: string;
```

The npm script to run.

##### timeoutMs?

```ts
readonly timeoutMs?: number;
```

Time the script may take, in milliseconds.
No limit by default.

###### Default Value

`undefined` (no limit)

##### whenMissing?

```ts
readonly whenMissing?: "fail" | "skip";
```

When package.json has no such script: `"skip"` (the default) passes as not applicable; `"fail"` fails.

###### Default Value

`"skip"`

***

### OpenssfScorecardOptions

Options accepted by [createOpenssfScorecardCheck](#createopenssfscorecardcheck).

#### Properties

##### checkMinimums?

```ts
readonly checkMinimums?: Readonly<Record<string, number>>;
```

The lowest score for named checks, such as `{ "Token-Permissions": 10 }`. Each value is from 0 to 10.

###### Default Value

`{}`

##### minScore?

```ts
readonly minScore?: number;
```

The lowest overall score, from 0 to 10.

###### Default Value

`7`

##### report?

```ts
readonly report?: string;
```

Where the Scorecard JSON result is, relative to the working directory. Write it with
`scorecard --format json --output <path>` before this check runs.

###### Default Value

`"reports/scorecard.json"`

***

### QuickStartOptions

Options accepted by [createQuickStartCheck](#createquickstartcheck).

#### Properties

##### readme?

```ts
readonly readme?: string;
```

The Markdown file that holds the marked quick start, relative to the working directory. Defaults to `"README.md"`.

###### Default Value

`"README.md"`

##### timeoutMs?

```ts
readonly timeoutMs?: number;
```

Time all of the quick start's commands together may take, in milliseconds. Defaults to `300000` (five minutes).

###### Default Value

`300000` (five minutes)

***

### SbomOptions

**`Beta`**

Options for [createSbomCheck](#createsbomcheck).

#### Properties

##### fix?

```ts
readonly fix?: string;
```

**`Beta`**

The command a failure message tells the reader to run to regenerate the documents, also given
as the result's `fix`. It must be one line.
Not set by default: the message says to run the preset with `write: true`.

###### Default Value

`undefined`

##### lockfile?

```ts
readonly lockfile?: string;
```

**`Beta`**

The npm lockfile the SBOM is built from. It must have a `packages` map (lockfileVersion 2 or 3). Defaults to `"package-lock.json"`.

###### Default Value

`"package-lock.json"`

##### output?

```ts
readonly output?: string;
```

**`Beta`**

The SBOM of every locked package, dev dependencies included (their `scope` is `"excluded"`). Defaults to `"docs/sbom.cdx.json"`.

###### Default Value

`"docs/sbom.cdx.json"`

##### productionOutput?

```ts
readonly productionOutput?: string | null;
```

**`Beta`**

The SBOM of what installing the package brings in: every locked package not marked `dev`. Defaults to `"docs/sbom.production.cdx.json"`; `null` skips it.

###### Default Value

`"docs/sbom.production.cdx.json"`

##### write?

```ts
readonly write?: boolean;
```

**`Beta`**

Write the documents instead of checking them. Defaults to `false`: the check fails when a committed document is missing or out of date. Write mode refuses a path that is a symbolic link, is not a regular file, or resolves outside the working directory. It also refuses the lockfile: its path, a hard link to it, or a case-variant name on a case-insensitive file system. A refusal writes nothing and exits 1.

###### Default Value

`false`

***

### SecurityDepsOptions

Options accepted by [createSecurityDepsCheck](#createsecuritydepscheck).

#### Properties

##### registry?

```ts
readonly registry?: string | false;
```

The exception registry, such as `".repo-contract/exceptions/security-deps.json"`. With one, a
`critical` advisory still fails, and a lower one passes only while a complete record accepts
it. The check writes a blank record for each new advisory and fails on a record whose advisory
is gone. An `info` finding warns and gets no record. A relative path is relative to the
check's `cwd`, where `npm audit` runs. Defaults to `false`: no registry, so any low,
moderate, high or critical advisory fails.

###### Default Value

`false`

##### remediationDays?

```ts
readonly remediationDays?: Readonly<Partial<Record<"unknown" | "low" | "moderate" | "high", number>>>;
```

Days after an advisory's publication that a record may accept it, by severity, in place of
the defaults: `high` 14, `moderate` 30, `low` 90, `unknown` 14. Whole numbers from 0 to 365.
Needs a `registry`: a record names its advisory's `published` day, and from the day after its
frame ends the check fails until the package is upgraded, replaced or removed.

###### Default Value

`REMEDIATION_DAYS`: `high` 14, `moderate` 30, `low` 90, `unknown` 14

***

### SecurityNetworkOptions

Options accepted by [createSecurityNetworkCheck](#createsecuritynetworkcheck).

#### Properties

##### registry?

```ts
readonly registry?: string;
```

The exception registry, relative to the working directory. The scan adds a blank record for
each new finding.

###### Default Value

`".repo-contract/exceptions/security-network.json"`

##### sources?

```ts
readonly sources?: readonly string[];
```

The folders to scan, relative to the working directory, each inside the repository. List the
folders that ship: code in the others may use the network without a record.

###### Default Value

`["src"]`

***

### SizeBudget

One gzip budget: a built file, the most it may weigh, and the name the report shows.

#### Properties

##### file

```ts
readonly file: string;
```

The file to measure, relative to the working directory, with `/` separators.

##### label?

```ts
readonly label?: string;
```

The name a report line shows. Defaults to `file`.

###### Default Value

the `file` value

##### maxGzipBytes

```ts
readonly maxGzipBytes: number;
```

The most gzipped bytes the file and every chunk it imports may weigh together.

***

### SizeOptions

Options accepted by [createSizeCheck](#createsizecheck).

#### Properties

##### budgets?

```ts
readonly budgets?: readonly SizeBudget[];
```

The files to budget. Each is measured with every chunk it imports, gzipped together, as an
app's bundler ships it. An empty list fails, since nothing would be checked.

###### Default Value

`[]`

##### buildCommand?

```ts
readonly buildCommand?: string;
```

The command shown as the next step when a file is missing or over budget. One line.

###### Default Value

`"npm run build"`

##### chunkPattern?

```ts
readonly chunkPattern?: string;
```

The source of a regular expression with one capture group that finds a chunk a file imports.
The group holds the relative specifier. The default matches the `chunk-*.js` and `chunk-*.cjs`
files tsup writes.

###### Default Value

`"(?:\\bfrom|\\bimport|\\brequire\\()\\s*[\"'](\\.{1,2}/chunk-[\\w-]+\\.c?js)[\"']"`

***

### SuppressionGovernanceOptions

Options accepted by [createSuppressionGovernanceCheck](#createsuppressiongovernancecheck).

#### Properties

##### policy?

```ts
readonly policy?: Readonly<Record<string, ExceptionCategoryGroup>>;
```

What each tool's suppressions need, by tool (`eslint`, `typescript`, `coverage`, `stryker`)
and then by rule. A rule is `forbidden`, `allowed`, or an `exception` that names the record
fields it requires. A rule it does not name takes the tool's `default`.

###### Default Value

forbids `@ts-ignore`, `@ts-nocheck`, `*-ignore-file`, Stryker `all` and
`security/*` ESLint rules, and asks every other suppression for a `justification`, a
`category` and a `verificationMethod`.

##### registry?

```ts
readonly registry?: string;
```

The exception registry, relative to the working directory. The scan adds a blank record for
each new suppression.

###### Default Value

`".repo-contract/exceptions/disable-comments.json"`

##### sources?

```ts
readonly sources?: readonly string[];
```

The folders to scan, relative to the working directory, each inside the repository. `"."` is
the whole project, without `node_modules`, `dist`, `coverage`, `reports`, `.git`,
`.stryker-tmp`, `.repo-contract`, `.changeset` and any folder named `fixtures`.

###### Default Value

`["."]`

***

### UnpinnedAllowEntry

A `uses` value allowed to stay unpinned, with the reason.

#### Properties

##### reason

```ts
readonly reason: string;
```

Why it may stay unpinned. Required and non-empty.

##### uses

```ts
readonly uses: string;
```

The `uses` value or a glob over it, such as `"./.github/actions/*"`.

## Type Aliases

### AttwResolutionKind

```ts
type AttwResolutionKind = "node10" | "node16-cjs" | "node16-esm" | "bundler";
```

A module resolution attw judges a package under.

***

### GitHubActionsToolMode

```ts
type GitHubActionsToolMode = "auto" | "require" | "off";
```

How a companion tool is used: `"auto"` runs it when installed, `"require"` fails when it is missing, `"off"` never runs it.

***

### SuppressionPolicy

```ts
type SuppressionPolicy = ExceptionPolicy;
```

`"forbidden"`: the suppression is never permitted, regardless of justification.
`"allowed"`: the suppression is permitted unconditionally; no justification required.
`"exception"`: the suppression is permitted only once every field named in `requirements` is a
non-empty string on the record.

Deliberately not a numeric "how many details are required" threshold.
Generic filler entries satisfy a plain count without doing the underlying work.
Naming which fields must be filled in makes each one reviewable against a specific question.

An alias of `repo-contract/helpers`'s `ExceptionPolicy`: see this file's module doc
comment above for why aliasing rather than redeclaring.

***

### SuppressionPolicyConfig

```ts
type SuppressionPolicyConfig = ExceptionPolicyConfig;
```

An alias of `repo-contract/helpers`'s `ExceptionPolicyConfig`.

***

### SuppressionRequirement

```ts
type SuppressionRequirement = "justification" | "category" | "verificationMethod" | "reason";
```

One of the fixed, named fields a `SuppressionPolicy`'s `"exception"` mode can require.
`"justification"` is free-prose and hand-authored. `"category"`/`"verificationMethod"` are
hand-authored the
same way but are closed enumerations rather than free prose. For them, "filled in" means "one
of a fixed, reviewable set of classifications", not "some prose exists". `"reason"` is
different in kind. A domain's recognizer (recognizers.ts) derives it mechanically from the
directive comment's text, and it lives on the *finding*, not the record. Requiring it
forces the author to write inline rationale at the suppression site. Any domain may require any
of these; today only `stryker` requires `"reason"`.

## Functions

### createAdrGovernanceCheck()

```ts
function createAdrGovernanceCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Architectural-change traceability. A branch that changes a governed path must touch the ADR
folder or cite an ADR that exists (`ADR 0007`) in one of its commit messages. A number that
names no file never satisfies the check. A file moved out of a governed path still counts as a
change to it. Passes when nothing governed changed. Needs `git` on the path and the base ref
fetched.
The scan runs as `repo-contract adr-governance`, the command this package installs.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`AdrGovernanceOptions`](#adrgovernanceoptions) | configuration for this check; see [AdrGovernanceOptions](#adrgovernanceoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when an option is malformed.

#### Example

```ts
import { createAdrGovernanceCheck } from "repo-contract/presets"

export const checks = {
  "adr-governance": createAdrGovernanceCheck({ governed: ["src/engine/"], adrDir: "specs/decisions" }),
}
```

***

### createAiReviewCheck()

```ts
function createAiReviewCheck(options): CheckDefinitionConfig;
```

**`Beta`**

An AI review as a check. It runs your agent with a prompt that asks for one fixed JSON shape,
[AiReviewReply](#aireviewreply). Every finding carries a confidence score, and the check gates on them. A
model can answer differently on every run, so the policy reads only that structured reply,
never prose.

The output is read in three steps. The whole output is parsed as JSON. If that fails, the text
from its first `{` to its last `}` is parsed. If that fails too, or the JSON is not the
requested shape, `fallback` is judged in its place and the reason lists the problems.

The verdict is `fail` when an `error` finding scores at or above `errorThreshold`. It is `warn`
for any other `warn` or `error` finding, including the default fallback. It is `pass` for `info`
findings only. Each reason lists every `warn` and `error` finding with its file, line, rule and
confidence.
A timeout, a missing agent or a process killed by a signal fails. A non-zero exit code alone
does not: a well-formed reply still counts, and an unreadable one names the code. The tests check
the parsing and the policy; they do not check a model's judgement.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`AiReviewOptions`](#aireviewoptions) | The agent to run and how to judge it; see [AiReviewOptions](#aireviewoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

The configured check.

#### Throws

When `options` is not an object.

#### Example

```ts
import { createAiReviewCheck } from "repo-contract/presets"

export const checks = {
  "ai-review": createAiReviewCheck({
    agent: ["claude", "-p", "{prompt}"],
    credentials: { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY },
    errorThreshold: 0.8,
  }),
}
```

***

### createArethetypeswrongCheck()

```ts
function createArethetypeswrongCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Published-package type-resolution correctness via `@arethetypeswrong/cli`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`ArethetypeswrongOptions`](#arethetypeswrongoptions) | configuration for this check; see [ArethetypeswrongOptions](#arethetypeswrongoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when `ignoreResolutions` names a resolution attw does not use.

#### Example

```ts
import { createArethetypeswrongCheck } from "repo-contract/presets"

export const checks = {
  "types-resolution": createArethetypeswrongCheck({ ignoreResolutions: ["node10"] }),
}
```

***

### createBrokenLinksCheck()

```ts
function createBrokenLinksCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Broken-link detection via linkinator, recursing through local files and following both local
and remote links. `--skip node_modules` avoids wasting the crawl on vendored files that were
never authored content. A link that answered HTTP 429 is never verified, since a rate limit
says nothing about whether the page exists: it warns, and fails once more links answered 429
than `maxRateLimited` allows. `counts` in the result holds `checked`, `verified`,
`rateLimited`, `broken`, `onDisk` and `skipped`. A local link linkinator could not serve passes when it exists
on disk, resolved from where linkinator ran: linkinator reports a bare directory link as
broken, though every git host renders it.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`BrokenLinksOptions`](#brokenlinksoptions) | configuration for this check; see [BrokenLinksOptions](#brokenlinksoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when `start` is an empty list, or `maxRateLimited` is not a whole number
from 0.

#### Example

```ts
import { createBrokenLinksCheck } from "repo-contract/presets"

export const checks = {
  "broken-links": createBrokenLinksCheck({ start: [{ path: "docs", mode: "markdown" }] }),
}
```

***

### createBundledDependenciesCheck()

```ts
function createBundledDependenciesCheck(): CheckDefinitionConfig;
```

**`Beta`**

Fails when package.json bundles a package (`bundleDependencies` or `bundledDependencies`) that
its `dependencies` do not declare. npm writes each such name into the published registry
manifest as `"*"`, and supply-chain scanners such as Socket report the mismatch as manifest
confusion. Passes a package that bundles nothing. Reads package.json in the working directory
with `node -e`; no external tool.

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

a new check definition on every call, so a config can spread it and override any field.

#### Example

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createBundledDependenciesCheck } from "repo-contract/presets"

export default defineRepoContract({ spawn, env: process.env, checks: { "bundled-dependencies": createBundledDependenciesCheck() } })
```

***

### createChangesetCheck()

```ts
function createChangesetCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Fails when files under `paths` changed against `base` and the change adds no `.changeset/*.md`.
It runs `repo-contract changeset`, which runs `git diff --name-only <base>...HEAD`. A repository can
skip the check, such as for a pull request labelled "no changeset", by mapping that label to an
environment variable in CI and naming it in `skipEnv`: the command reads it, the library never does.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`ChangesetOptions`](#changesetoptions) | configuration for this check; see [ChangesetOptions](#changesetoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when `paths`, `base` or `skipEnv` is malformed.

#### Example

```ts
import { createChangesetCheck } from "repo-contract/presets"

export const checks = {
  changeset: createChangesetCheck({ paths: ["src/"], skipEnv: "SKIP_CHANGESET" }),
}
```

***

### createCodeownersCheck()

```ts
function createCodeownersCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Checks the CODEOWNERS file against GitHub's documented syntax: it reads `.github/CODEOWNERS`,
then `CODEOWNERS`, then `docs/CODEOWNERS`, and fails on a pattern GitHub does not support (`!`
negation, `[ ]` ranges, `\#` escapes) and on an owner that is not `@user`, `@org/team` or an
email address. With `requireCoverage`, it also fails for every tracked file (`git ls-files`)
that no rule gives an owner; the last matching rule wins, as on GitHub. This cannot tell
whether an owner exists on GitHub or has write access.
The scan runs as `repo-contract codeowners`, the command this package installs.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`CodeownersOptions`](#codeownersoptions) | configuration for this check; see [CodeownersOptions](#codeownersoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when `requireCoverage` is not `true` or `false`.

#### Example

```ts
import { createCodeownersCheck } from "repo-contract/presets"

export const checks = {
  codeowners: createCodeownersCheck({ requireCoverage: true }),
}
```

***

### createCommandCheck()

```ts
function createCommandCheck(options): CheckDefinitionConfig;
```

**`Beta`**

Adopts any tool in one line. The check runs `run` and passes when the exit code is one of
`pass.exitCodes` (default `[0]`) and, when `pass.stdoutMatches` is set, standard output matches
it. A failure shows what the tool printed and re-running the command is the fix.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`CommandOptions`](#commandoptions) | configuration for this check; see [CommandOptions](#commandoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when `id`, `run` or `pass` is malformed, or `pass.stdoutMatches` is invalid or unsafe.

#### Throws

when a `run` string holds an unquoted shell operator, such as `|` or `;`.

#### Example

```ts
import { createCommandCheck } from "repo-contract/presets"

export const checks = {
  ruff: createCommandCheck({ id: "ruff", run: ["ruff", "check", "."] }),
  gitleaks: createCommandCheck({
    id: "gitleaks",
    run: "gitleaks detect",
    pass: { exitCodes: [0], stdoutMatches: /no leaks found/ },
  }),
}
```

***

### createCommitlintCheck()

```ts
function createCommitlintCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Commit-message governance via commitlint, using whatever commitlint
config the consumer's repository already has (commitlint ships no
rules of its own: e.g. `@commitlint/config-conventional`). It judges the
exit code, not `--format json`: createCommitlintCheck has no broadly-documented,
stable JSON CLI output. This preset reads its plain-text report as the
`createFormatCheck()`/`createTypecheckCheck()` presets do for their tools, instead of relying on an
unconfirmed flag.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`CommitlintOptions`](#) | configuration for this check; see [CommitlintOptions](#). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Example

```ts
import { createCommitlintCheck } from "repo-contract/presets"

export const checks = {
  commitlint: createCommitlintCheck(),
}
```

***

### createCoverageCheck()

```ts
function createCoverageCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Package-wide test coverage, read from the `json-summary` report a test run wrote. It runs no
tests: declare `dependsOn` on the check that does. Fails on any judged metric below its
threshold, and when the report is missing or unreadable. Warns, not evaluated, when a check it
depends on failed: that check is already red, and its coverage would describe a broken run.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`CoverageOptions`](#coverageoptions) | configuration for this check; see [CoverageOptions](#coverageoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when `thresholds` is not an object of metrics from 0 to 100.

#### Example

```ts
import { createCoverageCheck } from "repo-contract/presets"

export const checks = {
  coverage: createCoverageCheck({ thresholds: { lines: 90, branches: 85 } }),
}
```

***

### createCrapCheck()

```ts
function createCrapCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

No function both complex and poorly covered, via `@danibram/crap4ts`. Fails on a function above
the CRAP threshold or the complexity ceiling, and on an unreadable score. Reads the coverage a
test run wrote: declare `dependsOn` on that check. Warns, not evaluated, when a check it depends
on failed.

crap4ts writes its report to a file, not stdout: it exits before a large report drains through a
pipe, which cuts the JSON at 64 KiB.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`CrapOptions`](#crapoptions) | configuration for this check; see [CrapOptions](#crapoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when `threshold` or `maxComplexity` is not a finite number above 0.

#### Example

```ts
import { createCrapCheck } from "repo-contract/presets"

export const checks = {
  crap: createCrapCheck({ threshold: 30, ignore: ["src/generated/**"] }),
}
```

***

### createCspellCheck()

```ts
function createCspellCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Spell-checks files with cspell, opt-in. A misspelled word fails with its file, line and column; a glob that finds
no file, or a config cspell cannot read, fails with what cspell printed, so neither passes silently. Words the
project uses go in the consumer's own cspell config.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`CspellOptions`](#cspelloptions) | configuration for this check; see [CspellOptions](#cspelloptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when `globs` is an empty list.

#### Example

```ts
import { createCspellCheck } from "repo-contract/presets"

export const checks = {
  spelling: createCspellCheck({ globs: ["*.md", "docs/**/*.md"] }),
}
```

***

### createDeadCodeCheck()

```ts
function createDeadCodeCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Dead/unused-code detection via knip.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`DeadCodeOptions`](#) | configuration for this check; see [DeadCodeOptions](#). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Example

```ts
import { createDeadCodeCheck } from "repo-contract/presets"

export const checks = {
  "dead-code": createDeadCodeCheck(),
}
```

***

### createDistNoUrlsCheck()

```ts
function createDistNoUrlsCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Fails when any URL (any scheme followed by a colon and two slashes) appears in any file of the
build output directory. Supply-chain scanners that flag shipped URLs then have nothing to flag
(Socket.dev's "URL strings" alert, for one). Scans every file, sourcemaps and declaration files
included. Individual URLs can be allowed with a mandatory, reviewable `reason`; there is no
blanket opt-out.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`DistNoUrlsOptions`](#distnourlsoptions) | configuration for this check; see [DistNoUrlsOptions](#distnourlsoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Example

```ts
import { createDistNoUrlsCheck } from "repo-contract/presets"

export const checks = {
  "dist-no-urls": createDistNoUrlsCheck({ dir: "dist" }),
}
```

***

### createDuplicationCheck()

```ts
function createDuplicationCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Duplicated-code detection via jscpd.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`DuplicationOptions`](#duplicationoptions) | configuration for this check; see [DuplicationOptions](#duplicationoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when `maxPercentage` is not a number from 0 to 100.

#### Example

```ts
import { createDuplicationCheck } from "repo-contract/presets"

export const checks = {
  duplication: createDuplicationCheck({ path: "src", maxPercentage: 1 }),
}
```

***

### createE2eCheck()

```ts
function createE2eCheck(): CheckDefinitionConfig;
```

**`Beta`**

End-to-end test execution via Playwright, reading its JSON reporter output.

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

a new check definition on every call, so a config can spread it and override any field.

#### Example

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createE2eCheck } from "repo-contract/presets"

export default defineRepoContract({ spawn, env: process.env, checks: { e2e: createE2eCheck() } })
```

***

### createEditorconfigCheck()

```ts
function createEditorconfigCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Files follow `.editorconfig` (the EditorConfig specification). The check runs `repo-contract editorconfig`, which loads
your project's `editorconfig` package, the EditorConfig core library, to find each file's properties, and checks
every file git tracks or would track. Each finding names the file, the first line that breaks the property and how
many more do. A repository with no `.editorconfig` at its root fails, since no rule would apply.

It checks the properties editorconfig-checker checks, the way its v4.1.0 source does: `end_of_line` (`lf`, `crlf`,
`cr`), `insert_final_newline`, `trim_trailing_whitespace`, `indent_style` and `indent_size` (with its patterns: with
spaces, whole `indent_size` steps and no tab; with tabs, only a block comment's ` *` after them),
`max_line_length` (characters under a `utf-8` or `utf-8-bom` charset, otherwise UTF-8 bytes, as it counts) and
`charset`. A charset is judged from the bytes alone: a byte order mark, valid UTF-8 (ASCII counts as UTF-8 and as
`latin1`), or other 8-bit text (which counts as `latin1`). A UTF-16 file is decoded, by its byte order mark or by
the `utf-16be` or `utf-16le` charset it has, before its lines are checked; 8-bit text under a UTF-16 charset is not
judged, and a UTF-32 file is judged on its charset only. Like editorconfig-checker, it does not check `tab_width`,
`spelling_language`, or `indent_size` under `indent_style = tab`.

It skips what editorconfig-checker skips: its default excludes (unless `ignoreDefaults`), your
`exclude` patterns, links, binary files (a NUL byte in the first 8000 bytes), a file whose first line holds
`editorconfig-checker-disable-file`, and lines marked `editorconfig-checker-disable-line`, the line after
`editorconfig-checker-disable-next-line`, and lines from `editorconfig-checker-disable` to
`editorconfig-checker-enable`. A block comment's ` *` line is not counted as wrong indentation.

Without the `editorconfig` package installed the check fails with one finding: "The editorconfig package is not
installed. Run: npm install --save-dev editorconfig".

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`EditorconfigOptions`](#editorconfigoptions) | configuration for this check; see [EditorconfigOptions](#editorconfigoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Remarks

Nothing is downloaded at check time. The `editorconfig-checker` npm package is a launcher that fetches its binary
from GitHub on first run without checking a hash, so this preset does not use it.

#### Throws

when `options` is not an object.

#### Throws

when `paths` is not a list of non-empty strings that do not start with `-`, an `exclude`
entry is not a safe regular expression, or `ignoreDefaults` is not a boolean.

#### Example

```ts
import { createEditorconfigCheck } from "repo-contract/presets"

export const checks = {
  editorconfig: createEditorconfigCheck({ paths: ["src", "docs"] }),
}
```

***

### createEnginesCheck()

```ts
function createEnginesCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Compares `engines.node` in `package.json` with `.nvmrc` (or `.node-version` when there is no
`.nvmrc`) and with an optional matrix of Node majors, and fails when one is outside the range.
Every finding names both values. Reads the common semver range forms (`>=`, `^`, `~`, `x`
ranges, hyphen ranges, `||`) without a dependency.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`EnginesOptions`](#enginesoptions) | configuration for this check; see [EnginesOptions](#enginesoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when `matrix` is not a list of positive integers.

#### Example

```ts
import { createEnginesCheck } from "repo-contract/presets"

export const checks = {
  engines: createEnginesCheck({ matrix: [20, 22] }),
}
```

***

### createFormatCheck()

```ts
function createFormatCheck(): CheckDefinitionConfig;
```

**`Beta`**

Code formatting via Prettier, applied in place.

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

a new check definition on every call, so a config can spread it and override any field.

#### Example

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createFormatCheck } from "repo-contract/presets"

export default defineRepoContract({ spawn, env: process.env, checks: { format: createFormatCheck() } })
```

***

### createGithubActionsCheck()

```ts
function createGithubActionsCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Checks GitHub Actions workflows for the mistakes that cost a repository its token. Every action
must be pinned to a commit SHA, every job must have a least-privilege `permissions`, and a
`pull_request_target` workflow must not check out the pull request head. It then runs actionlint
and zizmor when they are installed, and reports each as skipped when they are not. The
line-based rules need no YAML parser and no network.
The scan runs as `repo-contract github-actions`, the command this package installs.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`GitHubActionsOptions`](#githubactionsoptions) | configuration for this check; see [GitHubActionsOptions](#githubactionsoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when an option is malformed.

#### Example

```ts
import { createGithubActionsCheck } from "repo-contract/presets"

export const checks = {
  "github-actions": createGithubActionsCheck(),
}
```

***

### createLicenseCheck()

```ts
function createLicenseCheck(): CheckDefinitionConfig;
```

**`Beta`**

Dependency license compliance via licensee. The repository's `.licensee.json` is the policy
when it exists; otherwise a dependency's license must be OSI-approved (`--osi`).

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

a new check definition on every call, so a config can spread it and override any field.

#### Example

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createLicenseCheck } from "repo-contract/presets"

export default defineRepoContract({ spawn, env: process.env, checks: { license: createLicenseCheck() } })
```

***

### createLintCheck()

```ts
function createLintCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Static analysis via ESLint, using whatever `eslint.config.js` the
consumer's repository already has. This preset assumes nothing about
rule configuration, only how to run the tool and read its JSON output.
Severity `2` (error) blocks. Severity `1` (warning) is reported but
never blocks. ESLint's severities already encode that distinction, and
this preset keeps it instead of treating every finding as blocking.
When ESLint reports a problem `--fix` can fix, the result's `fix` is
`npx eslint <path> --fix`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`LintOptions`](#) | configuration for this check; see [LintOptions](#). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Example

```ts
import { createLintCheck } from "repo-contract/presets"

export const checks = {
  lint: createLintCheck(),
}
```

***

### createLockfileCheck()

```ts
function createLockfileCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Checks `package-lock.json` without the lockfile-lint dependency: every `resolved` URL is https
and on an allowed host (so no `git+ssh`, plain `http`, `file:` or foreign tarball), and every
dependency in `package.json` appears in the lockfile's root entry. An installed package with no `resolved` URL fails
too, unless `allowUnresolved` is set: npm would fetch it from whatever registry its config names. Reads npm 7+ lockfiles
(version 2 and 3). Lists up to 20 findings, then a count.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`LockfileOptions`](#lockfileoptions) | configuration for this check; see [LockfileOptions](#lockfileoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when `allowedHosts` is not a non-empty list of non-empty strings, or `allowUnresolved` is
not a boolean.

#### Example

```ts
import { createLockfileCheck } from "repo-contract/presets"

export const checks = {
  lockfile: createLockfileCheck({ allowedHosts: ["registry.npmjs.org", "github.com"] }),
}
```

***

### createMarkdownlintCheck()

```ts
function createMarkdownlintCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Markdown structure/style lint via markdownlint-cli2. The default `"json"` verdict reads a
report file whose path comes from config, not a CLI flag. markdownlint-cli2 writes JSON only
when its config asks for it, so this verdict assumes the consumer's `.markdownlint-cli2.jsonc`
includes:
```jsonc
"outputFormatters": [["markdownlint-cli2-formatter-json", { "name": "reports/markdownlint.json" }]]
```
which also requires the `markdownlint-cli2-formatter-json` package alongside
`markdownlint-cli2` itself. The `"exit-code"` verdict needs neither: it reads the exit code and
the printed findings.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`MarkdownlintOptions`](#markdownlintoptions) | configuration for this check; see [MarkdownlintOptions](#markdownlintoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when `globs` is an empty list.

#### Example

```ts
import { createMarkdownlintCheck } from "repo-contract/presets"

export const checks = {
  markdownlint: createMarkdownlintCheck({ globs: ["*.md", "docs/*.md"] }),
}
```

***

### createMutationCheck()

```ts
function createMutationCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Mutation testing via Stryker, run through `repo-contract mutation run --json`. Fails below
`minScore`, on any Timeout still standing after it is re-run alone, and on an incomplete or
stale registry record. Killed, RuntimeError and CompileError count as detected; Ignored mutants
are left out of the score. A run in which a Survived mutant ran 0 tests fails: it proves nothing.

The command always runs Stryker cold: it deletes the incremental file and passes `--force`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`MutationOptions`](#mutationoptions) | configuration for this check; see [MutationOptions](#mutationoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Example

```ts
import { createMutationCheck } from "repo-contract/presets"

export const checks = {
  mutation: createMutationCheck({ minScore: 100, confirmTimeouts: 5 }),
}
```

***

### createNpmScriptCheck()

```ts
function createNpmScriptCheck(options): CheckDefinitionConfig;
```

**`Beta`**

Runs one of the package's own npm scripts as a check, through `repo-contract npm-script --json`.
Fails when the script exits non-zero, runs out of time, or changes a `mustNotChange` path. The
paths are hashed before and after, so the verdict does not depend on git state.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options` | [`NpmScriptOptions`](#npmscriptoptions) | configuration for this check; see [NpmScriptOptions](#npmscriptoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when `script` is blank or starts with `-`, a `mustNotChange` entry is not a
non-empty path that does not start with `-`, or `timeoutMs` is not a whole number above 0.

#### Example

```ts
import { createNpmScriptCheck } from "repo-contract/presets"

export const checks = {
  "docs-current": createNpmScriptCheck({ script: "docs", mustNotChange: ["docs/api.md"] }),
}
```

***

### createOpenssfScorecardCheck()

```ts
function createOpenssfScorecardCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Reads an OpenSSF Scorecard JSON result and fails when the overall score, or a named check, is
under its floor. The check never calls the network: it reads a file that `scorecard --format
json` wrote. A check Scorecard could not decide (score -1) does not meet a floor named for it.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`OpenssfScorecardOptions`](#openssfscorecardoptions) | configuration for this check; see [OpenssfScorecardOptions](#openssfscorecardoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when an option is malformed.

#### Example

```ts
import { createOpenssfScorecardCheck } from "repo-contract/presets"

export const checks = {
  scorecard: createOpenssfScorecardCheck({ minScore: 7, checkMinimums: { "Token-Permissions": 10 } }),
}
```

***

### createPublintCheck()

```ts
function createPublintCheck(): CheckDefinitionConfig;
```

**`Beta`**

publint has no machine-readable output mode: only a plain-text CLI
reporter (see its `src/cli.js` `formatMessages`). Its process exit
code reflects only 'error'-level findings; 'warning'/'suggestion'-level
findings never affect it. This preset reads the three section headers
publint's CLI writes ("Errors:", "Warnings:", "Suggestions:") to tell
blocking findings from non-blocking ones. It depends on no per-message
structure, which publint doesn't expose. Relevant only to repositories
that publish an npm package.

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

a new check definition on every call, so a config can spread it and override any field.

#### Example

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createPublintCheck } from "repo-contract/presets"

export default defineRepoContract({ spawn, env: process.env, checks: { publint: createPublintCheck() } })
```

***

### createQuickStartCheck()

```ts
function createQuickStartCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Runs the README's marked quick start, one line at a time, against the tarball npm would publish.
The commands run in an empty project: a directory holding only a package.json. The command that
installs this package installs the packed tarball instead. Fails when any command exits non-zero or the time
budget runs out, and when the README has no marked block. Mark the block by putting
`<!-- quick-start:begin -->` on the line before its fenced `sh` block and
`<!-- quick-start:end -->` on the line after it.

Runs `repo-contract quick-start`, so the package must be built first, and the commands reach
whatever network they reach (an install usually reaches the registry).

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`QuickStartOptions`](#quickstartoptions) | configuration for this check; see [QuickStartOptions](#quickstartoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Example

```ts
import { createQuickStartCheck } from "repo-contract/presets"

export const checks = {
  "quick-start": createQuickStartCheck({ readme: "README.md" }),
}
```

***

### createSbomCheck()

```ts
function createSbomCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Keeps a CycloneDX 1.6 SBOM of the package's locked dependencies current. It builds the document
from the npm lockfile with no external tool, deterministically: the same lockfile always gives
the same document. By default it writes nothing. It fails when a committed document is missing
or differs from what the lockfile gives. The comparison ignores only `serialNumber` and
`metadata.timestamp`. So a document another tool regenerated, or a reformatted one, still counts
as current when its content matches. With `write: true` it writes the documents instead, for a
regenerate command.

The documents list every package in the lockfile's `packages` map. Each carries its purl, the
hashes from `integrity`, the declared license and the resolved URL. The full dependency graph
follows. The production document leaves out packages marked `dev`. It describes what the
lockfile pins, not what is installed in `node_modules`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`SbomOptions`](#sbomoptions) | configuration for this check; see [SbomOptions](#sbomoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object, or `fix` is blank or longer than one line.

#### Throws

when `lockfile`, `output` or `productionOutput` is not a non-empty path,
when `output` or `productionOutput` is spelled as the lockfile's path, or when `write` is not a
boolean.

#### Example

```ts
import { createSbomCheck } from "repo-contract/presets"

export const checks = {
  sbom: createSbomCheck({ fix: "npm run sbom" }),
}
```

***

### createSecurityDepsCheck()

```ts
function createSecurityDepsCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Dependency vulnerability scanning via `npm audit`.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`SecurityDepsOptions`](#securitydepsoptions) | configuration for this check; see [SecurityDepsOptions](#securitydepsoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Example

```ts
import { createSecurityDepsCheck } from "repo-contract/presets"

export const checks = {
  "security-deps": createSecurityDepsCheck({
    registry: ".repo-contract/exceptions/security-deps.json",
    remediationDays: { high: 7 },
  }),
}
```

***

### createSecurityNetworkCheck()

```ts
function createSecurityNetworkCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Reports network capability in shipped source. It reads each source file with the TypeScript
compiler of your project and flags imports of Node network modules and of well-known HTTP
client packages, calls to `fetch`, `WebSocket` and `EventSource`, `createRequire`, and module
specifiers it cannot read. A finding passes only when the exception registry holds a complete
record for it. A record whose finding is gone fails as stale, and a scan that reads no file
fails. The preset runs `repo-contract security-network`, so the project needs `typescript` 6 or
earlier installed. The scan runs no code and uses no network.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`SecurityNetworkOptions`](#securitynetworkoptions) | configuration for this check; see [SecurityNetworkOptions](#securitynetworkoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when `sources` is empty or an option is not a path inside the repository.

#### Example

```ts
import { createSecurityNetworkCheck } from "repo-contract/presets"

export const checks = {
  "security-network": createSecurityNetworkCheck({ sources: ["src", "bin"] }),
}
```

***

### createSecuritySecretsCheck()

```ts
function createSecuritySecretsCheck(): CheckDefinitionConfig;
```

**`Beta`**

Secret-leak scanning via secretlint.

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

a new check definition on every call, so a config can spread it and override any field.

#### Example

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createSecuritySecretsCheck } from "repo-contract/presets"

export default defineRepoContract({ spawn, env: process.env, checks: { "security-secrets": createSecuritySecretsCheck() } })
```

***

### createSizeCheck()

```ts
function createSizeCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Gzip size budgets for built files. Each file is measured together with every chunk it imports,
so a split bundle is not undercounted, and the verdict compares that figure with the budget set
here. Nothing the measuring step echoes back is trusted. Budgets are regression tripwires: set
each from the figure a pass prints, a little above it.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`SizeOptions`](#sizeoptions) | configuration for this check; see [SizeOptions](#sizeoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when a budget, `buildCommand` or `chunkPattern` is malformed.

#### Example

```ts
import { createSizeCheck } from "repo-contract/presets"

export const checks = {
  size: createSizeCheck({ budgets: [{ file: "dist/index.js", maxGzipBytes: 20 * 1024 }] }),
}
```

***

### createSocketCheck()

```ts
function createSocketCheck(): CheckDefinitionConfig;
```

**`Beta`**

Runs `socket ci --json`, Socket's scan of the dependency manifests, and fails when Socket reports
the scan unhealthy: an alert your organization's Socket policy sets to `error`. Socket's policy
decides which alerts block, and Socket's own ignore commands waive one; this preset keeps no
second list. Without an API token, or with the Socket API unreachable, the check warns, since
nothing was scanned. The scan uploads the manifests to Socket and waits for the result, so it
needs network access, the `@socketsecurity/cli` package and a token in `SOCKET_CLI_API_TOKEN`.
It is opt-in: `init` never adds it.

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

a new check definition on every call, so a config can spread it and override any field.

#### Example

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createSocketCheck } from "repo-contract/presets"

export default defineRepoContract({ spawn, env: process.env, checks: { socket: createSocketCheck() } })
```

***

### createStylelintCheck()

```ts
function createStylelintCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

CSS/SCSS lint via stylelint, using whatever stylelint config the
consumer's repository already has. `severity: "error"` blocks;
`severity: "warning"` is reported but never blocks, matching how the
`createLintCheck()` preset treats ESLint's severities.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`StylelintOptions`](#) | configuration for this check; see [StylelintOptions](#). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Example

```ts
import { createStylelintCheck } from "repo-contract/presets"

export const checks = {
  stylelint: createStylelintCheck(),
}
```

***

### createSuppressionGovernanceCheck()

```ts
function createSuppressionGovernanceCheck(options?): CheckDefinitionConfig;
```

**`Beta`**

Governs suppression comments. It finds every `eslint-disable`, `@ts-ignore`,
`@ts-expect-error`, `@ts-nocheck`, `prettier-ignore`, `v8`, `c8` and `istanbul ignore`, and
Stryker `disable` comment with the TypeScript scanner of your project, never with ESLint. Each
needs a record in the exception registry that meets the policy. A forbidden suppression fails
whatever its record says. A record whose comment is gone fails as stale, and a comment that
moved to another line needs its record carried over. The preset runs
`repo-contract suppression-governance`, so the project needs `typescript` 6 or earlier installed.

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `options?` | [`SuppressionGovernanceOptions`](#suppressiongovernanceoptions) | configuration for this check; see [SuppressionGovernanceOptions](#suppressiongovernanceoptions). |

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

the configured check.

#### Throws

when `options` is not an object.

#### Throws

when `sources` is empty, a path is not inside the repository, or `policy` is not an object.

#### Example

```ts
import { createSuppressionGovernanceCheck } from "repo-contract/presets"

export const checks = {
  "suppression-governance": createSuppressionGovernanceCheck({ sources: ["src", "test"] }),
}
```

***

### createTestCheck()

```ts
function createTestCheck(): CheckDefinitionConfig;
```

**`Beta`**

Unit/integration test execution via Vitest, reading its JSON reporter output.

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

a new check definition on every call, so a config can spread it and override any field.

#### Example

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createTestCheck } from "repo-contract/presets"

export default defineRepoContract({ spawn, env: process.env, checks: { test: createTestCheck() } })
```

***

### createTypecheckCheck()

```ts
function createTypecheckCheck(): CheckDefinitionConfig;
```

**`Beta`**

Type checking via `tsc --noEmit`.

#### Returns

[`CheckDefinitionConfig`](index/README.md#checkdefinitionconfig)

a new check definition on every call, so a config can spread it and override any field.

#### Example

```ts
import { spawn } from "node:child_process"
import { defineRepoContract } from "repo-contract"
import { createTypecheckCheck } from "repo-contract/presets"

export default defineRepoContract({ spawn, env: process.env, checks: { typecheck: createTypecheckCheck() } })
```
