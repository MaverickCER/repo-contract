# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **369 µs** per operation compared with a bare-minimum baseline (**126% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 0.83). At list prices that is on the order of **~$0.001 – $0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (10240 checks) |
| --- | --- | --- |
| Added latency per operation | 369 µs | 43.3 ms |
| Added latency, relative to baseline | 126% | 200% |
| Added CPU time per operation | 1.86 ms | 50.1 ms |
| Added memory per operation (heap delta) | 354.1 KiB | 45.1 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 2,709 ops/s | 23 ops/s |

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
| 20 | 90.8 µs | 253 µs | 165 µs | 182% | 168 µs | $0.00034 – $0.0019 |
| 40 | 153 µs | 437 µs | 278 µs | 181% | 1.20 ms | $0.00058 – $0.013 |
| 80 | 292 µs | 670 µs | 369 µs | 126% | 1.86 ms | $0.00077 – $0.021 |
| 160 | 540 µs | 1.15 ms | 696 µs | 129% | 657 µs | $0.0015 – $0.0074 |
| 320 | 879 µs | 2.43 ms | 1.33 ms | 151% | 1.52 ms | $0.0028 – $0.017 |
| 640 | 1.57 ms | 5.80 ms | 4.22 ms | 269% | 4.42 ms | $0.0088 – $0.050 |
| 1280 | 2.89 ms | 13.2 ms | 10.3 ms | 356% | 11.0 ms | $0.021 – $0.124 |
| 2560 | 5.59 ms | 20.0 ms | 14.6 ms | 261% | 15.0 ms | $0.030 – $0.169 |
| 5120 | 11.1 ms | 34.2 ms | 23.0 ms | 207% | 23.5 ms | $0.048 – $0.264 |
| 10240 | 21.6 ms | 64.8 ms | 43.3 ms | 200% | 50.1 ms | $0.090 – $0.563 |

