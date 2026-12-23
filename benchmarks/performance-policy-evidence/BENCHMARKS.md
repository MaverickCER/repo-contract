# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **303 µs** per operation compared with a bare-minimum baseline (**143% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 0.86). At list prices that is on the order of **~$0.001 – $0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (10240 checks) |
| --- | --- | --- |
| Added latency per operation | 303 µs | 38.7 ms |
| Added latency, relative to baseline | 143% | 225% |
| Added CPU time per operation | 1.54 ms | 41.8 ms |
| Added memory per operation (heap delta) | 354.1 KiB | 44.7 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 3,296 ops/s | 26 ops/s |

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
| 20 | 65.3 µs | 190 µs | 125 µs | 191% | 127 µs | $0.00026 – $0.0014 |
| 40 | 112 µs | 319 µs | 201 µs | 180% | 580 µs | $0.00042 – $0.0065 |
| 80 | 212 µs | 513 µs | 303 µs | 143% | 1.54 ms | $0.00063 – $0.017 |
| 160 | 404 µs | 917 µs | 513 µs | 127% | 534 µs | $0.0011 – $0.006 |
| 320 | 664 µs | 1.93 ms | 1.24 ms | 187% | 1.26 ms | $0.0026 – $0.014 |
| 640 | 1.22 ms | 4.69 ms | 3.41 ms | 279% | 3.44 ms | $0.0071 – $0.039 |
| 1280 | 2.28 ms | 10.7 ms | 8.43 ms | 370% | 9.02 ms | $0.018 – $0.101 |
| 2560 | 4.38 ms | 15.8 ms | 11.4 ms | 261% | 12.1 ms | $0.024 – $0.136 |
| 5120 | 8.79 ms | 28.5 ms | 19.9 ms | 226% | 21.2 ms | $0.041 – $0.238 |
| 10240 | 17.2 ms | 55.6 ms | 38.7 ms | 225% | 41.8 ms | $0.081 – $0.470 |

