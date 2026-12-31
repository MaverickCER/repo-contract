# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **393 µs** per operation. Against a bare-minimum baseline, that is **131% of the baseline**. Overall, it grows O(n) with workload size (measured exponent 0.84). At list prices that is on the order of **~$0.001 – $0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (10240 checks) |
| --- | --- | --- |
| Added latency per operation | 393 µs | 43.6 ms |
| Added latency, relative to baseline | 131% | 198% |
| Added CPU time per operation | 1.89 ms | 49.6 ms |
| Added memory per operation (heap delta) | 354.1 KiB | 44.7 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 2,544 ops/s | 23 ops/s |

## 1. End-to-end: the package's total impact

Shows what a contract run pays, after the checks have finished, for turning their raw results into structured evidence and a verdict. It is compared with the bare minimum of parsing each check's output and counting its findings. Neither side runs a process; this is pure CPU on data already in memory, paid once per contract run.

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
| 20 | 90.3 µs | 259 µs | 170 µs | 188% | 171 µs | $0.00035 – $0.0019 |
| 40 | 154 µs | 424 µs | 259 µs | 168% | 1.20 ms | $0.00054 – $0.013 |
| 80 | 300 µs | 691 µs | 393 µs | 131% | 1.89 ms | $0.00082 – $0.021 |
| 160 | 550 µs | 1.12 ms | 632 µs | 115% | 650 µs | $0.0013 – $0.0073 |
| 320 | 895 µs | 2.42 ms | 1.49 ms | 167% | 1.51 ms | $0.0031 – $0.017 |
| 640 | 1.59 ms | 5.80 ms | 4.22 ms | 265% | 4.18 ms | $0.0088 – $0.047 |
| 1280 | 2.95 ms | 12.7 ms | 9.75 ms | 330% | 10.2 ms | $0.020 – $0.115 |
| 2560 | 5.72 ms | 19.1 ms | 13.4 ms | 235% | 14.0 ms | $0.028 – $0.157 |
| 5120 | 11.3 ms | 32.9 ms | 21.6 ms | 192% | 22.9 ms | $0.045 – $0.257 |
| 10240 | 22.0 ms | 65.6 ms | 43.6 ms | 198% | 49.6 ms | $0.091 – $0.558 |

**How the total grows:** O(n) (linear), exponent 0.84 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `buildEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 310 µs | 36.7 ms |
| `buildEvidence` (chatty-output) | check | O(n) | O(n) | ✅ matches | 3.00 ms | 413 ms |
| `runPolicies` (quiet-output) | check | O(n) | O(n) | ✅ matches | 161 µs | 24.4 ms |
| `runPolicies` (chatty-output) | check | O(n) | O(n) | ✅ matches | 200 µs | 33.9 ms |
| `runPolicies with an onVerdict hook` (quiet-output) | check | O(n) | O(n) | ✅ matches | 152 µs | 24.2 ms |
| `runPolicies with an onVerdict hook` (chatty-output) | check | O(n) | O(n) | ✅ matches | 178 µs | 33.4 ms |
| `renderMarkdownSummary` | check | O(n log n) | O(n) | 🟡 close (neighbouring class) | 165 µs | 17.4 ms |
| `renderMarkdownSummary` | slowest | O(1) | O(1) | ✅ matches | 909 µs | 1.12 ms |
| `serializeRun` (quiet-output) | check | O(n) | O(n) | ✅ matches | 756 µs | 95.7 ms |
| `serializeRun` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 7.61 ms | 1.51 s |
| `createRepoContractLogs saveEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 269 µs | 25.8 ms |
| `createRepoContractLogs saveEvidence` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 305 µs | 56.2 ms |
| `createRepoContractLogs insertVerdict` (quiet-output) | check | O(n) | O(n) | ✅ matches | 351 µs | 25.7 ms |
| `createRepoContractLogs insertVerdict` (chatty-output) | check | O(n) | O(n) | ✅ matches | 346 µs | 27.5 ms |

### `buildEvidence`

**Why we benchmark it.** Every contract run assembles one evidence record from all its checks' results; it is the structured, shareable artifact the run produces.

**What poor performance would mean.** Slower contract runs after the tools have already finished, growing with the number of checks and with how much each prints. A super-linear regression would show first in repositories with chatty linters.

**Expected growth: O(n).** It processes each check's result once, parsing its configured output format and recording one evidence entry. So cost is proportional to the number of checks and the bytes of output they carry.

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

