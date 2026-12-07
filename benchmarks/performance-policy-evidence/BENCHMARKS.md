# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **369 µs** per operation compared with a bare-minimum baseline (**126% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 0.84). At list prices that is on the order of **~$0.001 – $0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (10240 checks) |
| --- | --- | --- |
| Added latency per operation | 369 µs | 45.1 ms |
| Added latency, relative to baseline | 126% | 202% |
| Added CPU time per operation | 1.87 ms | 49.5 ms |
| Added memory per operation (heap delta) | 354.1 KiB | 44.8 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 2,710 ops/s | 22 ops/s |

## 1. End-to-end: the package's total impact

Shows what a contract run pays, after the checks have finished, for turning their raw results into structured evidence and a verdict, compared with the bare minimum of parsing each check's output and counting its findings. Neither side runs a process; this is pure CPU on data already in memory, paid once per contract run.

- **Baseline (no package):** Parse each check's JSON output and count its findings by hand -- the least anyone would do to know what the checks said.
- **With the package:** `buildEvidence` assembles the run's evidence record and `runPolicies` evaluates every check's policy against it, with dependency lookups.

Both sides use empty or minimal functions on purpose. The difference is then the package's own cost, not the cost of the work an application would plug into it. Real applications add their own work on top; this is the floor the package imposes.

**Variables that could change this result**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| output per check | fixed at "about 500 bytes" | Output volume is measured as a variant in each function below. |
| policy work | fixed at "reads its own parsed output and its dependencies' evidence" | A real, non-trivial policy; an application's own policy logic adds its own cost on top. |
| dependency lookups | fixed at "about 15% of checks depend on an earlier check" | Exercises the per-check dependency-evidence gathering loop. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

The baseline is an empty or minimal function, so it costs almost nothing. The _relative_ overhead can then look enormous (shown as a multiple of the baseline). Read the absolute columns (time, CPU and dollars added): they are what a bill and a latency budget are made of.

| checks | Baseline | With package | Added | Added vs baseline | Added CPU | Est. $ / 1M ops |
| --- | --- | --- | --- | --- | --- | --- |
| 20 | 89.7 µs | 256 µs | 166 µs | 185% | 187 µs | $0.00035 – $0.0021 |
| 40 | 154 µs | 429 µs | 275 µs | 179% | 1.60 ms | $0.00057 – $0.018 |
| 80 | 294 µs | 667 µs | 369 µs | 126% | 1.87 ms | $0.00077 – $0.021 |
| 160 | 551 µs | 1.21 ms | 653 µs | 119% | 699 µs | $0.0014 – $0.0079 |
| 320 | 888 µs | 2.42 ms | 1.53 ms | 173% | 1.55 ms | $0.0032 – $0.017 |
| 640 | 1.57 ms | 5.90 ms | 4.23 ms | 270% | 4.74 ms | $0.0088 – $0.053 |
| 1280 | 2.95 ms | 12.9 ms | 10.0 ms | 339% | 10.6 ms | $0.021 – $0.119 |
| 2560 | 5.71 ms | 19.5 ms | 13.6 ms | 239% | 14.3 ms | $0.028 – $0.161 |
| 5120 | 11.2 ms | 33.8 ms | 22.5 ms | 201% | 24.4 ms | $0.047 – $0.274 |
| 10240 | 22.3 ms | 67.1 ms | 45.1 ms | 202% | 49.5 ms | $0.094 – $0.557 |

**How the total grows:** O(n) (linear), exponent 0.84 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `buildEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 316 µs | 37.8 ms |
| `buildEvidence` (chatty-output) | check | O(n) | O(n) | ✅ matches | 3.10 ms | 406 ms |
| `runPolicies` (quiet-output) | check | O(n) | O(n) | ✅ matches | 147 µs | 25.2 ms |
| `runPolicies` (chatty-output) | check | O(n) | O(n) | ✅ matches | 200 µs | 34.5 ms |
| `runPolicies with an onVerdict hook` (quiet-output) | check | O(n) | O(n) | ✅ matches | 150 µs | 25.8 ms |
| `runPolicies with an onVerdict hook` (chatty-output) | check | O(n) | O(n) | ✅ matches | 191 µs | 35.3 ms |
| `renderMarkdownSummary` | check | O(n log n) | O(n log n) | ✅ matches | 76.6 µs | 9.28 ms |
| `renderMarkdownSummary` | slowest | O(1) | O(1) | ✅ matches | 286 µs | 420 µs |
| `serializeRun` (quiet-output) | check | O(n) | O(n) | ✅ matches | 749 µs | 97.4 ms |
| `serializeRun` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 7.53 ms | 1.50 s |
| `repoContractLogs saveEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 273 µs | 28.0 ms |
| `repoContractLogs saveEvidence` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 314 µs | 62.4 ms |
| `repoContractLogs prependVerdict` (quiet-output) | check | O(n) | O(n) | ✅ matches | 349 µs | 27.4 ms |
| `repoContractLogs prependVerdict` (chatty-output) | check | O(n) | O(n) | ✅ matches | 338 µs | 26.5 ms |