**How the total grows:** O(n) (linear), exponent 0.86 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `buildEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 228 µs | 30.8 ms |
| `buildEvidence` (chatty-output) | check | O(n) | O(n) | ✅ matches | 2.22 ms | 314 ms |
| `runPolicies` (quiet-output) | check | O(n) | O(n) | ✅ matches | 87.2 µs | 22.6 ms |
| `runPolicies` (chatty-output) | check | O(n) | O(n) | ✅ matches | 131 µs | 33.9 ms |
| `runPolicies with an onVerdict hook` (quiet-output) | check | O(n) | O(n) | ✅ matches | 113 µs | 23.8 ms |
| `runPolicies with an onVerdict hook` (chatty-output) | check | O(n) | O(n) | ✅ matches | 136 µs | 33.0 ms |
| `renderMarkdownSummary` | check | O(n log n) | O(n log n) | ✅ matches | 55.5 µs | 7.90 ms |
| `renderMarkdownSummary` | slowest | O(1) | O(1) | ✅ matches | 213 µs | 295 µs |
| `serializeRun` (quiet-output) | check | O(n) | O(n) | ✅ matches | 570 µs | 74.7 ms |
| `serializeRun` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 5.53 ms | 1.11 s |
| `repoContractLogs saveEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 216 µs | 26.6 ms |
| `repoContractLogs saveEvidence` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 282 µs | 68.4 ms |
| `repoContractLogs prependVerdict` (quiet-output) | check | O(n) | O(n) | ✅ matches | 263 µs | 23.2 ms |
| `repoContractLogs prependVerdict` (chatty-output) | check | O(n) | O(n) | ✅ matches | 259 µs | 24.5 ms |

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

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 65.9 µs | 71.3 µs | 204 µs | 52.8 KiB | 15,179 |
| 40 | 121 µs | 130 µs | 328 µs | 104.4 KiB | 8,253 |
| 80 | 228 µs | 261 µs | 535 µs | 211.2 KiB | 4,391 |
| 160 | 444 µs | 472 µs | 1.06 ms | 436.3 KiB | 2,250 |
| 320 | 821 µs | 927 µs | 1.47 ms | 938.5 KiB | 1,218 |
| 640 | 1.67 ms | 1.88 ms | 3.02 ms | 2.1 MiB | 600 |
| 1280 | 5.87 ms | 6.23 ms | 7.30 ms | 4.7 MiB | 170 |
| 2560 | 9.22 ms | 9.58 ms | 11.2 ms | 8.0 MiB | 108 |
| 5120 | 16.2 ms | 16.8 ms | 19.2 ms | 14.5 MiB | 62 |
| 10240 | 30.8 ms | 32.3 ms | 34.2 ms | 27.5 MiB | 32 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.07, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 605 µs | 619 µs | 1.24 ms | 294.9 KiB | 1,653 |
| 40 | 1.20 ms | 1.26 ms | 2.51 ms | 587.1 KiB | 836 |
| 80 | 2.22 ms | 2.74 ms | 3.64 ms | 1.1 MiB | 451 |
| 160 | 4.24 ms | 4.31 ms | 5.89 ms | 2.3 MiB | 236 |
| 320 | 8.30 ms | 8.44 ms | 10.3 ms | 4.7 MiB | 121 |
| 640 | 16.5 ms | 17.7 ms | 19.4 ms | 9.8 MiB | 61 |
| 1280 | 35.7 ms | 35.9 ms | 41.0 ms | 20.1 MiB | 28 |
| 2560 | 69.5 ms | 74.8 ms | 78.8 ms | 38.7 MiB | 14 |
| 5120 | 163 ms | 169 ms | 243 ms | 73.4 MiB | 6 |
| 10240 | 314 ms | 319 ms | 485 ms | 145.2 MiB | 3 |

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
| 20 | 39.7 µs | 45.6 µs | 41.0 µs | 48.1 KiB | 25,183 |
| 40 | 52.9 µs | 70.0 µs | 169 µs | 92.5 KiB | 18,902 |
| 80 | 87.2 µs | 126 µs | 225 µs | 186.8 KiB | 11,464 |
| 160 | 188 µs | 265 µs | 543 µs | 390.4 KiB | 5,319 |
| 320 | 370 µs | 524 µs | 879 µs | 842.4 KiB | 2,706 |
| 640 | 900 µs | 1.13 ms | 2.37 ms | 1.9 MiB | 1,111 |
| 1280 | 4.30 ms | 5.19 ms | 6.52 ms | 4.4 MiB | 233 |
| 2560 | 6.14 ms | 6.48 ms | 8.41 ms | 7.3 MiB | 163 |
| 5120 | 10.8 ms | 11.4 ms | 14.6 ms | 13.2 MiB | 93 |
| 10240 | 22.6 ms | 26.0 ms | 29.0 ms | 24.4 MiB | 44 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.06, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 40.6 µs | 44.1 µs | 161 µs | 54.1 KiB | 24,643 |
| 40 | 63.4 µs | 82.3 µs | 187 µs | 106.9 KiB | 15,775 |
| 80 | 131 µs | 165 µs | 389 µs | 217.2 KiB | 7,629 |
| 160 | 277 µs | 347 µs | 843 µs | 451.7 KiB | 3,605 |
| 320 | 581 µs | 731 µs | 1.75 ms | 970.6 KiB | 1,722 |
| 640 | 1.43 ms | 1.68 ms | 4.47 ms | 2.2 MiB | 699 |
| 1280 | 6.23 ms | 6.60 ms | 11.5 ms | 4.9 MiB | 161 |
| 2560 | 8.70 ms | 9.28 ms | 17.5 ms | 8.3 MiB | 115 |
| 5120 | 16.7 ms | 19.2 ms | 32.3 ms | 15.1 MiB | 60 |
| 10240 | 33.9 ms | 34.7 ms | 63.0 ms | 28.0 MiB | 29 |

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