**How the total grows:** O(n) (linear), exponent 0.83 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `buildEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 317 µs | 37.2 ms |
| `buildEvidence` (chatty-output) | check | O(n) | O(n) | ✅ matches | 2.95 ms | 414 ms |
| `runPolicies` (quiet-output) | check | O(n) | O(n) | ✅ matches | 165 µs | 25.0 ms |
| `runPolicies` (chatty-output) | check | O(n) | O(n) | ✅ matches | 176 µs | 34.4 ms |
| `runPolicies with an onVerdict hook` (quiet-output) | check | O(n) | O(n) | ✅ matches | 158 µs | 25.0 ms |
| `runPolicies with an onVerdict hook` (chatty-output) | check | O(n) | O(n) | ✅ matches | 174 µs | 35.1 ms |
| `renderMarkdownSummary` | check | O(n log n) | O(n log n) | ✅ matches | 80.2 µs | 9.61 ms |
| `renderMarkdownSummary` | slowest | O(1) | O(1) | ✅ matches | 284 µs | 405 µs |
| `serializeRun` (quiet-output) | check | O(n) | O(n) | ✅ matches | 761 µs | 97.6 ms |
| `serializeRun` (chatty-output) | check | O(n) | O(n) | ✅ matches | 7.72 ms | 1.52 s |
| `repoContractLogs saveEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 267 µs | 27.0 ms |
| `repoContractLogs saveEvidence` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 307 µs | 58.9 ms |
| `repoContractLogs prependVerdict` (quiet-output) | check | O(n) | O(n) | ✅ matches | 359 µs | 26.8 ms |
| `repoContractLogs prependVerdict` (chatty-output) | check | O(n) | O(n) | ✅ matches | 355 µs | 25.9 ms |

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
| 20 | 90.5 µs | 104 µs | 273 µs | 52.9 KiB | 11,050 |
| 40 | 166 µs | 171 µs | 458 µs | 104.5 KiB | 6,012 |
| 80 | 317 µs | 332 µs | 804 µs | 211.4 KiB | 3,153 |
| 160 | 595 µs | 614 µs | 1.34 ms | 436.2 KiB | 1,680 |
| 320 | 1.17 ms | 1.25 ms | 2.68 ms | 938.9 KiB | 853 |
| 640 | 2.16 ms | 2.24 ms | 3.71 ms | 2.1 MiB | 464 |
| 1280 | 7.18 ms | 7.47 ms | 8.89 ms | 4.7 MiB | 139 |
| 2560 | 11.2 ms | 11.8 ms | 13.4 ms | 8.0 MiB | 89 |
| 5120 | 19.5 ms | 20.0 ms | 22.8 ms | 14.5 MiB | 51 |
| 10240 | 37.2 ms | 37.4 ms | 41.2 ms | 27.6 MiB | 27 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.06, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 807 µs | 837 µs | 1.56 ms | 294.9 KiB | 1,240 |
| 40 | 1.59 ms | 1.61 ms | 3.15 ms | 587.1 KiB | 630 |
| 80 | 2.95 ms | 3.53 ms | 4.63 ms | 1.1 MiB | 339 |
| 160 | 5.66 ms | 6.74 ms | 7.59 ms | 2.3 MiB | 177 |
| 320 | 11.0 ms | 11.4 ms | 13.4 ms | 4.7 MiB | 91 |
| 640 | 21.9 ms | 25.0 ms | 25.2 ms | 9.8 MiB | 46 |
| 1280 | 46.4 ms | 46.8 ms | 52.0 ms | 20.1 MiB | 22 |
| 2560 | 90.9 ms | 97.7 ms | 100 ms | 38.7 MiB | 11 |
| 5120 | 205 ms | 207 ms | 304 ms | 73.5 MiB | 5 |
| 10240 | 414 ms | 416 ms | 620 ms | 145.2 MiB | 2 |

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

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 56.2 µs | 63.9 µs | 57.5 µs | 48.2 KiB | 17,782 |
| 40 | 80.8 µs | 113 µs | 258 µs | 92.5 KiB | 12,381 |
| 80 | 165 µs | 201 µs | 510 µs | 188.5 KiB | 6,060 |
| 160 | 285 µs | 405 µs | 859 µs | 393.8 KiB | 3,506 |
| 320 | 547 µs | 760 µs | 1.46 ms | 852.6 KiB | 1,827 |
| 640 | 1.19 ms | 1.57 ms | 2.93 ms | 1.9 MiB | 837 |
| 1280 | 5.03 ms | 5.62 ms | 7.50 ms | 4.4 MiB | 199 |
| 2560 | 7.04 ms | 7.65 ms | 9.97 ms | 7.3 MiB | 142 |
| 5120 | 12.2 ms | 12.5 ms | 16.2 ms | 13.2 MiB | 82 |
| 10240 | 25.0 ms | 25.7 ms | 33.2 ms | 24.8 MiB | 40 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.04, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 56.7 µs | 61.4 µs | 172 µs | 54.1 KiB | 17,643 |
| 40 | 109 µs | 120 µs | 311 µs | 107.0 KiB | 9,187 |
| 80 | 176 µs | 234 µs | 541 µs | 217.3 KiB | 5,690 |
| 160 | 351 µs | 467 µs | 1.08 ms | 451.1 KiB | 2,850 |
| 320 | 693 µs | 922 µs | 1.91 ms | 968.7 KiB | 1,443 |
| 640 | 1.59 ms | 1.77 ms | 5.02 ms | 2.2 MiB | 627 |
| 1280 | 6.41 ms | 6.76 ms | 12.2 ms | 4.9 MiB | 156 |
| 2560 | 9.92 ms | 10.2 ms | 20.1 ms | 8.3 MiB | 101 |
| 5120 | 18.0 ms | 20.1 ms | 35.8 ms | 15.0 MiB | 56 |
| 10240 | 34.4 ms | 34.5 ms | 68.3 ms | 28.0 MiB | 29 |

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
| 20 | 48.3 µs | 52.3 µs | 124 µs | 47.0 KiB | 20,692 |
| 40 | 78.0 µs | 100 µs | 254 µs | 92.6 KiB | 12,828 |
| 80 | 158 µs | 203 µs | 513 µs | 188.5 KiB | 6,344 |
| 160 | 291 µs | 413 µs | 878 µs | 393.9 KiB | 3,440 |
| 320 | 551 µs | 767 µs | 1.45 ms | 856.0 KiB | 1,814 |
| 640 | 1.15 ms | 1.55 ms | 2.91 ms | 1.9 MiB | 868 |
| 1280 | 5.03 ms | 5.32 ms | 7.59 ms | 4.4 MiB | 199 |
| 2560 | 7.57 ms | 8.35 ms | 10.7 ms | 7.3 MiB | 132 |
| 5120 | 12.1 ms | 13.0 ms | 16.5 ms | 13.2 MiB | 83 |
| 10240 | 25.0 ms | 26.7 ms | 33.2 ms | 24.8 MiB | 40 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.04, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 54.4 µs | 61.7 µs | 202 µs | 54.1 KiB | 18,379 |
| 40 | 93.3 µs | 117 µs | 297 µs | 107.0 KiB | 10,717 |
| 80 | 174 µs | 236 µs | 550 µs | 217.3 KiB | 5,741 |
| 160 | 349 µs | 470 µs | 1.05 ms | 451.7 KiB | 2,868 |
| 320 | 689 µs | 935 µs | 1.92 ms | 970.6 KiB | 1,452 |
| 640 | 1.63 ms | 2.01 ms | 5.09 ms | 2.2 MiB | 612 |
| 1280 | 6.40 ms | 6.63 ms | 12.6 ms | 4.9 MiB | 156 |
| 2560 | 9.99 ms | 10.5 ms | 20.2 ms | 8.3 MiB | 100 |
| 5120 | 18.3 ms | 19.4 ms | 36.5 ms | 15.0 MiB | 55 |
| 10240 | 35.1 ms | 35.6 ms | 69.6 ms | 28.2 MiB | 29 |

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
| 20 | 30.6 µs | 45.7 µs | 31.3 µs | 30.4 KiB | 32,688 |
| 40 | 42.8 µs | 55.4 µs | 137 µs | 55.2 KiB | 23,339 |
| 80 | 80.2 µs | 103 µs | 253 µs | 104.5 KiB | 12,474 |
| 160 | 151 µs | 220 µs | 471 µs | 204.6 KiB | 6,614 |
| 320 | 278 µs | 382 µs | 838 µs | 401.8 KiB | 3,595 |
| 640 | 327 µs | 599 µs | 1.22 ms | 599.5 KiB | 3,059 |
| 1280 | 1.15 ms | 1.24 ms | 3.16 ms | 1.3 MiB | 873 |
| 2560 | 2.17 ms | 2.43 ms | 4.72 ms | 2.7 MiB | 460 |
| 5120 | 4.81 ms | 6.25 ms | 8.69 ms | 5.5 MiB | 208 |
| 10240 | 9.61 ms | 9.88 ms | 16.4 ms | 10.8 MiB | 104 |