### `buildEvidence`

**Why we benchmark it.** Every contract run assembles one evidence record from all its checks' results; it is the structured, shareable artifact the run produces.

**What poor performance would mean.** Slower contract runs after the tools have already finished, growing with the number of checks and with how much each prints; a super-linear regression would show first in repositories with chatty linters.

**Expected growth: O(n).** It processes each check's result once -- parsing its configured output format and recording one evidence entry -- so cost is proportional to the number of checks and the bytes of output they carry.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| output per check | variant | How many bytes of parsed JSON output each check produced: a quiet tool (500 B) versus a chatty linter (10 KB). |
| output format | fixed at "json" | Text and YAML outputs take other parsers and are not covered. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Once per contract run, before policies are evaluated.

#### Variant `quiet-output`

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 0.97, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 97.4 µs | 103 µs | 343 µs | 53.0 KiB | 10,272 |
| 40 | 176 µs | 184 µs | 544 µs | 104.6 KiB | 5,668 |
| 80 | 316 µs | 332 µs | 817 µs | 211.4 KiB | 3,160 |
| 160 | 597 µs | 687 µs | 1.36 ms | 436.3 KiB | 1,676 |
| 320 | 1.19 ms | 1.24 ms | 2.73 ms | 938.9 KiB | 842 |
| 640 | 2.17 ms | 2.43 ms | 3.67 ms | 2.1 MiB | 461 |
| 1280 | 7.20 ms | 7.55 ms | 8.86 ms | 4.7 MiB | 139 |
| 2560 | 11.2 ms | 11.4 ms | 12.9 ms | 8.0 MiB | 89 |
| 5120 | 20.2 ms | 20.4 ms | 23.3 ms | 14.5 MiB | 50 |
| 10240 | 37.8 ms | 38.2 ms | 41.8 ms | 27.6 MiB | 26 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.06, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 795 µs | 850 µs | 1.57 ms | 294.9 KiB | 1,257 |
| 40 | 1.74 ms | 2.29 ms | 3.34 ms | 587.1 KiB | 574 |
| 80 | 3.10 ms | 5.14 ms | 4.82 ms | 1.1 MiB | 322 |
| 160 | 5.80 ms | 8.73 ms | 7.79 ms | 2.3 MiB | 172 |
| 320 | 11.1 ms | 12.0 ms | 13.5 ms | 4.7 MiB | 90 |
| 640 | 21.8 ms | 22.1 ms | 25.2 ms | 9.8 MiB | 46 |
| 1280 | 46.6 ms | 46.7 ms | 52.1 ms | 20.1 MiB | 21 |
| 2560 | 90.6 ms | 97.5 ms | 100 ms | 38.7 MiB | 11 |
| 5120 | 206 ms | 207 ms | 305 ms | 73.4 MiB | 5 |
| 10240 | 406 ms | 414 ms | 614 ms | 145.2 MiB | 2 |

### `runPolicies`

**Why we benchmark it.** It turns evidence into the verdict a contract run reports and exits with; it evaluates every check's policy, which is where a repository's own rules run.

**What poor performance would mean.** Slower verdicts in proportion to the number of checks, and a super-linear dependency lookup would make the largest contracts the slowest to judge.

**Expected growth: O(n).** Each check's policy runs once with a context built from its own result and its dependencies' evidence (looked up in a map), so cost is proportional to the number of checks.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| output per check | variant | How many bytes of parsed JSON output each check produced: a quiet tool (500 B) versus a chatty linter (10 KB). |
| policy work | fixed at "reads its own parsed output and its dependencies' evidence" | A real, non-trivial policy; an application's own policy logic adds its own cost on top. |
| dependency lookups | fixed at "about 15% of checks depend on an earlier check" | Exercises the per-check dependency-evidence gathering loop. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Once per contract run, after evidence is built.

