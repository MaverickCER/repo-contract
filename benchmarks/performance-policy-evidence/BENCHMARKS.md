# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **365 µs** per operation compared with a bare-minimum baseline (**142% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 0.84). At list prices that is on the order of **~$0.001 – $0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (10240 checks) |
| --- | --- | --- |
| Added latency per operation | 365 µs | 38.4 ms |
| Added latency, relative to baseline | 142% | 224% |
| Added CPU time per operation | 2.14 ms | 42.3 ms |
| Added memory per operation (heap delta) | 354.1 KiB | 44.7 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 2,737 ops/s | 26 ops/s |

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
| 20 | 81.9 µs | 248 µs | 165 µs | 202% | 174 µs | $0.00034 – $0.002 |
| 40 | 137 µs | 389 µs | 257 µs | 188% | 265 µs | $0.00053 – $0.003 |
| 80 | 258 µs | 638 µs | 365 µs | 142% | 2.14 ms | $0.00076 – $0.024 |
| 160 | 500 µs | 1.12 ms | 616 µs | 123% | 1.83 ms | $0.0013 – $0.021 |
| 320 | 828 µs | 2.03 ms | 1.18 ms | 142% | 1.28 ms | $0.0025 – $0.014 |
| 640 | 1.33 ms | 5.02 ms | 3.62 ms | 271% | 4.10 ms | $0.0075 – $0.046 |
| 1280 | 2.47 ms | 11.3 ms | 8.97 ms | 364% | 9.70 ms | $0.019 – $0.109 |
| 2560 | 4.58 ms | 17.4 ms | 12.6 ms | 276% | 13.7 ms | $0.026 – $0.154 |
| 5120 | 8.86 ms | 31.3 ms | 23.0 ms | 259% | 25.5 ms | $0.048 – $0.286 |
| 10240 | 17.2 ms | 54.9 ms | 38.4 ms | 224% | 42.3 ms | $0.080 – $0.475 |

**How the total grows:** O(n) (linear), exponent 0.84 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `buildEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 280 µs | 30.7 ms |
| `buildEvidence` (chatty-output) | check | O(n) | O(n) | ✅ matches | 2.56 ms | 344 ms |
| `runPolicies` (quiet-output) | check | O(n) | O(n) | ✅ matches | 132 µs | 20.9 ms |
| `runPolicies` (chatty-output) | check | O(n) | O(n) | ✅ matches | 184 µs | 31.6 ms |
| `runPolicies with an onVerdict hook` (quiet-output) | check | O(n) | O(n) | ✅ matches | 133 µs | 20.9 ms |
| `runPolicies with an onVerdict hook` (chatty-output) | check | O(n) | O(n) | ✅ matches | 178 µs | 30.9 ms |
| `renderMarkdownSummary` | check | O(n log n) | O(n log n) | ✅ matches | 75.9 µs | 9.23 ms |
| `renderMarkdownSummary` | slowest | O(1) | O(1) | ✅ matches | 263 µs | 363 µs |
| `serializeRun` (quiet-output) | check | O(n) | O(n) | ✅ matches | 696 µs | 82.2 ms |
| `serializeRun` (chatty-output) | check | O(n) | O(n) | ✅ matches | 6.82 ms | 1.19 s |
| `repoContractLogs saveEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 238 µs | 24.2 ms |
| `repoContractLogs saveEvidence` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 298 µs | 65.8 ms |
| `repoContractLogs prependVerdict` (quiet-output) | check | O(n) | O(n) | ✅ matches | 286 µs | 24.5 ms |
| `repoContractLogs prependVerdict` (chatty-output) | check | O(n) | O(n) | ✅ matches | 283 µs | 26.7 ms |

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