**Measured: O(n)** (exponent 1.06, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 33.0 µs | 35.4 µs | 104 µs | 46.9 KiB | 30,309 |
| 40 | 54.6 µs | 67.0 µs | 180 µs | 92.6 KiB | 18,305 |
| 80 | 113 µs | 145 µs | 317 µs | 188.3 KiB | 8,885 |
| 160 | 201 µs | 272 µs | 589 µs | 393.6 KiB | 4,981 |
| 320 | 429 µs | 544 µs | 1.22 ms | 856.1 KiB | 2,332 |
| 640 | 952 µs | 1.15 ms | 2.12 ms | 1.9 MiB | 1,051 |
| 1280 | 4.75 ms | 5.40 ms | 7.02 ms | 4.4 MiB | 211 |
| 2560 | 6.66 ms | 7.44 ms | 9.47 ms | 7.3 MiB | 150 |
| 5120 | 12.2 ms | 12.9 ms | 16.3 ms | 13.2 MiB | 82 |
| 10240 | 23.8 ms | 24.2 ms | 30.9 ms | 24.3 MiB | 42 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.05, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 41.4 µs | 44.3 µs | 165 µs | 54.2 KiB | 24,174 |
| 40 | 73.4 µs | 84.3 µs | 210 µs | 106.9 KiB | 13,617 |
| 80 | 136 µs | 168 µs | 389 µs | 217.2 KiB | 7,368 |
| 160 | 273 µs | 341 µs | 819 µs | 451.7 KiB | 3,661 |
| 320 | 577 µs | 713 µs | 1.75 ms | 962.3 KiB | 1,732 |
| 640 | 1.40 ms | 1.82 ms | 4.47 ms | 2.2 MiB | 714 |
| 1280 | 6.49 ms | 6.72 ms | 12.0 ms | 4.9 MiB | 154 |
| 2560 | 9.35 ms | 9.92 ms | 17.8 ms | 8.3 MiB | 107 |
| 5120 | 17.1 ms | 17.7 ms | 32.1 ms | 15.0 MiB | 58 |
| 10240 | 33.0 ms | 34.1 ms | 62.4 ms | 28.0 MiB | 30 |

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

**Measured: O(n log n)** (exponent 1.26, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 25.9 µs | 36.6 µs | 31.6 µs | 30.4 KiB | 38,639 |
| 40 | 32.1 µs | 38.8 µs | 107 µs | 55.1 KiB | 31,127 |
| 80 | 55.5 µs | 70.3 µs | 165 µs | 104.5 KiB | 18,009 |
| 160 | 104 µs | 133 µs | 293 µs | 204.7 KiB | 9,578 |
| 320 | 184 µs | 267 µs | 504 µs | 375.3 KiB | 5,439 |
| 640 | 207 µs | 225 µs | 581 µs | 614.5 KiB | 4,833 |
| 1280 | 952 µs | 1.00 ms | 2.67 ms | 1.3 MiB | 1,050 |
| 2560 | 1.81 ms | 1.88 ms | 3.99 ms | 2.7 MiB | 552 |
| 5120 | 4.04 ms | 4.21 ms | 7.69 ms | 5.5 MiB | 248 |
| 10240 | 7.90 ms | 8.15 ms | 14.4 ms | 10.8 MiB | 127 |

##### Varying `slowest`

How many of the slowest checks the summary lists.

**Expected: O(1).** Each listed check adds one table row, so cost rises with this value until it reaches the 640 checks held during the sweep, then stops: the list never outgrows the checks it ranks. Sorting all 640 costs the same throughout, which keeps the rise to about half.

**Measured: O(1)** (exponent 0.00, 10 sizes): ✅ matches.

| slowests | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 204 µs | 230 µs | 581 µs | 615.8 KiB | 4,905 |
| 40 | 211 µs | 228 µs | 581 µs | 617.6 KiB | 4,745 |
| 80 | 213 µs | 231 µs | 589 µs | 623.8 KiB | 4,690 |
| 160 | 222 µs | 243 µs | 603 µs | 662.5 KiB | 4,505 |
| 320 | 256 µs | 271 µs | 750 µs | 715.9 KiB | 3,908 |
| 640 | 293 µs | 314 µs | 791 µs | 828.1 KiB | 3,416 |
| 1280 | 293 µs | 322 µs | 798 µs | 828.1 KiB | 3,407 |
| 2560 | 295 µs | 317 µs | 797 µs | 828.1 KiB | 3,391 |
| 5120 | 291 µs | 319 µs | 776 µs | 828.1 KiB | 3,441 |
| 10240 | 295 µs | 325 µs | 786 µs | 828.1 KiB | 3,394 |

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
| 20 | 142 µs | 157 µs | 398 µs | 45.5 KiB | 7,051 |
| 40 | 265 µs | 280 µs | 709 µs | 115.7 KiB | 3,779 |
| 80 | 570 µs | 599 µs | 1.26 ms | 178.6 KiB | 1,754 |
| 160 | 1.12 ms | 1.26 ms | 2.50 ms | 357.3 KiB | 896 |
| 320 | 2.01 ms | 2.16 ms | 3.75 ms | 712.3 KiB | 498 |
| 640 | 3.82 ms | 3.94 ms | 5.67 ms | 1.4 MiB | 262 |
| 1280 | 7.76 ms | 7.89 ms | 9.97 ms | 2.8 MiB | 129 |
| 2560 | 15.2 ms | 15.4 ms | 17.4 ms | 5.7 MiB | 66 |
| 5120 | 30.7 ms | 30.9 ms | 31.1 ms | 11.3 MiB | 33 |
| 10240 | 74.7 ms | 77.0 ms | 75.2 ms | 22.7 MiB | 13 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.11, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.65 ms | 1.81 ms | 3.24 ms | 599.8 KiB | 606 |
| 40 | 3.01 ms | 3.13 ms | 4.64 ms | 1.2 MiB | 333 |
| 80 | 5.53 ms | 5.74 ms | 7.26 ms | 2.3 MiB | 181 |
| 160 | 10.8 ms | 11.0 ms | 12.7 ms | 4.6 MiB | 92 |
| 320 | 21.3 ms | 22.0 ms | 21.8 ms | 9.3 MiB | 47 |
| 640 | 51.3 ms | 51.9 ms | 51.8 ms | 18.5 MiB | 20 |
| 1280 | 122 ms | 122 ms | 123 ms | 37.0 MiB | 8 |
| 2560 | 264 ms | 268 ms | 265 ms | 73.9 MiB | 4 |
| 5120 | 551 ms | 552 ms | 567 ms | 147.7 MiB | 2 |
| 10240 | 1.11 s | 1.12 s | 1.14 s | 295.3 MiB | 1 |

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

**Measured: O(n)** (exponent 1.07, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 90.4 µs | 123 µs | 346 µs | 98.0 KiB | 11,062 |
| 40 | 115 µs | 161 µs | 313 µs | 178.9 KiB | 8,720 |
| 80 | 216 µs | 297 µs | 623 µs | 322.3 KiB | 4,640 |
| 160 | 394 µs | 421 µs | 1.01 ms | 637.8 KiB | 2,539 |
| 320 | 706 µs | 737 µs | 1.34 ms | 1.2 MiB | 1,416 |
| 640 | 1.40 ms | 1.51 ms | 2.69 ms | 2.5 MiB | 712 |
| 1280 | 2.71 ms | 2.86 ms | 3.87 ms | 4.9 MiB | 369 |
| 2560 | 5.69 ms | 5.84 ms | 7.55 ms | 9.9 MiB | 176 |
| 5120 | 12.3 ms | 12.7 ms | 15.1 ms | 19.8 MiB | 81 |
| 10240 | 26.6 ms | 27.7 ms | 31.3 ms | 39.6 MiB | 38 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.21, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 75.7 µs | 86.2 µs | 227 µs | 281.1 KiB | 13,209 |
| 40 | 146 µs | 155 µs | 390 µs | 539.5 KiB | 6,842 |
| 80 | 282 µs | 338 µs | 693 µs | 1.0 MiB | 3,543 |
| 160 | 563 µs | 610 µs | 1.21 ms | 2.1 MiB | 1,777 |
| 320 | 1.22 ms | 1.29 ms | 2.55 ms | 4.2 MiB | 821 |
| 640 | 2.42 ms | 2.52 ms | 3.85 ms | 8.3 MiB | 412 |
| 1280 | 4.99 ms | 5.20 ms | 7.06 ms | 16.7 MiB | 200 |
| 2560 | 10.0 ms | 10.2 ms | 12.5 ms | 33.3 MiB | 100 |
| 5120 | 28.0 ms | 30.0 ms | 31.7 ms | 52.0 MiB | 36 |
| 10240 | 68.4 ms | 71.9 ms | 78.2 ms | 103.7 MiB | 15 |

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

**Measured: O(n)** (exponent 1.03, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 81.2 µs | 104 µs | 85.0 µs | 57.3 KiB | 12,314 |
| 40 | 141 µs | 169 µs | 145 µs | 113.3 KiB | 7,092 |
| 80 | 263 µs | 281 µs | 267 µs | 225.5 KiB | 3,808 |
| 160 | 452 µs | 496 µs | 1.67 ms | 450.0 KiB | 2,212 |
| 320 | 757 µs | 843 µs | 2.00 ms | 898.7 KiB | 1,322 |
| 640 | 1.35 ms | 1.39 ms | 2.60 ms | 1.8 MiB | 739 |
| 1280 | 2.53 ms | 2.63 ms | 3.15 ms | 3.5 MiB | 395 |
| 2560 | 5.25 ms | 5.57 ms | 5.68 ms | 6.9 MiB | 191 |
| 5120 | 11.3 ms | 12.0 ms | 11.4 ms | 13.8 MiB | 89 |
| 10240 | 23.2 ms | 23.3 ms | 23.5 ms | 27.7 MiB | 43 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.04, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 75.1 µs | 90.7 µs | 79.0 µs | 56.4 KiB | 13,315 |
| 40 | 138 µs | 156 µs | 143 µs | 111.7 KiB | 7,244 |
| 80 | 259 µs | 274 µs | 263 µs | 222.3 KiB | 3,867 |
| 160 | 427 µs | 446 µs | 1.56 ms | 443.6 KiB | 2,343 |
| 320 | 737 µs | 893 µs | 1.95 ms | 886.1 KiB | 1,356 |
| 640 | 1.36 ms | 1.39 ms | 2.79 ms | 1.7 MiB | 733 |
| 1280 | 2.69 ms | 2.84 ms | 4.49 ms | 3.5 MiB | 371 |
| 2560 | 5.19 ms | 5.35 ms | 6.67 ms | 6.9 MiB | 193 |
| 5120 | 11.1 ms | 11.6 ms | 14.1 ms | 13.8 MiB | 90 |
| 10240 | 24.5 ms | 28.6 ms | 29.3 ms | 27.7 MiB | 41 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 513 µs)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 228 µs | 228 µs | 44% |
| `run-policies` | 1 | 87.2 µs | 87.2 µs | 17% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 198 µs | 39% |

**At 10240 checks** (whole operation: 55.6 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 30.8 ms | 30.8 ms | 55% |
| `run-policies` | 1 | 22.6 ms | 22.6 ms | 41% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 2.17 ms | 3.9% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-23T15:20:46.518Z` → `2026-12-23T15:22:03.579Z` (77 s), ci: CI (run 51364138395)
- Machine: AMD EPYC 9V74 80-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `7f427ea0c531582c8f16408b225400bb28c08967` on `dependabot/npm_and_yarn/vite-8.4.5`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 checks: One check result entering evidence assembly and policy evaluation. 80 is a large real repository's contract; the ladder shows how both stages scale well beyond it.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