##### Varying `slowest`

How many of the slowest checks the summary lists.

**Expected: O(1).** Each listed check adds one table row, so cost rises with this value until it reaches the 640 checks held during the sweep, then stops: the list never outgrows the checks it ranks. Sorting all 640 costs the same throughout, which keeps the rise to about half.

**Measured: O(1)** (exponent -0.01, 10 sizes): ✅ matches.

| slowests | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 317 µs | 339 µs | 905 µs | 619.7 KiB | 3,150 |
| 40 | 314 µs | 343 µs | 893 µs | 619.9 KiB | 3,186 |
| 80 | 284 µs | 298 µs | 867 µs | 623.9 KiB | 3,520 |
| 160 | 293 µs | 317 µs | 871 µs | 666.7 KiB | 3,415 |
| 320 | 320 µs | 347 µs | 897 µs | 715.9 KiB | 3,127 |
| 640 | 411 µs | 468 µs | 1.29 ms | 833.1 KiB | 2,431 |
| 1280 | 410 µs | 432 µs | 1.28 ms | 833.1 KiB | 2,438 |
| 2560 | 415 µs | 432 µs | 1.29 ms | 833.1 KiB | 2,411 |
| 5120 | 407 µs | 484 µs | 1.27 ms | 833.1 KiB | 2,457 |
| 10240 | 405 µs | 459 µs | 1.28 ms | 833.1 KiB | 2,466 |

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

