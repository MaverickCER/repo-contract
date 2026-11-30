# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **323 µs** per operation compared with a bare-minimum baseline (**149% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 0.87). At list prices that is on the order of **~$0.001 – $0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (10240 checks) |
| --- | --- | --- |
| Added latency per operation | 323 µs | 43.8 ms |
| Added latency, relative to baseline | 149% | 254% |
| Added CPU time per operation | 1.50 ms | 48.3 ms |
| Added memory per operation (heap delta) | 353.9 KiB | 44.7 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 3,098 ops/s | 23 ops/s |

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
| 20 | 66.3 µs | 209 µs | 146 µs | 221% | 151 µs | $0.00031 – $0.0017 |
| 40 | 113 µs | 338 µs | 226 µs | 200% | 613 µs | $0.00047 – $0.0069 |
| 80 | 217 µs | 547 µs | 323 µs | 149% | 1.50 ms | $0.00067 – $0.017 |
| 160 | 409 µs | 953 µs | 550 µs | 135% | 560 µs | $0.0011 – $0.0063 |
| 320 | 662 µs | 1.96 ms | 1.28 ms | 193% | 1.43 ms | $0.0027 – $0.016 |
| 640 | 1.21 ms | 4.97 ms | 3.77 ms | 313% | 3.69 ms | $0.0079 – $0.042 |
| 1280 | 2.29 ms | 11.4 ms | 9.15 ms | 399% | 9.70 ms | $0.019 – $0.109 |
| 2560 | 4.40 ms | 18.1 ms | 13.6 ms | 309% | 14.4 ms | $0.028 – $0.162 |
| 5120 | 8.67 ms | 32.2 ms | 23.5 ms | 270% | 28.6 ms | $0.049 – $0.321 |
| 10240 | 17.2 ms | 61.0 ms | 43.8 ms | 254% | 48.3 ms | $0.091 – $0.544 |

**How the total grows:** O(n) (linear), exponent 0.87 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `buildEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 250 µs | 32.6 ms |
| `buildEvidence` (chatty-output) | check | O(n) | O(n) | ✅ matches | 2.26 ms | 315 ms |
| `runPolicies` (quiet-output) | check | O(n) | O(n) | ✅ matches | 105 µs | 23.8 ms |
| `runPolicies` (chatty-output) | check | O(n) | O(n) | ✅ matches | 142 µs | 33.1 ms |
| `runPolicies with an onVerdict hook` (quiet-output) | check | O(n) | O(n) | ✅ matches | 105 µs | 24.1 ms |
| `runPolicies with an onVerdict hook` (chatty-output) | check | O(n) | O(n) | ✅ matches | 145 µs | 33.3 ms |
| `renderMarkdownSummary` | check | O(n log n) | O(n) | 🟡 close (neighbouring class) | 64.5 µs | 8.24 ms |
| `renderMarkdownSummary` | slowest | O(1) | O(1) | ✅ matches | 216 µs | 299 µs |
| `serializeRun` (quiet-output) | check | O(n) | O(n) | ✅ matches | 561 µs | 75.3 ms |
| `serializeRun` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 5.54 ms | 1.11 s |
| `repoContractLogs saveEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 199 µs | 26.7 ms |
| `repoContractLogs saveEvidence` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 285 µs | 65.2 ms |
| `repoContractLogs prependVerdict` (quiet-output) | check | O(n) | O(n) | ✅ matches | 262 µs | 23.4 ms |
| `repoContractLogs prependVerdict` (chatty-output) | check | O(n) | O(n) | ✅ matches | 259 µs | 25.3 ms |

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

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 66.8 µs | 71.8 µs | 199 µs | 52.8 KiB | 14,962 |
| 40 | 122 µs | 128 µs | 337 µs | 104.4 KiB | 8,164 |
| 80 | 250 µs | 316 µs | 681 µs | 211.4 KiB | 3,998 |
| 160 | 496 µs | 633 µs | 1.17 ms | 436.3 KiB | 2,014 |
| 320 | 929 µs | 1.26 ms | 2.27 ms | 938.9 KiB | 1,076 |
| 640 | 1.71 ms | 1.78 ms | 3.11 ms | 2.1 MiB | 585 |
| 1280 | 6.18 ms | 6.33 ms | 7.60 ms | 4.7 MiB | 162 |
| 2560 | 9.18 ms | 9.48 ms | 11.1 ms | 8.0 MiB | 109 |
| 5120 | 17.7 ms | 18.8 ms | 21.5 ms | 14.5 MiB | 57 |
| 10240 | 32.6 ms | 33.9 ms | 36.8 ms | 27.5 MiB | 31 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.06, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 601 µs | 614 µs | 1.26 ms | 294.9 KiB | 1,663 |
| 40 | 1.21 ms | 1.24 ms | 2.60 ms | 587.1 KiB | 829 |
| 80 | 2.26 ms | 2.78 ms | 3.79 ms | 1.1 MiB | 443 |
| 160 | 4.31 ms | 4.45 ms | 6.16 ms | 2.3 MiB | 232 |
| 320 | 8.41 ms | 8.48 ms | 10.8 ms | 4.7 MiB | 119 |
| 640 | 16.7 ms | 17.4 ms | 20.0 ms | 9.8 MiB | 60 |
| 1280 | 36.0 ms | 37.1 ms | 41.7 ms | 20.1 MiB | 28 |
| 2560 | 73.7 ms | 90.1 ms | 83.4 ms | 38.7 MiB | 14 |
| 5120 | 159 ms | 167 ms | 243 ms | 73.5 MiB | 6 |
| 10240 | 315 ms | 317 ms | 490 ms | 145.1 MiB | 3 |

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