#### Variant `quiet-output`

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 56.9 µs | 70.9 µs | 58.2 µs | 48.3 KiB | 17,564 |
| 40 | 79.5 µs | 110 µs | 269 µs | 92.6 KiB | 12,575 |
| 80 | 147 µs | 198 µs | 451 µs | 188.5 KiB | 6,793 |
| 160 | 286 µs | 318 µs | 874 µs | 393.8 KiB | 3,496 |
| 320 | 552 µs | 739 µs | 1.40 ms | 855.2 KiB | 1,812 |
| 640 | 1.17 ms | 1.58 ms | 2.96 ms | 1.9 MiB | 855 |
| 1280 | 5.05 ms | 5.46 ms | 7.68 ms | 4.4 MiB | 198 |
| 2560 | 7.12 ms | 7.57 ms | 10.2 ms | 7.3 MiB | 140 |
| 5120 | 12.2 ms | 13.9 ms | 16.3 ms | 13.2 MiB | 82 |
| 10240 | 25.2 ms | 26.6 ms | 33.1 ms | 24.7 MiB | 40 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.02, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 53.3 µs | 63.7 µs | 203 µs | 54.1 KiB | 18,746 |
| 40 | 97.8 µs | 117 µs | 311 µs | 107.0 KiB | 10,227 |
| 80 | 200 µs | 236 µs | 595 µs | 217.3 KiB | 4,995 |
| 160 | 346 µs | 476 µs | 1.07 ms | 451.7 KiB | 2,893 |
| 320 | 703 µs | 905 µs | 2.05 ms | 970.6 KiB | 1,422 |
| 640 | 1.63 ms | 1.97 ms | 5.14 ms | 2.2 MiB | 613 |
| 1280 | 6.81 ms | 7.32 ms | 12.9 ms | 4.9 MiB | 147 |
| 2560 | 9.76 ms | 10.5 ms | 19.9 ms | 8.3 MiB | 102 |
| 5120 | 18.1 ms | 18.5 ms | 36.1 ms | 15.1 MiB | 55 |
| 10240 | 34.5 ms | 35.9 ms | 69.8 ms | 28.2 MiB | 29 |

### `runPolicies with an onVerdict hook`

**Why we benchmark it.** Every contract run that reports verdicts as they arrive (the CLI and any editor integration) passes this hook; its cost must stay negligible next to the policies themselves.

**What poor performance would mean.** Progress reporting would slow the verdict it reports on, and a hook that costs more than the policy would make reporting something people switch off.

**Expected growth: O(n).** The hook is called once per check with its own result, so it adds a constant per check to the linear policy pass.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| output per check | variant | How many bytes of parsed JSON output each check produced: a quiet tool (500 B) versus a chatty linter (10 KB). |
| policy work | fixed at "reads its own parsed output and its dependencies' evidence" | A real, non-trivial policy; an application's own policy logic adds its own cost on top. |
| dependency lookups | fixed at "about 15% of checks depend on an earlier check" | Exercises the per-check dependency-evidence gathering loop. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which passes no hook; measured to show what the hook adds.

#### Variant `quiet-output`

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 46.3 µs | 52.9 µs | 176 µs | 46.9 KiB | 21,598 |
| 40 | 77.2 µs | 101 µs | 250 µs | 92.6 KiB | 12,945 |
| 80 | 150 µs | 213 µs | 464 µs | 188.5 KiB | 6,675 |
| 160 | 291 µs | 400 µs | 904 µs | 393.9 KiB | 3,441 |
| 320 | 551 µs | 603 µs | 1.47 ms | 855.9 KiB | 1,814 |
| 640 | 1.22 ms | 1.56 ms | 3.03 ms | 1.9 MiB | 819 |
| 1280 | 5.18 ms | 5.47 ms | 7.58 ms | 4.4 MiB | 193 |
| 2560 | 7.31 ms | 7.83 ms | 10.6 ms | 7.3 MiB | 137 |
| 5120 | 12.4 ms | 13.4 ms | 17.1 ms | 13.2 MiB | 81 |
| 10240 | 25.8 ms | 26.6 ms | 33.6 ms | 24.6 MiB | 39 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.02, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 55.0 µs | 61.3 µs | 206 µs | 54.2 KiB | 18,177 |
| 40 | 93.1 µs | 107 µs | 302 µs | 107.0 KiB | 10,747 |
| 80 | 191 µs | 227 µs | 628 µs | 217.5 KiB | 5,225 |
| 160 | 382 µs | 467 µs | 1.12 ms | 451.7 KiB | 2,617 |
| 320 | 701 µs | 912 µs | 1.97 ms | 970.6 KiB | 1,427 |
| 640 | 1.68 ms | 2.01 ms | 5.22 ms | 2.2 MiB | 594 |
| 1280 | 6.74 ms | 7.41 ms | 12.8 ms | 4.9 MiB | 148 |
| 2560 | 9.84 ms | 10.1 ms | 19.6 ms | 8.3 MiB | 102 |
| 5120 | 17.7 ms | 19.2 ms | 36.0 ms | 15.0 MiB | 57 |
| 10240 | 35.3 ms | 36.3 ms | 70.7 ms | 28.2 MiB | 28 |