**Measured: O(n)** (exponent 0.95, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 88.8 µs | 96.4 µs | 341 µs | 52.9 KiB | 11,259 |
| 40 | 157 µs | 178 µs | 522 µs | 104.5 KiB | 6,380 |
| 80 | 280 µs | 294 µs | 845 µs | 211.3 KiB | 3,569 |
| 160 | 524 µs | 629 µs | 1.43 ms | 436.3 KiB | 1,907 |
| 320 | 1.06 ms | 1.13 ms | 2.99 ms | 938.9 KiB | 943 |
| 640 | 1.81 ms | 2.00 ms | 3.45 ms | 2.1 MiB | 554 |
| 1280 | 6.62 ms | 7.12 ms | 8.68 ms | 4.7 MiB | 151 |
| 2560 | 9.61 ms | 11.7 ms | 11.4 ms | 8.0 MiB | 104 |
| 5120 | 16.1 ms | 18.2 ms | 18.1 ms | 14.5 MiB | 62 |
| 10240 | 30.7 ms | 31.0 ms | 34.6 ms | 27.6 MiB | 33 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.06, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 691 µs | 743 µs | 1.66 ms | 294.9 KiB | 1,447 |
| 40 | 1.40 ms | 1.49 ms | 3.38 ms | 587.1 KiB | 713 |
| 80 | 2.56 ms | 2.94 ms | 4.75 ms | 1.1 MiB | 391 |
| 160 | 4.73 ms | 5.02 ms | 7.28 ms | 2.3 MiB | 211 |
| 320 | 9.11 ms | 9.95 ms | 12.2 ms | 4.7 MiB | 110 |
| 640 | 18.1 ms | 20.7 ms | 22.6 ms | 9.8 MiB | 55 |
| 1280 | 38.9 ms | 39.1 ms | 46.0 ms | 20.1 MiB | 26 |
| 2560 | 73.7 ms | 78.9 ms | 85.6 ms | 38.7 MiB | 14 |
| 5120 | 172 ms | 189 ms | 271 ms | 73.5 MiB | 6 |
| 10240 | 344 ms | 351 ms | 553 ms | 145.2 MiB | 3 |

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

**Measured: O(n)** (exponent 0.96, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 46.6 µs | 53.1 µs | 49.3 µs | 48.2 KiB | 21,472 |
| 40 | 73.0 µs | 87.2 µs | 229 µs | 92.6 KiB | 13,690 |
| 80 | 132 µs | 152 µs | 444 µs | 188.4 KiB | 7,550 |
| 160 | 267 µs | 303 µs | 921 µs | 393.8 KiB | 3,746 |
| 320 | 503 µs | 642 µs | 1.55 ms | 855.2 KiB | 1,988 |
| 640 | 1.12 ms | 1.28 ms | 3.40 ms | 1.9 MiB | 896 |
| 1280 | 4.93 ms | 5.39 ms | 7.80 ms | 4.4 MiB | 203 |
| 2560 | 6.69 ms | 7.05 ms | 10.1 ms | 7.3 MiB | 150 |
| 5120 | 10.8 ms | 11.6 ms | 16.0 ms | 13.2 MiB | 92 |
| 10240 | 20.9 ms | 21.6 ms | 28.8 ms | 24.6 MiB | 48 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 47.1 µs | 51.2 µs | 75.9 µs | 54.1 KiB | 21,219 |
| 40 | 86.3 µs | 94.2 µs | 325 µs | 107.0 KiB | 11,581 |
| 80 | 184 µs | 195 µs | 622 µs | 217.3 KiB | 5,436 |
| 160 | 357 µs | 415 µs | 1.21 ms | 451.7 KiB | 2,798 |
| 320 | 722 µs | 823 µs | 2.41 ms | 970.6 KiB | 1,384 |
| 640 | 1.60 ms | 1.70 ms | 5.88 ms | 2.2 MiB | 625 |
| 1280 | 6.23 ms | 6.43 ms | 13.1 ms | 4.9 MiB | 160 |
| 2560 | 8.98 ms | 9.14 ms | 19.8 ms | 8.3 MiB | 111 |
| 5120 | 16.2 ms | 16.9 ms | 37.3 ms | 15.1 MiB | 62 |
| 10240 | 31.6 ms | 32.2 ms | 73.9 ms | 28.1 MiB | 32 |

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

**Measured: O(n)** (exponent 0.96, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 41.2 µs | 46.0 µs | 43.8 µs | 47.0 KiB | 24,267 |
| 40 | 70.0 µs | 78.5 µs | 260 µs | 92.6 KiB | 14,289 |
| 80 | 133 µs | 154 µs | 460 µs | 188.4 KiB | 7,494 |
| 160 | 272 µs | 316 µs | 937 µs | 393.9 KiB | 3,680 |
| 320 | 527 µs | 663 µs | 1.66 ms | 856.1 KiB | 1,896 |
| 640 | 1.11 ms | 1.29 ms | 3.40 ms | 1.9 MiB | 898 |
| 1280 | 5.05 ms | 5.45 ms | 7.72 ms | 4.4 MiB | 198 |
| 2560 | 6.75 ms | 7.10 ms | 10.2 ms | 7.3 MiB | 148 |
| 5120 | 11.0 ms | 11.8 ms | 16.1 ms | 13.2 MiB | 91 |
| 10240 | 20.9 ms | 22.2 ms | 29.0 ms | 24.6 MiB | 48 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 48.3 µs | 52.5 µs | 51.1 µs | 54.2 KiB | 20,691 |
| 40 | 87.9 µs | 95.5 µs | 340 µs | 107.0 KiB | 11,376 |
| 80 | 178 µs | 195 µs | 626 µs | 217.3 KiB | 5,632 |
| 160 | 361 µs | 394 µs | 1.22 ms | 451.7 KiB | 2,771 |
| 320 | 700 µs | 806 µs | 2.33 ms | 968.8 KiB | 1,429 |
| 640 | 1.61 ms | 1.76 ms | 5.95 ms | 2.2 MiB | 623 |
| 1280 | 6.24 ms | 6.59 ms | 13.4 ms | 4.9 MiB | 160 |
| 2560 | 8.94 ms | 9.34 ms | 19.9 ms | 8.3 MiB | 112 |
| 5120 | 16.2 ms | 17.8 ms | 37.3 ms | 15.1 MiB | 62 |
| 10240 | 30.9 ms | 32.7 ms | 70.8 ms | 28.2 MiB | 32 |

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

**Measured: O(n log n)** (exponent 1.17, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 28.0 µs | 41.1 µs | 35.4 µs | 30.4 KiB | 35,731 |
| 40 | 43.8 µs | 47.0 µs | 135 µs | 54.9 KiB | 22,851 |
| 80 | 75.9 µs | 103 µs | 279 µs | 104.5 KiB | 13,182 |
| 160 | 144 µs | 193 µs | 486 µs | 204.7 KiB | 6,963 |
| 320 | 264 µs | 343 µs | 832 µs | 401.5 KiB | 3,784 |
| 640 | 310 µs | 585 µs | 991 µs | 599.5 KiB | 3,224 |
| 1280 | 1.19 ms | 1.26 ms | 3.79 ms | 1.3 MiB | 843 |
| 2560 | 2.21 ms | 2.35 ms | 5.49 ms | 2.7 MiB | 453 |
| 5120 | 4.42 ms | 4.56 ms | 8.93 ms | 5.5 MiB | 226 |
| 10240 | 9.23 ms | 9.36 ms | 16.2 ms | 10.8 MiB | 108 |

##### Varying `slowest`

How many of the slowest checks the summary lists.

**Expected: O(1).** Each listed check adds one table row, so cost rises with this value until it reaches the 640 checks held during the sweep, then stops: the list never outgrows the checks it ranks. Sorting all 640 costs the same throughout, which keeps the rise to about half.

**Measured: O(1)** (exponent -0.00, 10 sizes): ✅ matches.

| slowests | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 278 µs | 297 µs | 1.04 ms | 619.7 KiB | 3,600 |
| 40 | 261 µs | 277 µs | 829 µs | 617.6 KiB | 3,835 |
| 80 | 263 µs | 279 µs | 829 µs | 623.8 KiB | 3,809 |
| 160 | 293 µs | 317 µs | 1.04 ms | 666.7 KiB | 3,412 |
| 320 | 320 µs | 339 µs | 1.09 ms | 715.9 KiB | 3,124 |
| 640 | 365 µs | 385 µs | 1.12 ms | 828.2 KiB | 2,741 |
| 1280 | 363 µs | 391 µs | 1.12 ms | 828.2 KiB | 2,753 |
| 2560 | 360 µs | 377 µs | 1.12 ms | 828.2 KiB | 2,779 |
| 5120 | 357 µs | 387 µs | 1.11 ms | 828.2 KiB | 2,803 |
| 10240 | 363 µs | 400 µs | 1.12 ms | 828.1 KiB | 2,753 |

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

**Measured: O(n)** (exponent 1.04, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 196 µs | 205 µs | 692 µs | 45.6 KiB | 5,099 |
| 40 | 332 µs | 360 µs | 997 µs | 115.7 KiB | 3,014 |
| 80 | 696 µs | 735 µs | 1.73 ms | 178.6 KiB | 1,436 |
| 160 | 1.37 ms | 1.42 ms | 3.51 ms | 357.3 KiB | 732 |
| 320 | 2.38 ms | 2.52 ms | 4.73 ms | 712.3 KiB | 421 |
| 640 | 4.43 ms | 4.59 ms | 6.98 ms | 1.4 MiB | 226 |
| 1280 | 8.96 ms | 9.33 ms | 11.7 ms | 2.8 MiB | 112 |
| 2560 | 17.6 ms | 18.0 ms | 20.6 ms | 5.7 MiB | 57 |
| 5120 | 35.9 ms | 48.6 ms | 39.8 ms | 11.3 MiB | 28 |
| 10240 | 82.2 ms | 83.1 ms | 85.1 ms | 22.7 MiB | 12 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.07, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 2.02 ms | 2.16 ms | 4.43 ms | 599.8 KiB | 495 |
| 40 | 3.49 ms | 3.66 ms | 5.91 ms | 1.2 MiB | 287 |
| 80 | 6.82 ms | 7.05 ms | 9.32 ms | 2.3 MiB | 147 |
| 160 | 12.9 ms | 20.0 ms | 15.8 ms | 4.6 MiB | 78 |
| 320 | 26.0 ms | 27.0 ms | 29.7 ms | 9.3 MiB | 38 |
| 640 | 60.5 ms | 61.2 ms | 64.2 ms | 18.5 MiB | 17 |
| 1280 | 136 ms | 138 ms | 139 ms | 37.0 MiB | 7 |
| 2560 | 292 ms | 299 ms | 294 ms | 73.9 MiB | 3 |
| 5120 | 590 ms | 615 ms | 610 ms | 147.7 MiB | 2 |
| 10240 | 1.19 s | 1.22 s | 1.24 s | 295.3 MiB | 1 |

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

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 93.3 µs | 131 µs | 142 µs | 97.9 KiB | 10,718 |
| 40 | 130 µs | 164 µs | 431 µs | 178.9 KiB | 7,708 |
| 80 | 238 µs | 309 µs | 847 µs | 322.3 KiB | 4,198 |
| 160 | 433 µs | 477 µs | 1.36 ms | 637.8 KiB | 2,308 |
| 320 | 865 µs | 977 µs | 2.75 ms | 1.2 MiB | 1,156 |
| 640 | 1.51 ms | 1.70 ms | 3.46 ms | 2.5 MiB | 662 |
| 1280 | 2.83 ms | 3.16 ms | 4.53 ms | 4.9 MiB | 354 |
| 2560 | 5.52 ms | 5.81 ms | 7.90 ms | 9.9 MiB | 181 |
| 5120 | 11.5 ms | 22.4 ms | 14.5 ms | 19.8 MiB | 87 |
| 10240 | 24.2 ms | 26.5 ms | 28.8 ms | 39.6 MiB | 41 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.21, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 86.6 µs | 95.4 µs | 348 µs | 281.1 KiB | 11,546 |
| 40 | 154 µs | 172 µs | 529 µs | 539.5 KiB | 6,497 |
| 80 | 298 µs | 329 µs | 903 µs | 1.0 MiB | 3,355 |
| 160 | 588 µs | 672 µs | 1.52 ms | 2.1 MiB | 1,700 |
| 320 | 1.26 ms | 1.37 ms | 3.26 ms | 4.2 MiB | 795 |
| 640 | 2.38 ms | 2.52 ms | 4.53 ms | 8.3 MiB | 421 |
| 1280 | 4.67 ms | 5.72 ms | 7.20 ms | 16.7 MiB | 214 |
| 2560 | 8.95 ms | 9.27 ms | 12.2 ms | 33.3 MiB | 112 |
| 5120 | 26.7 ms | 28.1 ms | 31.7 ms | 52.0 MiB | 37 |
| 10240 | 65.8 ms | 66.0 ms | 78.2 ms | 103.7 MiB | 15 |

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

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 91.9 µs | 111 µs | 96.0 µs | 57.3 KiB | 10,878 |
| 40 | 158 µs | 192 µs | 162 µs | 113.3 KiB | 6,319 |
| 80 | 286 µs | 312 µs | 291 µs | 225.5 KiB | 3,492 |
| 160 | 527 µs | 560 µs | 1.87 ms | 450.0 KiB | 1,898 |
| 320 | 862 µs | 930 µs | 2.65 ms | 898.7 KiB | 1,160 |
| 640 | 1.52 ms | 1.60 ms | 3.39 ms | 1.8 MiB | 656 |
| 1280 | 2.86 ms | 2.95 ms | 4.24 ms | 3.5 MiB | 349 |
| 2560 | 5.80 ms | 6.10 ms | 6.20 ms | 6.9 MiB | 173 |
| 5120 | 12.0 ms | 12.5 ms | 12.4 ms | 13.8 MiB | 84 |
| 10240 | 24.5 ms | 24.9 ms | 24.9 ms | 27.7 MiB | 41 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 86.8 µs | 101 µs | 90.0 µs | 56.4 KiB | 11,521 |
| 40 | 153 µs | 169 µs | 157 µs | 111.7 KiB | 6,535 |
| 80 | 283 µs | 309 µs | 293 µs | 222.3 KiB | 3,534 |
| 160 | 547 µs | 566 µs | 2.21 ms | 443.6 KiB | 1,830 |
| 320 | 920 µs | 969 µs | 2.60 ms | 886.1 KiB | 1,087 |
| 640 | 1.67 ms | 1.74 ms | 3.64 ms | 1.7 MiB | 597 |
| 1280 | 3.25 ms | 3.41 ms | 5.71 ms | 3.5 MiB | 308 |
| 2560 | 5.98 ms | 7.32 ms | 8.32 ms | 6.9 MiB | 167 |
| 5120 | 12.7 ms | 13.1 ms | 17.1 ms | 13.8 MiB | 79 |
| 10240 | 26.7 ms | 27.0 ms | 33.1 ms | 27.7 MiB | 37 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 638 µs)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 280 µs | 280 µs | 44% |
| `run-policies` | 1 | 132 µs | 132 µs | 21% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 225 µs | 35% |

**At 10240 checks** (whole operation: 54.9 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 30.7 ms | 30.7 ms | 56% |
| `run-policies` | 1 | 20.9 ms | 20.9 ms | 38% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 3.26 ms | 5.9% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-23T15:23:15.510Z` → `2026-12-23T15:24:42.664Z` (87 s), ci: CI (run 51364442531)
- Machine: INTEL(R) XEON(R) PLATINUM 8573C, 4 logical core(s) (2 physical), 15982 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `32b06e305f46d264f2ad2210d42af7108f2a0830` on `dependabot/npm_and_yarn/postcss-selector-parser-7.2.1`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 checks: One check result entering evidence assembly and policy evaluation. 80 is a large real repository's contract; the ladder shows how both stages scale well beyond it.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