**Measured: O(n)** (exponent 0.98, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 201 µs | 235 µs | 574 µs | 45.6 KiB | 4,966 |
| 40 | 393 µs | 415 µs | 1.14 ms | 90.2 KiB | 2,543 |
| 80 | 761 µs | 842 µs | 1.56 ms | 178.6 KiB | 1,313 |
| 160 | 1.81 ms | 1.86 ms | 3.42 ms | 357.3 KiB | 552 |
| 320 | 3.44 ms | 3.62 ms | 5.33 ms | 712.3 KiB | 291 |
| 640 | 6.70 ms | 6.92 ms | 8.70 ms | 1.4 MiB | 149 |
| 1280 | 13.5 ms | 14.2 ms | 15.8 ms | 2.8 MiB | 74 |
| 2560 | 27.1 ms | 27.2 ms | 28.8 ms | 5.7 MiB | 37 |
| 5120 | 54.9 ms | 55.2 ms | 55.5 ms | 11.3 MiB | 18 |
| 10240 | 97.6 ms | 97.8 ms | 98.0 ms | 22.7 MiB | 10 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.04, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 2.19 ms | 2.32 ms | 4.02 ms | 599.8 KiB | 456 |
| 40 | 4.01 ms | 4.17 ms | 5.90 ms | 1.2 MiB | 250 |
| 80 | 7.72 ms | 7.88 ms | 9.79 ms | 2.3 MiB | 129 |
| 160 | 14.9 ms | 15.1 ms | 17.1 ms | 4.6 MiB | 67 |
| 320 | 41.9 ms | 42.8 ms | 42.3 ms | 9.3 MiB | 24 |
| 640 | 83.5 ms | 83.6 ms | 83.9 ms | 18.5 MiB | 12 |
| 1280 | 186 ms | 191 ms | 187 ms | 37.0 MiB | 5 |
| 2560 | 379 ms | 385 ms | 380 ms | 73.9 MiB | 3 |
| 5120 | 762 ms | 766 ms | 780 ms | 147.7 MiB | 1 |
| 10240 | 1.52 s | 1.53 s | 1.56 s | 295.3 MiB | 1 |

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

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 102 µs | 138 µs | 347 µs | 98.0 KiB | 9,757 |
| 40 | 155 µs | 211 µs | 444 µs | 178.9 KiB | 6,440 |
| 80 | 267 µs | 417 µs | 747 µs | 322.3 KiB | 3,742 |
| 160 | 494 µs | 558 µs | 1.21 ms | 637.9 KiB | 2,026 |
| 320 | 974 µs | 1.09 ms | 2.44 ms | 1.2 MiB | 1,027 |
| 640 | 1.74 ms | 1.90 ms | 3.18 ms | 2.5 MiB | 574 |
| 1280 | 3.27 ms | 3.42 ms | 4.41 ms | 4.9 MiB | 306 |
| 2560 | 6.57 ms | 6.71 ms | 8.22 ms | 9.9 MiB | 152 |
| 5120 | 13.2 ms | 20.0 ms | 15.7 ms | 19.8 MiB | 76 |
| 10240 | 27.0 ms | 27.6 ms | 31.0 ms | 39.6 MiB | 37 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.16, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 88.3 µs | 94.0 µs | 269 µs | 281.2 KiB | 11,331 |
| 40 | 161 µs | 169 µs | 452 µs | 539.6 KiB | 6,217 |
| 80 | 307 µs | 383 µs | 780 µs | 1.0 MiB | 3,259 |
| 160 | 604 µs | 676 µs | 1.35 ms | 2.1 MiB | 1,655 |
| 320 | 1.25 ms | 1.35 ms | 2.75 ms | 4.2 MiB | 801 |
| 640 | 2.38 ms | 3.13 ms | 3.99 ms | 8.3 MiB | 420 |
| 1280 | 4.77 ms | 4.90 ms | 6.63 ms | 16.7 MiB | 210 |
| 2560 | 9.57 ms | 9.89 ms | 11.9 ms | 33.3 MiB | 105 |
| 5120 | 24.7 ms | 25.4 ms | 28.2 ms | 52.0 MiB | 40 |
| 10240 | 58.9 ms | 61.3 ms | 68.2 ms | 103.7 MiB | 17 |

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

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 106 µs | 127 µs | 109 µs | 57.4 KiB | 9,478 |
| 40 | 190 µs | 210 µs | 193 µs | 113.5 KiB | 5,272 |
| 80 | 359 µs | 382 µs | 363 µs | 225.7 KiB | 2,784 |
| 160 | 572 µs | 615 µs | 1.86 ms | 450.0 KiB | 1,750 |
| 320 | 984 µs | 1.15 ms | 2.33 ms | 898.9 KiB | 1,017 |
| 640 | 1.76 ms | 1.86 ms | 3.21 ms | 1.8 MiB | 570 |
| 1280 | 3.26 ms | 3.42 ms | 4.30 ms | 3.5 MiB | 306 |
| 2560 | 6.46 ms | 7.37 ms | 6.97 ms | 6.9 MiB | 155 |
| 5120 | 13.5 ms | 13.9 ms | 13.9 ms | 13.8 MiB | 74 |
| 10240 | 26.8 ms | 28.0 ms | 27.2 ms | 27.7 MiB | 37 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 0.97, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 96.3 µs | 116 µs | 99.0 µs | 56.5 KiB | 10,381 |
| 40 | 177 µs | 196 µs | 180 µs | 111.8 KiB | 5,648 |
| 80 | 355 µs | 392 µs | 1.15 ms | 222.5 KiB | 2,817 |
| 160 | 547 µs | 569 µs | 1.80 ms | 443.7 KiB | 1,828 |
| 320 | 944 µs | 1.00 ms | 2.19 ms | 886.2 KiB | 1,059 |
| 640 | 1.78 ms | 1.85 ms | 3.26 ms | 1.7 MiB | 563 |
| 1280 | 3.41 ms | 5.10 ms | 5.16 ms | 3.5 MiB | 293 |
| 2560 | 6.47 ms | 6.70 ms | 7.67 ms | 6.9 MiB | 155 |
| 5120 | 13.1 ms | 13.6 ms | 16.3 ms | 13.8 MiB | 76 |
| 10240 | 25.9 ms | 27.7 ms | 31.3 ms | 27.7 MiB | 39 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 670 µs)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 317 µs | 317 µs | 47% |
| `run-policies` | 1 | 165 µs | 165 µs | 25% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 188 µs | 28% |

**At 10240 checks** (whole operation: 64.8 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 37.2 ms | 37.2 ms | 57% |
| `run-policies` | 1 | 25.0 ms | 25.0 ms | 39% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 2.59 ms | 4.0% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-28T09:42:49.953Z` → `2026-12-28T09:44:23.101Z` (93 s), ci: CI (run 52265679829)
- Machine: AMD EPYC 7763 64-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `649cd67e5bb494505e675f121d134c1df66e4e66` on `dependabot/npm_and_yarn/dev-dependencies-63ba07f656`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 checks: One check result entering evidence assembly and policy evaluation. 80 is a large real repository's contract; the ladder shows how both stages scale well beyond it.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