### `renderMarkdownSummary`

**Why we benchmark it.** Every contract run that reports to a pull request or a job summary renders its verdict as Markdown once, from all of its checks.

**What poor performance would mean.** A slower report at the end of every run, growing with the number of checks and with the length of each failure's rationale.

**Expected growth: O(n log n).** Each check is counted and listed once, and the checks are sorted by duration to find the slowest, so cost grows a little faster than the number of checks.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| slowest | swept | How many of the slowest checks the summary lists. |
| outcomes | fixed at "every tenth check fails and every fifth warns" | Failures print their whole rationale in a fenced block, so more of them cost more. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which ends at the verdict.

**Measured: O(n log n)** (exponent 1.18, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 32.9 µs | 46.7 µs | 35.6 µs | 30.4 KiB | 30,375 |
| 40 | 42.0 µs | 48.2 µs | 135 µs | 55.2 KiB | 23,802 |
| 80 | 76.6 µs | 98.1 µs | 232 µs | 104.5 KiB | 13,048 |
| 160 | 144 µs | 210 µs | 414 µs | 204.7 KiB | 6,956 |
| 320 | 287 µs | 351 µs | 834 µs | 401.8 KiB | 3,488 |
| 640 | 311 µs | 566 µs | 1.19 ms | 599.5 KiB | 3,219 |
| 1280 | 1.16 ms | 1.27 ms | 3.13 ms | 1.3 MiB | 863 |
| 2560 | 2.18 ms | 2.29 ms | 4.73 ms | 2.7 MiB | 459 |
| 5120 | 4.49 ms | 4.61 ms | 8.37 ms | 5.5 MiB | 223 |
| 10240 | 9.28 ms | 9.50 ms | 15.9 ms | 10.8 MiB | 108 |

##### Varying `slowest`

How many of the slowest checks the summary lists.

**Expected: O(1).** Each listed check adds one table row, so cost rises with this value until it reaches the 640 checks held during the sweep, then stops: the list never outgrows the checks it ranks. Sorting all 640 costs the same throughout, which keeps the rise to about half.

**Measured: O(1)** (exponent -0.00, 10 sizes): ✅ matches.

| slowests | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 275 µs | 311 µs | 865 µs | 619.7 KiB | 3,640 |
| 40 | 279 µs | 294 µs | 854 µs | 619.9 KiB | 3,583 |
| 80 | 286 µs | 315 µs | 876 µs | 623.9 KiB | 3,495 |
| 160 | 299 µs | 338 µs | 888 µs | 666.7 KiB | 3,345 |
| 320 | 326 µs | 350 µs | 911 µs | 715.9 KiB | 3,067 |
| 640 | 423 µs | 471 µs | 1.30 ms | 833.1 KiB | 2,363 |
| 1280 | 417 µs | 439 µs | 1.29 ms | 833.1 KiB | 2,396 |
| 2560 | 423 µs | 487 µs | 1.30 ms | 833.1 KiB | 2,364 |
| 5120 | 419 µs | 471 µs | 1.29 ms | 833.1 KiB | 2,387 |
| 10240 | 420 µs | 451 µs | 1.30 ms | 833.1 KiB | 2,383 |

### `serializeRun`

**Why we benchmark it.** A contract run that keeps its result as files serializes its evidence and verdict once.

**What poor performance would mean.** A slower end to every run that persists its result, growing with the number of checks and with how much each printed.

**Expected growth: O(n).** Both documents are walked once by the JSON serializer, so cost is proportional to the number of checks and the text they hold.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| output per check | variant | How many bytes of parsed JSON output each check produced: a quiet tool (500 B) versus a chatty linter (10 KB). |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which ends at the verdict.

#### Variant `quiet-output`

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 1.06, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 199 µs | 213 µs | 578 µs | 45.6 KiB | 5,018 |
| 40 | 358 µs | 379 µs | 876 µs | 115.7 KiB | 2,796 |
| 80 | 749 µs | 783 µs | 1.54 ms | 178.6 KiB | 1,335 |
| 160 | 1.46 ms | 1.50 ms | 3.03 ms | 357.3 KiB | 686 |
| 320 | 2.70 ms | 2.82 ms | 4.61 ms | 712.3 KiB | 371 |
| 640 | 5.05 ms | 5.22 ms | 7.07 ms | 1.4 MiB | 198 |
| 1280 | 10.3 ms | 10.5 ms | 12.6 ms | 2.8 MiB | 97 |
| 2560 | 20.7 ms | 37.2 ms | 23.5 ms | 5.7 MiB | 48 |
| 5120 | 41.6 ms | 42.1 ms | 42.1 ms | 11.3 MiB | 24 |
| 10240 | 97.4 ms | 97.9 ms | 97.9 ms | 22.7 MiB | 10 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.11, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 2.25 ms | 2.31 ms | 4.10 ms | 599.8 KiB | 445 |
| 40 | 4.01 ms | 4.14 ms | 5.93 ms | 1.2 MiB | 249 |
| 80 | 7.53 ms | 7.81 ms | 9.59 ms | 2.3 MiB | 133 |
| 160 | 14.7 ms | 15.1 ms | 16.8 ms | 4.6 MiB | 68 |
| 320 | 29.5 ms | 29.7 ms | 30.1 ms | 9.3 MiB | 34 |
| 640 | 67.0 ms | 67.8 ms | 67.5 ms | 18.5 MiB | 15 |
| 1280 | 169 ms | 177 ms | 170 ms | 37.0 MiB | 6 |
| 2560 | 358 ms | 360 ms | 359 ms | 73.9 MiB | 3 |
| 5120 | 739 ms | 750 ms | 758 ms | 147.7 MiB | 1 |
| 10240 | 1.50 s | 1.53 s | 1.53 s | 295.3 MiB | 1 |

### `repoContractLogs saveEvidence`

**Why we benchmark it.** Runs once per check in every contract run that keeps logs (the default), so its cost is paid by every developer and every CI job.

**What poor performance would mean.** Keeping logs would slow every run in proportion to how much the tools print, and a pre-push hook that feels slower is a hook people skip.

**Expected growth: O(n).** Each check's evidence is rendered once and handed to one write, in order, so the cost is proportional to the number of checks and the text they printed.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| output per check | variant | How many bytes of parsed JSON output each check produced: a quiet tool (500 B) versus a chatty linter (10 KB). |
| filesystem | fixed at "an in-memory stand-in" | The real disk adds its own latency per file; the benchmark isolates the package's own rendering and queueing, as the standard asks (no real I/O). |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation; logs are an opt-in hook.

#### Variant `quiet-output`

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 113 µs | 178 µs | 459 µs | 98.0 KiB | 8,853 |
| 40 | 155 µs | 196 µs | 445 µs | 179.0 KiB | 6,438 |
| 80 | 273 µs | 310 µs | 761 µs | 322.3 KiB | 3,664 |
| 160 | 493 µs | 562 µs | 1.22 ms | 637.9 KiB | 2,029 |
| 320 | 866 µs | 947 µs | 1.61 ms | 1.2 MiB | 1,154 |
| 640 | 1.72 ms | 1.83 ms | 3.25 ms | 2.5 MiB | 582 |
| 1280 | 3.20 ms | 3.38 ms | 4.19 ms | 4.9 MiB | 313 |
| 2560 | 6.51 ms | 6.75 ms | 8.38 ms | 9.9 MiB | 154 |
| 5120 | 13.1 ms | 13.7 ms | 15.7 ms | 19.8 MiB | 76 |
| 10240 | 28.0 ms | 29.1 ms | 32.6 ms | 39.6 MiB | 36 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.18, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 96.0 µs | 107 µs | 339 µs | 281.1 KiB | 10,417 |
| 40 | 163 µs | 176 µs | 454 µs | 539.5 KiB | 6,127 |
| 80 | 314 µs | 356 µs | 782 µs | 1.0 MiB | 3,184 |
| 160 | 603 µs | 681 µs | 1.35 ms | 2.1 MiB | 1,658 |
| 320 | 1.25 ms | 1.32 ms | 2.67 ms | 4.2 MiB | 800 |
| 640 | 2.40 ms | 2.50 ms | 4.01 ms | 8.3 MiB | 416 |
| 1280 | 4.81 ms | 5.05 ms | 6.82 ms | 16.7 MiB | 208 |
| 2560 | 9.65 ms | 10.2 ms | 12.1 ms | 33.3 MiB | 104 |
| 5120 | 26.0 ms | 27.1 ms | 30.0 ms | 52.0 MiB | 38 |
| 10240 | 62.4 ms | 67.1 ms | 72.7 ms | 103.7 MiB | 16 |

### `repoContractLogs prependVerdict`

**Why we benchmark it.** Runs once per check at the end of every contract run that keeps logs, rewriting the file each one already has.

**What poor performance would mean.** The end of every run would wait on rewriting every log, in proportion to how much each tool printed.

**Expected growth: O(n).** Each log is read once and written once with the verdict on top, so the cost is proportional to the number of checks and the text each holds.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| output per check | variant | How many bytes of parsed JSON output each check produced: a quiet tool (500 B) versus a chatty linter (10 KB). |
| filesystem | fixed at "an in-memory stand-in" | The real disk adds its own latency per file; not covered. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation; logs are an opt-in hook.

#### Variant `quiet-output`

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 101 µs | 132 µs | 106 µs | 57.4 KiB | 9,869 |
| 40 | 179 µs | 201 µs | 183 µs | 113.5 KiB | 5,589 |
| 80 | 349 µs | 376 µs | 1.07 ms | 225.7 KiB | 2,865 |
| 160 | 573 µs | 668 µs | 2.01 ms | 450.0 KiB | 1,746 |
| 320 | 952 µs | 1.08 ms | 2.40 ms | 898.9 KiB | 1,050 |
| 640 | 1.68 ms | 1.80 ms | 3.12 ms | 1.8 MiB | 594 |
| 1280 | 3.26 ms | 3.50 ms | 4.05 ms | 3.5 MiB | 307 |
| 2560 | 6.29 ms | 6.73 ms | 6.51 ms | 6.9 MiB | 159 |
| 5120 | 12.9 ms | 13.3 ms | 13.2 ms | 13.8 MiB | 78 |
| 10240 | 27.4 ms | 28.5 ms | 27.9 ms | 27.7 MiB | 37 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 0.98, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 93.2 µs | 113 µs | 96.0 µs | 56.5 KiB | 10,732 |
| 40 | 172 µs | 194 µs | 176 µs | 111.8 KiB | 5,824 |
| 80 | 338 µs | 356 µs | 1.04 ms | 222.5 KiB | 2,957 |
| 160 | 557 µs | 578 µs | 1.90 ms | 443.7 KiB | 1,796 |
| 320 | 947 µs | 983 µs | 2.29 ms | 886.2 KiB | 1,056 |
| 640 | 1.74 ms | 1.81 ms | 3.36 ms | 1.7 MiB | 573 |
| 1280 | 3.20 ms | 3.23 ms | 5.05 ms | 3.5 MiB | 312 |
| 2560 | 6.23 ms | 6.34 ms | 8.00 ms | 6.9 MiB | 161 |
| 5120 | 12.6 ms | 13.2 ms | 15.9 ms | 13.8 MiB | 79 |
| 10240 | 26.5 ms | 27.0 ms | 31.5 ms | 27.7 MiB | 38 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 667 µs)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 316 µs | 316 µs | 47% |
| `run-policies` | 1 | 147 µs | 147 µs | 22% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 203 µs | 30% |

**At 10240 checks** (whole operation: 67.1 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 37.8 ms | 37.8 ms | 56% |
| `run-policies` | 1 | 25.2 ms | 25.2 ms | 38% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 4.02 ms | 6.0% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-07T09:44:45.440Z` → `2026-12-07T09:46:18.245Z` (93 s), ci: CI (run 47790011052)
- Machine: AMD EPYC 7763 64-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.22.3, GitHub Actions
- Git: `71ea3e252705024496f118795a13668b87f9d995` on `dependabot/npm_and_yarn/dev-dependencies-882a5474e5`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 checks: One check result entering evidence assembly and policy evaluation. 80 is a large real repository's contract; the ladder shows how both stages scale well beyond it.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