**Measured: O(n)** (exponent 1.06, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 38.2 µs | 43.5 µs | 39.1 µs | 48.1 KiB | 26,211 |
| 40 | 53.3 µs | 72.3 µs | 170 µs | 92.5 KiB | 18,750 |
| 80 | 105 µs | 132 µs | 315 µs | 188.4 KiB | 9,567 |
| 160 | 200 µs | 276 µs | 581 µs | 391.9 KiB | 4,989 |
| 320 | 440 µs | 584 µs | 1.20 ms | 855.2 KiB | 2,273 |
| 640 | 994 µs | 1.25 ms | 2.52 ms | 1.9 MiB | 1,006 |
| 1280 | 4.92 ms | 5.17 ms | 7.15 ms | 4.4 MiB | 203 |
| 2560 | 7.39 ms | 7.58 ms | 9.93 ms | 7.3 MiB | 135 |
| 5120 | 12.9 ms | 13.4 ms | 17.4 ms | 13.1 MiB | 77 |
| 10240 | 23.8 ms | 25.5 ms | 31.4 ms | 24.3 MiB | 42 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.04, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 40.1 µs | 42.1 µs | 141 µs | 54.1 KiB | 24,933 |
| 40 | 71.6 µs | 84.2 µs | 215 µs | 106.9 KiB | 13,976 |
| 80 | 142 µs | 172 µs | 459 µs | 217.3 KiB | 7,049 |
| 160 | 296 µs | 366 µs | 911 µs | 451.7 KiB | 3,383 |
| 320 | 629 µs | 789 µs | 1.81 ms | 970.6 KiB | 1,589 |
| 640 | 1.58 ms | 1.91 ms | 4.67 ms | 2.2 MiB | 632 |
| 1280 | 6.15 ms | 6.65 ms | 11.5 ms | 4.9 MiB | 163 |
| 2560 | 9.13 ms | 10.1 ms | 17.9 ms | 8.3 MiB | 110 |
| 5120 | 18.4 ms | 30.0 ms | 34.9 ms | 14.9 MiB | 54 |
| 10240 | 33.1 ms | 33.9 ms | 62.5 ms | 27.9 MiB | 30 |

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

**Measured: O(n)** (exponent 1.05, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 32.9 µs | 35.9 µs | 103 µs | 46.9 KiB | 30,423 |
| 40 | 52.6 µs | 65.9 µs | 157 µs | 92.5 KiB | 18,995 |
| 80 | 105 µs | 136 µs | 304 µs | 188.3 KiB | 9,554 |
| 160 | 204 µs | 290 µs | 598 µs | 393.6 KiB | 4,894 |
| 320 | 475 µs | 1.68 ms | 1.31 ms | 856.1 KiB | 2,106 |
| 640 | 1.02 ms | 1.25 ms | 2.56 ms | 1.9 MiB | 980 |
| 1280 | 4.96 ms | 5.46 ms | 7.07 ms | 4.4 MiB | 202 |
| 2560 | 7.49 ms | 7.69 ms | 10.1 ms | 7.3 MiB | 133 |
| 5120 | 13.2 ms | 14.2 ms | 18.1 ms | 13.1 MiB | 76 |
| 10240 | 24.1 ms | 24.6 ms | 30.9 ms | 24.3 MiB | 41 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.03, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 40.3 µs | 44.1 µs | 92.7 µs | 54.2 KiB | 24,803 |
| 40 | 68.5 µs | 81.0 µs | 218 µs | 107.0 KiB | 14,602 |
| 80 | 145 µs | 173 µs | 447 µs | 217.3 KiB | 6,920 |
| 160 | 291 µs | 372 µs | 886 µs | 451.7 KiB | 3,441 |
| 320 | 613 µs | 766 µs | 1.79 ms | 969.2 KiB | 1,633 |
| 640 | 1.59 ms | 1.91 ms | 4.69 ms | 2.2 MiB | 629 |
| 1280 | 6.39 ms | 7.18 ms | 12.2 ms | 4.9 MiB | 157 |
| 2560 | 9.20 ms | 9.69 ms | 17.8 ms | 8.3 MiB | 109 |
| 5120 | 18.3 ms | 19.2 ms | 34.1 ms | 15.0 MiB | 55 |
| 10240 | 33.3 ms | 35.3 ms | 62.3 ms | 28.0 MiB | 30 |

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

**Measured: O(n)** (exponent 1.09, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 24.1 µs | 33.3 µs | 31.6 µs | 30.4 KiB | 41,452 |
| 40 | 30.9 µs | 37.3 µs | 97.7 µs | 55.1 KiB | 32,346 |
| 80 | 64.5 µs | 81.6 µs | 246 µs | 104.5 KiB | 15,500 |
| 160 | 105 µs | 139 µs | 298 µs | 204.7 KiB | 9,560 |
| 320 | 200 µs | 267 µs | 582 µs | 401.5 KiB | 5,005 |
| 640 | 373 µs | 473 µs | 1.15 ms | 819.8 KiB | 2,681 |
| 1280 | 968 µs | 1.02 ms | 2.69 ms | 1.3 MiB | 1,033 |
| 2560 | 1.86 ms | 1.92 ms | 4.05 ms | 2.7 MiB | 536 |
| 5120 | 3.90 ms | 4.00 ms | 7.28 ms | 5.5 MiB | 257 |
| 10240 | 8.24 ms | 8.42 ms | 14.6 ms | 10.8 MiB | 121 |

##### Varying `slowest`

How many of the slowest checks the summary lists.

**Expected: O(1).** Each listed check adds one table row, so cost rises with this value until it reaches the 640 checks held during the sweep, then stops: the list never outgrows the checks it ranks. Sorting all 640 costs the same throughout, which keeps the rise to about half.

**Measured: O(1)** (exponent 0.00, 10 sizes): ✅ matches.

| slowests | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 208 µs | 220 µs | 580 µs | 615.8 KiB | 4,817 |
| 40 | 210 µs | 254 µs | 587 µs | 617.6 KiB | 4,760 |
| 80 | 216 µs | 237 µs | 591 µs | 623.8 KiB | 4,625 |
| 160 | 226 µs | 235 µs | 601 µs | 662.5 KiB | 4,432 |
| 320 | 247 µs | 271 µs | 627 µs | 722.4 KiB | 4,048 |
| 640 | 296 µs | 368 µs | 789 µs | 828.2 KiB | 3,381 |
| 1280 | 297 µs | 319 µs | 798 µs | 828.1 KiB | 3,364 |
| 2560 | 299 µs | 317 µs | 804 µs | 828.1 KiB | 3,346 |
| 5120 | 299 µs | 331 µs | 800 µs | 828.1 KiB | 3,342 |
| 10240 | 299 µs | 374 µs | 796 µs | 828.1 KiB | 3,339 |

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

**Measured: O(n)** (exponent 1.07, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 142 µs | 153 µs | 401 µs | 45.5 KiB | 7,045 |
| 40 | 265 µs | 284 µs | 697 µs | 115.7 KiB | 3,768 |
| 80 | 561 µs | 579 µs | 1.26 ms | 178.6 KiB | 1,782 |
| 160 | 1.08 ms | 1.13 ms | 2.47 ms | 357.3 KiB | 922 |
| 320 | 1.97 ms | 2.11 ms | 3.63 ms | 712.3 KiB | 506 |
| 640 | 3.75 ms | 3.87 ms | 5.61 ms | 1.4 MiB | 267 |
| 1280 | 7.54 ms | 7.73 ms | 9.67 ms | 2.8 MiB | 133 |
| 2560 | 15.4 ms | 16.1 ms | 17.9 ms | 5.7 MiB | 65 |
| 5120 | 31.0 ms | 31.9 ms | 32.0 ms | 11.3 MiB | 32 |
| 10240 | 75.3 ms | 75.9 ms | 75.9 ms | 22.7 MiB | 13 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.11, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.63 ms | 1.74 ms | 3.26 ms | 599.8 KiB | 615 |
| 40 | 2.91 ms | 3.04 ms | 4.60 ms | 1.2 MiB | 344 |
| 80 | 5.54 ms | 6.02 ms | 7.42 ms | 2.3 MiB | 180 |
| 160 | 11.0 ms | 17.6 ms | 12.9 ms | 4.6 MiB | 91 |
| 320 | 21.1 ms | 26.6 ms | 21.6 ms | 9.3 MiB | 47 |
| 640 | 50.4 ms | 51.1 ms | 50.9 ms | 18.5 MiB | 20 |
| 1280 | 123 ms | 128 ms | 123 ms | 37.0 MiB | 8 |
| 2560 | 264 ms | 267 ms | 264 ms | 73.9 MiB | 4 |
| 5120 | 547 ms | 553 ms | 562 ms | 147.7 MiB | 2 |
| 10240 | 1.11 s | 1.14 s | 1.13 s | 295.3 MiB | 1 |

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

**Measured: O(n)** (exponent 1.06, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 89.6 µs | 116 µs | 298 µs | 98.0 KiB | 11,162 |
| 40 | 117 µs | 159 µs | 322 µs | 178.9 KiB | 8,547 |
| 80 | 199 µs | 242 µs | 504 µs | 322.2 KiB | 5,038 |
| 160 | 361 µs | 419 µs | 779 µs | 637.7 KiB | 2,767 |
| 320 | 714 µs | 762 µs | 1.36 ms | 1.2 MiB | 1,402 |
| 640 | 1.42 ms | 1.55 ms | 2.74 ms | 2.5 MiB | 706 |
| 1280 | 2.76 ms | 2.89 ms | 4.20 ms | 4.9 MiB | 363 |
| 2560 | 5.66 ms | 5.85 ms | 7.44 ms | 9.9 MiB | 177 |
| 5120 | 12.3 ms | 12.6 ms | 15.2 ms | 19.8 MiB | 81 |
| 10240 | 26.7 ms | 28.2 ms | 31.3 ms | 39.6 MiB | 37 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.21, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 80.6 µs | 86.0 µs | 256 µs | 281.1 KiB | 12,405 |
| 40 | 148 µs | 159 µs | 390 µs | 539.5 KiB | 6,747 |
| 80 | 285 µs | 302 µs | 692 µs | 1.0 MiB | 3,504 |
| 160 | 560 µs | 583 µs | 1.21 ms | 2.1 MiB | 1,786 |
| 320 | 1.19 ms | 1.29 ms | 2.46 ms | 4.2 MiB | 844 |
| 640 | 2.32 ms | 2.44 ms | 3.76 ms | 8.3 MiB | 431 |
| 1280 | 4.70 ms | 4.98 ms | 6.51 ms | 16.7 MiB | 213 |
| 2560 | 9.48 ms | 9.88 ms | 12.0 ms | 33.3 MiB | 105 |
| 5120 | 26.3 ms | 27.0 ms | 30.3 ms | 52.0 MiB | 38 |
| 10240 | 65.2 ms | 66.1 ms | 76.3 ms | 103.7 MiB | 15 |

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
| 20 | 82.0 µs | 120 µs | 86.0 µs | 57.3 KiB | 12,199 |
| 40 | 142 µs | 164 µs | 146 µs | 113.3 KiB | 7,023 |
| 80 | 262 µs | 280 µs | 266 µs | 225.5 KiB | 3,815 |
| 160 | 452 µs | 494 µs | 1.69 ms | 450.0 KiB | 2,212 |
| 320 | 799 µs | 1.03 ms | 2.14 ms | 898.7 KiB | 1,252 |
| 640 | 1.42 ms | 1.57 ms | 2.74 ms | 1.8 MiB | 704 |
| 1280 | 2.81 ms | 2.92 ms | 3.10 ms | 3.5 MiB | 355 |
| 2560 | 5.23 ms | 5.60 ms | 5.56 ms | 6.9 MiB | 191 |
| 5120 | 10.9 ms | 11.3 ms | 11.1 ms | 13.8 MiB | 92 |
| 10240 | 23.4 ms | 24.3 ms | 23.9 ms | 27.7 MiB | 43 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.04, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 74.2 µs | 89.4 µs | 77.0 µs | 56.4 KiB | 13,471 |
| 40 | 134 µs | 152 µs | 138 µs | 111.7 KiB | 7,450 |
| 80 | 259 µs | 275 µs | 263 µs | 222.3 KiB | 3,854 |
| 160 | 453 µs | 498 µs | 1.74 ms | 443.6 KiB | 2,205 |
| 320 | 748 µs | 810 µs | 2.02 ms | 886.1 KiB | 1,337 |
| 640 | 1.38 ms | 1.78 ms | 2.90 ms | 1.7 MiB | 726 |
| 1280 | 2.67 ms | 2.71 ms | 4.54 ms | 3.5 MiB | 374 |
| 2560 | 5.44 ms | 6.22 ms | 7.13 ms | 6.9 MiB | 184 |
| 5120 | 10.8 ms | 11.1 ms | 13.4 ms | 13.8 MiB | 93 |
| 10240 | 25.3 ms | 25.7 ms | 31.1 ms | 27.7 MiB | 40 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 547 µs)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 250 µs | 250 µs | 46% |
| `run-policies` | 1 | 105 µs | 105 µs | 19% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 193 µs | 35% |

**At 10240 checks** (whole operation: 61.0 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 32.6 ms | 32.6 ms | 53% |
| `run-policies` | 1 | 23.8 ms | 23.8 ms | 39% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 4.65 ms | 7.6% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-11-30T09:42:43.767Z` → `2026-11-30T09:44:01.037Z` (77 s), ci: CI (run 46390625467)
- Machine: AMD EPYC 9V74 80-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.22.3, GitHub Actions
- Git: `caab813b05c78662019dc3b9755bb88860ec8b20` on `dependabot/npm_and_yarn/dev-dependencies-b5b6f19dfd`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 checks: One check result entering evidence assembly and policy evaluation. 80 is a large real repository's contract; the ladder shows how both stages scale well beyond it.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