**Measured: O(n)** (exponent 0.96, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 92.5 µs | 98.2 µs | 291 µs | 52.9 KiB | 10,808 |
| 40 | 172 µs | 204 µs | 513 µs | 104.5 KiB | 5,805 |
| 80 | 310 µs | 331 µs | 763 µs | 211.3 KiB | 3,230 |
| 160 | 599 µs | 666 µs | 1.35 ms | 436.3 KiB | 1,669 |
| 320 | 1.17 ms | 1.25 ms | 2.71 ms | 938.9 KiB | 853 |
| 640 | 2.16 ms | 2.21 ms | 3.75 ms | 2.1 MiB | 464 |
| 1280 | 7.17 ms | 7.45 ms | 8.71 ms | 4.7 MiB | 139 |
| 2560 | 11.0 ms | 12.4 ms | 12.7 ms | 8.0 MiB | 91 |
| 5120 | 19.4 ms | 21.3 ms | 21.8 ms | 14.5 MiB | 52 |
| 10240 | 36.7 ms | 36.9 ms | 40.6 ms | 27.6 MiB | 27 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.06, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 801 µs | 819 µs | 1.56 ms | 294.9 KiB | 1,248 |
| 40 | 1.62 ms | 1.69 ms | 3.19 ms | 587.1 KiB | 618 |
| 80 | 3.00 ms | 3.50 ms | 4.69 ms | 1.1 MiB | 333 |
| 160 | 5.75 ms | 6.03 ms | 7.69 ms | 2.3 MiB | 174 |
| 320 | 11.3 ms | 13.1 ms | 13.6 ms | 4.7 MiB | 89 |
| 640 | 22.3 ms | 22.4 ms | 25.5 ms | 9.8 MiB | 45 |
| 1280 | 47.1 ms | 47.4 ms | 52.3 ms | 20.1 MiB | 21 |
| 2560 | 91.7 ms | 99.2 ms | 102 ms | 38.7 MiB | 11 |
| 5120 | 208 ms | 214 ms | 306 ms | 73.5 MiB | 5 |
| 10240 | 413 ms | 417 ms | 610 ms | 145.2 MiB | 2 |

### `runPolicies`

**Why we benchmark it.** It turns evidence into the verdict a contract run reports and exits with. It evaluates every check's policy, which is where a repository's own rules run.

**What poor performance would mean.** Slower verdicts in proportion to the number of checks, and a super-linear dependency lookup would make the largest contracts the slowest to judge.

**Expected growth: O(n).** Each check's policy runs once with a context built from its own result and its dependencies' evidence (looked up in a map). So cost is proportional to the number of checks.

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
| 20 | 53.9 µs | 66.4 µs | 55.9 µs | 48.3 KiB | 18,556 |
| 40 | 82.2 µs | 109 µs | 251 µs | 92.6 KiB | 12,161 |
| 80 | 161 µs | 204 µs | 494 µs | 188.6 KiB | 6,198 |
| 160 | 288 µs | 401 µs | 863 µs | 394.0 KiB | 3,476 |
| 320 | 547 µs | 745 µs | 1.45 ms | 856.1 KiB | 1,829 |
| 640 | 1.17 ms | 1.51 ms | 2.90 ms | 1.9 MiB | 851 |
| 1280 | 4.97 ms | 5.29 ms | 7.39 ms | 4.4 MiB | 201 |
| 2560 | 7.13 ms | 7.39 ms | 9.89 ms | 7.3 MiB | 140 |
| 5120 | 11.8 ms | 22.0 ms | 16.0 ms | 13.2 MiB | 84 |
| 10240 | 24.4 ms | 25.1 ms | 32.2 ms | 24.8 MiB | 41 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.04, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 55.1 µs | 60.5 µs | 204 µs | 54.2 KiB | 18,139 |
| 40 | 93.3 µs | 116 µs | 297 µs | 107.1 KiB | 10,722 |
| 80 | 200 µs | 234 µs | 605 µs | 215.8 KiB | 5,004 |
| 160 | 345 µs | 464 µs | 1.03 ms | 449.7 KiB | 2,902 |
| 320 | 695 µs | 914 µs | 1.98 ms | 970.6 KiB | 1,438 |
| 640 | 1.56 ms | 1.82 ms | 4.98 ms | 2.2 MiB | 639 |
| 1280 | 6.19 ms | 6.51 ms | 12.1 ms | 4.9 MiB | 162 |
| 2560 | 9.90 ms | 10.2 ms | 20.0 ms | 8.3 MiB | 101 |
| 5120 | 17.4 ms | 18.2 ms | 35.6 ms | 15.1 MiB | 58 |
| 10240 | 33.9 ms | 37.8 ms | 68.2 ms | 28.4 MiB | 29 |

### `runPolicies with an onVerdict hook`

**Why we benchmark it.** Every contract run that reports verdicts as they arrive (the CLI and any editor integration) passes this hook. Its cost must stay negligible next to the policies themselves.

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

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 45.4 µs | 51.7 µs | 173 µs | 47.0 KiB | 22,020 |
| 40 | 75.7 µs | 85.3 µs | 244 µs | 92.7 KiB | 13,211 |
| 80 | 152 µs | 200 µs | 482 µs | 188.6 KiB | 6,580 |
| 160 | 286 µs | 405 µs | 864 µs | 394.0 KiB | 3,497 |
| 320 | 548 µs | 746 µs | 1.45 ms | 841.3 KiB | 1,826 |
| 640 | 1.21 ms | 1.50 ms | 2.95 ms | 1.9 MiB | 827 |
| 1280 | 5.01 ms | 6.12 ms | 7.46 ms | 4.4 MiB | 200 |
| 2560 | 7.05 ms | 7.32 ms | 9.97 ms | 7.3 MiB | 142 |
| 5120 | 11.9 ms | 12.4 ms | 16.1 ms | 13.2 MiB | 84 |
| 10240 | 24.2 ms | 25.9 ms | 32.5 ms | 24.8 MiB | 41 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.03, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 52.7 µs | 60.3 µs | 202 µs | 54.2 KiB | 18,963 |
| 40 | 94.8 µs | 117 µs | 305 µs | 107.1 KiB | 10,552 |
| 80 | 178 µs | 230 µs | 577 µs | 217.4 KiB | 5,633 |
| 160 | 346 µs | 468 µs | 1.05 ms | 449.9 KiB | 2,894 |
| 320 | 688 µs | 908 µs | 1.99 ms | 970.6 KiB | 1,454 |
| 640 | 1.59 ms | 1.94 ms | 5.03 ms | 2.2 MiB | 628 |
| 1280 | 6.25 ms | 6.48 ms | 11.9 ms | 4.9 MiB | 160 |
| 2560 | 9.88 ms | 10.7 ms | 20.2 ms | 8.3 MiB | 101 |
| 5120 | 17.8 ms | 18.4 ms | 36.4 ms | 15.1 MiB | 56 |
| 10240 | 33.4 ms | 34.1 ms | 66.9 ms | 28.5 MiB | 30 |

### `renderMarkdownSummary`

**Why we benchmark it.** Every contract run that reports to a pull request or a job summary renders its verdict as Markdown once, from all of its checks.

**What poor performance would mean.** A slower report at the end of every run, growing with the number of checks and with the length of each failure's rationale.

**Expected growth: O(n log n).** Each check is counted and listed once, and the checks are sorted by duration to find the slowest. So cost grows a little faster than the number of checks.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| checks evaluated | swept | The tier axis: how many check results are turned into evidence and judged. |
| slowest | swept | How many of the slowest checks the summary lists. |
| outcomes | fixed at "every tenth check fails and every fifth warns" | Failures print their whole rationale in a fenced block, so more of them cost more. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which ends at the verdict.

**Measured: O(n)** (exponent 1.02, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 62.4 µs | 88.0 µs | 118 µs | 41.5 KiB | 16,021 |
| 40 | 83.9 µs | 98.8 µs | 252 µs | 76.3 KiB | 11,917 |
| 80 | 165 µs | 191 µs | 470 µs | 147.1 KiB | 6,051 |
| 160 | 302 µs | 453 µs | 830 µs | 289.8 KiB | 3,312 |
| 320 | 564 µs | 581 µs | 1.40 ms | 570.7 KiB | 1,772 |
| 640 | 1.01 ms | 1.70 ms | 1.89 ms | 1.1 MiB | 988 |
| 1280 | 2.07 ms | 2.17 ms | 4.09 ms | 2.0 MiB | 483 |
| 2560 | 3.98 ms | 4.05 ms | 6.50 ms | 4.1 MiB | 251 |
| 5120 | 8.18 ms | 8.36 ms | 12.0 ms | 8.2 MiB | 122 |
| 10240 | 17.4 ms | 17.6 ms | 23.9 ms | 16.0 MiB | 58 |

#### Varying `slowest`

How many of the slowest checks the summary lists.

**Expected: O(1).** Each listed check adds one table row, so cost rises with this value until it reaches the 640 checks held during the sweep, then stops. The list never outgrows the checks it ranks. Sorting all 640 costs the same throughout, which keeps the rise to about half.

**Measured: O(1)** (exponent 0.05, 10 sizes): ✅ matches.

| slowests | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 776 µs | 797 µs | 1.65 ms | 942.2 KiB | 1,288 |
| 40 | 785 µs | 799 µs | 1.66 ms | 948.8 KiB | 1,275 |
| 80 | 909 µs | 957 µs | 2.65 ms | 963.6 KiB | 1,100 |
| 160 | 797 µs | 855 µs | 1.69 ms | 987.9 KiB | 1,255 |
| 320 | 942 µs | 1.03 ms | 2.71 ms | 1.1 MiB | 1,062 |
| 640 | 949 µs | 1.21 ms | 1.84 ms | 1.2 MiB | 1,053 |
| 1280 | 1.12 ms | 1.21 ms | 2.88 ms | 1.1 MiB | 890 |
| 2560 | 1.14 ms | 1.30 ms | 2.88 ms | 1.1 MiB | 878 |
| 5120 | 1.13 ms | 1.28 ms | 2.90 ms | 1.1 MiB | 887 |
| 10240 | 1.12 ms | 1.23 ms | 2.89 ms | 1.1 MiB | 890 |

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

**Measured: O(n)** (exponent 1.05, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 231 µs | 250 µs | 609 µs | 45.6 KiB | 4,322 |
| 40 | 386 µs | 415 µs | 890 µs | 115.7 KiB | 2,593 |
| 80 | 756 µs | 780 µs | 1.55 ms | 178.6 KiB | 1,322 |
| 160 | 1.48 ms | 1.54 ms | 3.06 ms | 357.3 KiB | 678 |
| 320 | 2.68 ms | 2.81 ms | 4.58 ms | 712.3 KiB | 373 |
| 640 | 5.04 ms | 5.19 ms | 7.04 ms | 1.4 MiB | 198 |
| 1280 | 10.2 ms | 10.5 ms | 12.4 ms | 2.8 MiB | 98 |
| 2560 | 20.4 ms | 20.7 ms | 22.2 ms | 5.7 MiB | 49 |
| 5120 | 41.3 ms | 41.7 ms | 41.7 ms | 11.3 MiB | 24 |
| 10240 | 95.7 ms | 97.3 ms | 96.1 ms | 22.7 MiB | 10 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.11, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 2.20 ms | 2.35 ms | 4.04 ms | 599.8 KiB | 454 |
| 40 | 3.98 ms | 4.11 ms | 5.89 ms | 1.2 MiB | 251 |
| 80 | 7.61 ms | 7.73 ms | 9.63 ms | 2.3 MiB | 131 |
| 160 | 14.8 ms | 16.1 ms | 16.5 ms | 4.6 MiB | 68 |
| 320 | 29.7 ms | 32.9 ms | 30.1 ms | 9.3 MiB | 34 |
| 640 | 67.4 ms | 67.9 ms | 67.8 ms | 18.5 MiB | 15 |
| 1280 | 169 ms | 170 ms | 170 ms | 37.0 MiB | 6 |
| 2560 | 359 ms | 367 ms | 360 ms | 73.9 MiB | 3 |
| 5120 | 735 ms | 771 ms | 754 ms | 147.7 MiB | 1 |
| 10240 | 1.51 s | 1.51 s | 1.54 s | 295.3 MiB | 1 |

### `createRepoContractLogs saveEvidence`

**Why we benchmark it.** Runs once per check in every contract run that keeps logs (the default), so its cost is paid by every developer and every CI job.

**What poor performance would mean.** Keeping logs would slow every run in proportion to how much the tools print. A pre-push hook that feels slower is a hook people skip.

**Expected growth: O(n).** Each check's evidence is rendered once and handed to one write, in order. So the cost is proportional to the number of checks and the text they printed.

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

**Measured: O(n)** (exponent 0.98, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 98.8 µs | 125 µs | 339 µs | 98.0 KiB | 10,122 |
| 40 | 152 µs | 214 µs | 439 µs | 178.9 KiB | 6,598 |
| 80 | 269 µs | 401 µs | 751 µs | 322.3 KiB | 3,711 |
| 160 | 459 µs | 475 µs | 949 µs | 637.8 KiB | 2,179 |
| 320 | 859 µs | 938 µs | 1.62 ms | 1.2 MiB | 1,164 |
| 640 | 1.74 ms | 1.84 ms | 3.27 ms | 2.5 MiB | 575 |
| 1280 | 3.21 ms | 3.33 ms | 4.43 ms | 4.9 MiB | 312 |
| 2560 | 6.41 ms | 6.56 ms | 8.28 ms | 9.9 MiB | 156 |
| 5120 | 12.9 ms | 13.3 ms | 15.2 ms | 19.8 MiB | 77 |
| 10240 | 25.8 ms | 27.7 ms | 29.7 ms | 39.6 MiB | 39 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.16, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 85.6 µs | 93.4 µs | 269 µs | 281.2 KiB | 11,689 |
| 40 | 157 µs | 174 µs | 450 µs | 539.6 KiB | 6,362 |
| 80 | 305 µs | 342 µs | 795 µs | 1.0 MiB | 3,282 |
| 160 | 591 µs | 612 µs | 1.34 ms | 2.1 MiB | 1,691 |
| 320 | 1.24 ms | 1.38 ms | 2.79 ms | 4.2 MiB | 805 |
| 640 | 2.33 ms | 3.00 ms | 3.98 ms | 8.3 MiB | 430 |
| 1280 | 4.59 ms | 4.77 ms | 6.45 ms | 16.7 MiB | 218 |
| 2560 | 9.23 ms | 9.50 ms | 11.5 ms | 33.3 MiB | 108 |
| 5120 | 24.0 ms | 24.6 ms | 27.2 ms | 52.0 MiB | 42 |
| 10240 | 56.2 ms | 57.5 ms | 65.1 ms | 103.7 MiB | 18 |

### `createRepoContractLogs insertVerdict`

**Why we benchmark it.** Runs once per check at the end of every contract run that keeps logs, rewriting the file each one already has.

**What poor performance would mean.** The end of every run would wait on rewriting every log, in proportion to how much each tool printed.

**Expected growth: O(n).** Each log is read once and written once with the verdict on top. So the cost is proportional to the number of checks and the text each holds.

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

**Measured: O(n)** (exponent 0.98, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 104 µs | 122 µs | 107 µs | 57.4 KiB | 9,645 |
| 40 | 185 µs | 205 µs | 189 µs | 113.5 KiB | 5,394 |
| 80 | 351 µs | 371 µs | 354 µs | 225.7 KiB | 2,853 |
| 160 | 594 µs | 624 µs | 2.04 ms | 450.0 KiB | 1,683 |
| 320 | 970 µs | 1.14 ms | 2.41 ms | 898.9 KiB | 1,031 |
| 640 | 1.75 ms | 1.78 ms | 3.20 ms | 1.8 MiB | 573 |
| 1280 | 3.25 ms | 3.42 ms | 4.43 ms | 3.5 MiB | 308 |
| 2560 | 6.28 ms | 6.60 ms | 6.62 ms | 6.9 MiB | 159 |
| 5120 | 13.0 ms | 13.4 ms | 13.0 ms | 13.8 MiB | 77 |
| 10240 | 25.7 ms | 26.1 ms | 26.1 ms | 27.7 MiB | 39 |

#### Variant `chatty-output`

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 94.4 µs | 113 µs | 98.0 µs | 56.5 KiB | 10,598 |
| 40 | 174 µs | 192 µs | 177 µs | 111.8 KiB | 5,762 |
| 80 | 346 µs | 375 µs | 738 µs | 222.5 KiB | 2,886 |
| 160 | 555 µs | 577 µs | 1.84 ms | 443.7 KiB | 1,803 |
| 320 | 945 µs | 980 µs | 2.20 ms | 886.2 KiB | 1,058 |
| 640 | 1.75 ms | 1.77 ms | 3.29 ms | 1.7 MiB | 571 |
| 1280 | 3.46 ms | 3.49 ms | 5.29 ms | 3.5 MiB | 289 |
| 2560 | 6.53 ms | 6.76 ms | 7.79 ms | 6.9 MiB | 153 |
| 5120 | 13.2 ms | 13.7 ms | 15.8 ms | 13.8 MiB | 76 |
| 10240 | 27.5 ms | 28.2 ms | 31.9 ms | 27.7 MiB | 36 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 691 µs)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 310 µs | 310 µs | 45% |
| `run-policies` | 1 | 161 µs | 161 µs | 23% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 220 µs | 32% |

**At 10240 checks** (whole operation: 65.6 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 36.7 ms | 36.7 ms | 56% |
| `run-policies` | 1 | 24.4 ms | 24.4 ms | 37% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 4.44 ms | 6.8% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time. Override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-23T15:50:19.998Z` → `2026-12-23T15:51:52.766Z` (93 s), ci: CI (run 51369999755)
- Machine: AMD EPYC 7763 64-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `bc46f7ff5ebe1f1e72b82f63ad7cd8cf3a2abf75` on `feat/mutation-queue-lease`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 checks: One check result entering evidence assembly and policy evaluation. 80 is a large real repository's contract; the ladder shows how both stages scale well beyond it.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware. They also show how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

