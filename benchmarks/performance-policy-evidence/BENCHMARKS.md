# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **323 µs** per operation. Against a bare-minimum baseline, that is **190% of the baseline**. Overall, it grows O(n) with workload size (measured exponent 0.87). At list prices that is on the order of **~$0.001 – $0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (10240 checks) |
| --- | --- | --- |
| Added latency per operation | 323 µs | 34.0 ms |
| Added latency, relative to baseline | 190% | 251% |
| Added CPU time per operation | 1.81 ms | 37.9 ms |
| Added memory per operation (heap delta) | 367.7 KiB | 45.6 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 3,097 ops/s | 29 ops/s |
| Shipped code parsed at every cold start (gzip) | 46.0 KiB | 46.0 KiB |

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
| 20 | 58.0 µs | 184 µs | 126 µs | 218% | 127 µs | $0.00026 – $0.0014 |
| 40 | 94.4 µs | 291 µs | 197 µs | 208% | 201 µs | $0.00041 – $0.0023 |
| 80 | 170 µs | 508 µs | 323 µs | 190% | 1.81 ms | $0.00067 – $0.020 |
| 160 | 333 µs | 867 µs | 532 µs | 160% | 2.17 ms | $0.0011 – $0.024 |
| 320 | 598 µs | 1.66 ms | 1.07 ms | 178% | 1.09 ms | $0.0022 – $0.012 |
| 640 | 1.02 ms | 3.93 ms | 2.90 ms | 284% | 3.09 ms | $0.006 – $0.035 |
| 1280 | 1.80 ms | 8.54 ms | 6.75 ms | 375% | 7.07 ms | $0.014 – $0.079 |
| 2560 | 3.39 ms | 13.8 ms | 10.4 ms | 306% | 11.0 ms | $0.022 – $0.124 |
| 5120 | 6.71 ms | 24.8 ms | 18.2 ms | 271% | 18.2 ms | $0.038 – $0.204 |
| 10240 | 13.6 ms | 47.6 ms | 34.0 ms | 251% | 37.9 ms | $0.071 – $0.427 |

**How the total grows:** O(n) (linear), exponent 0.87 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `buildEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 197 µs | 25.0 ms |
| `buildEvidence` (chatty-output) | check | O(n) | O(n) | ✅ matches | 1.91 ms | 290 ms |
| `runPolicies` (quiet-output) | check | O(n) | O(n) | ✅ matches | 94.9 µs | 22.6 ms |
| `runPolicies` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 134 µs | 36.0 ms |
| `runPolicies with an onVerdict hook` (quiet-output) | check | O(n) | O(n) | ✅ matches | 96.2 µs | 22.7 ms |
| `runPolicies with an onVerdict hook` (chatty-output) | check | O(n) | O(n) | ✅ matches | 137 µs | 36.3 ms |
| `renderMarkdownSummary` | check | O(n log n) | O(n log n) | ✅ matches | 110 µs | 42.1 ms |
| `renderMarkdownSummary` | slowest | O(1) | O(1) | ✅ matches | 555 µs | 701 µs |
| `serializeRun` (quiet-output) | check | O(n) | O(n) | ✅ matches | 572 µs | 73.1 ms |
| `serializeRun` (chatty-output) | check | O(n) | O(n) | ✅ matches | 5.76 ms | 1.03 s |
| `createRepoContractLogs saveEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 203 µs | 19.9 ms |
| `createRepoContractLogs saveEvidence` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 240 µs | 68.1 ms |
| `createRepoContractLogs insertVerdict` (quiet-output) | check | O(n) | O(n) | ✅ matches | 225 µs | 20.3 ms |
| `createRepoContractLogs insertVerdict` (chatty-output) | check | O(n) | O(n) | ✅ matches | 210 µs | 22.1 ms |

### buildEvidence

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

#### Variant quiet-output

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 0.96, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 61.9 µs | 66.8 µs | 237 µs | 53.1 KiB | 16,153 |
| 40 | 109 µs | 114 µs | 368 µs | 104.4 KiB | 9,172 |
| 80 | 197 µs | 222 µs | 599 µs | 211.2 KiB | 5,080 |
| 160 | 398 µs | 423 µs | 1.17 ms | 438.0 KiB | 2,512 |
| 320 | 704 µs | 751 µs | 1.54 ms | 940.1 KiB | 1,421 |
| 640 | 1.42 ms | 1.54 ms | 3.12 ms | 2.1 MiB | 703 |
| 1280 | 5.11 ms | 5.27 ms | 6.80 ms | 4.7 MiB | 196 |
| 2560 | 7.58 ms | 7.74 ms | 9.59 ms | 8.0 MiB | 132 |
| 5120 | 13.0 ms | 13.6 ms | 15.9 ms | 14.6 MiB | 77 |
| 10240 | 25.0 ms | 25.8 ms | 28.3 ms | 27.8 MiB | 40 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.08, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 541 µs | 576 µs | 1.39 ms | 295.2 KiB | 1,850 |
| 40 | 1.08 ms | 1.12 ms | 2.84 ms | 587.0 KiB | 924 |
| 80 | 1.91 ms | 2.16 ms | 3.84 ms | 1.1 MiB | 524 |
| 160 | 3.58 ms | 4.18 ms | 5.88 ms | 2.3 MiB | 279 |
| 320 | 7.22 ms | 7.92 ms | 9.93 ms | 4.7 MiB | 138 |
| 640 | 14.1 ms | 16.3 ms | 18.2 ms | 9.8 MiB | 71 |
| 1280 | 34.0 ms | 34.6 ms | 41.6 ms | 20.1 MiB | 29 |
| 2560 | 62.5 ms | 63.1 ms | 76.9 ms | 38.7 MiB | 16 |
| 5120 | 147 ms | 149 ms | 236 ms | 73.5 MiB | 7 |
| 10240 | 290 ms | 292 ms | 471 ms | 145.4 MiB | 3 |

### runPolicies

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

#### Variant quiet-output

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 1.05, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 36.9 µs | 43.4 µs | 38.8 µs | 50.8 KiB | 27,073 |
| 40 | 56.9 µs | 67.7 µs | 118 µs | 96.3 KiB | 17,583 |
| 80 | 94.9 µs | 109 µs | 313 µs | 194.5 KiB | 10,533 |
| 160 | 182 µs | 218 µs | 542 µs | 400.6 KiB | 5,506 |
| 320 | 358 µs | 464 µs | 961 µs | 865.8 KiB | 2,791 |
| 640 | 892 µs | 993 µs | 2.85 ms | 2.0 MiB | 1,122 |
| 1280 | 3.93 ms | 4.08 ms | 6.37 ms | 4.5 MiB | 254 |
| 2560 | 5.37 ms | 5.63 ms | 8.14 ms | 7.5 MiB | 186 |
| 5120 | 8.76 ms | 9.83 ms | 12.6 ms | 13.6 MiB | 114 |
| 10240 | 22.6 ms | 25.5 ms | 30.7 ms | 40.0 MiB | 44 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.10, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 35.8 µs | 44.2 µs | 62.6 µs | 56.6 KiB | 27,899 |
| 40 | 67.3 µs | 73.4 µs | 250 µs | 110.7 KiB | 14,859 |
| 80 | 134 µs | 148 µs | 458 µs | 223.4 KiB | 7,468 |
| 160 | 305 µs | 331 µs | 1.05 ms | 462.6 KiB | 3,281 |
| 320 | 603 µs | 658 µs | 1.98 ms | 980.3 KiB | 1,659 |
| 640 | 1.38 ms | 1.44 ms | 5.04 ms | 2.2 MiB | 724 |
| 1280 | 4.97 ms | 5.19 ms | 11.1 ms | 4.9 MiB | 201 |
| 2560 | 7.63 ms | 8.66 ms | 17.4 ms | 8.4 MiB | 131 |
| 5120 | 15.0 ms | 15.7 ms | 35.1 ms | 15.3 MiB | 67 |
| 10240 | 36.0 ms | 36.5 ms | 78.6 ms | 43.4 MiB | 28 |

### runPolicies with an onVerdict hook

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

#### Variant quiet-output

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 1.08, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 30.8 µs | 35.9 µs | 32.4 µs | 49.4 KiB | 32,491 |
| 40 | 52.0 µs | 59.0 µs | 181 µs | 96.2 KiB | 19,235 |
| 80 | 96.2 µs | 111 µs | 304 µs | 194.5 KiB | 10,390 |
| 160 | 197 µs | 237 µs | 625 µs | 404.9 KiB | 5,088 |
| 320 | 380 µs | 502 µs | 1.02 ms | 862.2 KiB | 2,635 |
| 640 | 815 µs | 917 µs | 2.12 ms | 1.9 MiB | 1,227 |
| 1280 | 3.93 ms | 4.24 ms | 6.39 ms | 4.5 MiB | 255 |
| 2560 | 5.54 ms | 5.80 ms | 8.46 ms | 7.5 MiB | 181 |
| 5120 | 9.05 ms | 10.4 ms | 13.5 ms | 13.6 MiB | 110 |
| 10240 | 22.7 ms | 25.9 ms | 31.0 ms | 40.0 MiB | 44 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.08, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 36.1 µs | 44.8 µs | 65.5 µs | 56.6 KiB | 27,694 |
| 40 | 66.8 µs | 73.5 µs | 243 µs | 110.7 KiB | 14,962 |
| 80 | 137 µs | 153 µs | 466 µs | 223.5 KiB | 7,295 |
| 160 | 312 µs | 340 µs | 1.02 ms | 462.7 KiB | 3,200 |
| 320 | 609 µs | 676 µs | 2.03 ms | 991.3 KiB | 1,642 |
| 640 | 1.51 ms | 1.69 ms | 5.49 ms | 2.2 MiB | 662 |
| 1280 | 5.15 ms | 5.52 ms | 11.6 ms | 4.9 MiB | 194 |
| 2560 | 7.39 ms | 8.05 ms | 16.8 ms | 8.4 MiB | 135 |
| 5120 | 16.4 ms | 17.8 ms | 39.6 ms | 15.3 MiB | 61 |
| 10240 | 36.3 ms | 36.9 ms | 79.4 ms | 43.5 MiB | 28 |

### renderMarkdownSummary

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

**Measured: O(n log n)** (exponent 1.37, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 44.4 µs | 61.4 µs | 47.4 µs | 46.6 KiB | 22,529 |
| 40 | 62.3 µs | 68.8 µs | 223 µs | 83.4 KiB | 16,049 |
| 80 | 110 µs | 152 µs | 357 µs | 159.3 KiB | 9,112 |
| 160 | 209 µs | 246 µs | 649 µs | 314.6 KiB | 4,792 |
| 320 | 392 µs | 503 µs | 1.06 ms | 618.5 KiB | 2,553 |
| 640 | 715 µs | 845 µs | 1.79 ms | 1.2 MiB | 1,398 |
| 1280 | 1.62 ms | 1.72 ms | 3.95 ms | 2.1 MiB | 618 |
| 2560 | 3.09 ms | 3.28 ms | 6.01 ms | 4.3 MiB | 323 |
| 5120 | 6.09 ms | 6.58 ms | 10.3 ms | 8.7 MiB | 164 |
| 10240 | 42.1 ms | 44.8 ms | 52.6 ms | 58.4 MiB | 24 |

#### Varying slowest

How many of the slowest checks the summary lists.

**Expected: O(1).** Each listed check adds one table row, so cost rises with this value until it reaches the 640 checks held during the sweep, then stops. The list never outgrows the checks it ranks. Sorting all 640 costs the same throughout, which keeps the rise to about half.

**Measured: O(1)** (exponent 0.04, 10 sizes): ✅ matches.

| slowests | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 580 µs | 638 µs | 1.70 ms | 1014.4 KiB | 1,725 |
| 40 | 557 µs | 631 µs | 1.67 ms | 1022.7 KiB | 1,794 |
| 80 | 555 µs | 633 µs | 1.66 ms | 1.0 MiB | 1,803 |
| 160 | 631 µs | 663 µs | 1.77 ms | 1.1 MiB | 1,585 |
| 320 | 610 µs | 729 µs | 1.73 ms | 1.1 MiB | 1,640 |
| 640 | 627 µs | 701 µs | 1.75 ms | 1.2 MiB | 1,595 |
| 1280 | 670 µs | 819 µs | 1.87 ms | 1.2 MiB | 1,493 |
| 2560 | 755 µs | 897 µs | 2.05 ms | 1.2 MiB | 1,325 |
| 5120 | 715 µs | 861 µs | 2.01 ms | 1.2 MiB | 1,398 |
| 10240 | 701 µs | 776 µs | 1.94 ms | 1.2 MiB | 1,426 |

### serializeRun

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

#### Variant quiet-output

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 1.07, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 155 µs | 166 µs | 523 µs | 45.5 KiB | 6,464 |
| 40 | 281 µs | 300 µs | 899 µs | 115.5 KiB | 3,559 |
| 80 | 572 µs | 603 µs | 1.54 ms | 178.6 KiB | 1,748 |
| 160 | 1.12 ms | 1.18 ms | 3.06 ms | 357.3 KiB | 891 |
| 320 | 1.98 ms | 2.10 ms | 4.21 ms | 712.4 KiB | 504 |
| 640 | 3.74 ms | 3.98 ms | 6.08 ms | 1.4 MiB | 267 |
| 1280 | 7.52 ms | 7.94 ms | 10.0 ms | 2.8 MiB | 133 |
| 2560 | 15.2 ms | 15.9 ms | 18.2 ms | 5.7 MiB | 66 |
| 5120 | 32.1 ms | 32.2 ms | 35.1 ms | 11.3 MiB | 31 |
| 10240 | 73.1 ms | 74.0 ms | 78.3 ms | 22.7 MiB | 14 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.04, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.74 ms | 1.84 ms | 3.94 ms | 599.9 KiB | 573 |
| 40 | 3.05 ms | 3.13 ms | 5.30 ms | 1.2 MiB | 328 |
| 80 | 5.76 ms | 5.84 ms | 8.20 ms | 2.3 MiB | 174 |
| 160 | 11.3 ms | 11.6 ms | 14.1 ms | 4.6 MiB | 88 |
| 320 | 23.6 ms | 24.8 ms | 26.7 ms | 9.3 MiB | 42 |
| 640 | 57.8 ms | 58.6 ms | 62.2 ms | 18.5 MiB | 17 |
| 1280 | 110 ms | 122 ms | 117 ms | 37.0 MiB | 9 |
| 2560 | 229 ms | 231 ms | 233 ms | 73.9 MiB | 4 |
| 5120 | 468 ms | 470 ms | 487 ms | 147.7 MiB | 2 |
| 10240 | 1.03 s | 1.07 s | 1.07 s | 295.3 MiB | 1 |

### createRepoContractLogs saveEvidence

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

#### Variant quiet-output

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 1.02, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 84.5 µs | 125 µs | 88.8 µs | 101.9 KiB | 11,839 |
| 40 | 111 µs | 137 µs | 370 µs | 182.7 KiB | 8,984 |
| 80 | 203 µs | 247 µs | 633 µs | 325.8 KiB | 4,931 |
| 160 | 356 µs | 399 µs | 950 µs | 641.4 KiB | 2,809 |
| 320 | 669 µs | 712 µs | 1.58 ms | 1.2 MiB | 1,494 |
| 640 | 1.20 ms | 1.38 ms | 2.89 ms | 2.5 MiB | 833 |
| 1280 | 2.16 ms | 2.34 ms | 3.78 ms | 4.9 MiB | 464 |
| 2560 | 4.17 ms | 4.51 ms | 6.04 ms | 9.9 MiB | 240 |
| 5120 | 9.42 ms | 16.3 ms | 12.1 ms | 19.8 MiB | 106 |
| 10240 | 19.9 ms | 20.4 ms | 24.1 ms | 39.6 MiB | 50 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.25, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 71.5 µs | 85.4 µs | 293 µs | 281.2 KiB | 13,986 |
| 40 | 129 µs | 145 µs | 398 µs | 549.8 KiB | 7,768 |
| 80 | 240 µs | 280 µs | 636 µs | 1.1 MiB | 4,166 |
| 160 | 522 µs | 566 µs | 1.34 ms | 2.1 MiB | 1,915 |
| 320 | 1.15 ms | 1.22 ms | 2.90 ms | 4.2 MiB | 871 |
| 640 | 2.21 ms | 2.38 ms | 4.09 ms | 8.3 MiB | 453 |
| 1280 | 4.34 ms | 4.54 ms | 6.51 ms | 16.7 MiB | 231 |
| 2560 | 8.68 ms | 9.29 ms | 11.7 ms | 33.3 MiB | 115 |
| 5120 | 26.6 ms | 27.7 ms | 31.6 ms | 52.0 MiB | 38 |
| 10240 | 68.1 ms | 68.9 ms | 79.9 ms | 103.7 MiB | 15 |

### createRepoContractLogs insertVerdict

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

#### Variant quiet-output

Each check printed about 500 bytes of JSON.

**Measured: O(n)** (exponent 1.05, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 77.5 µs | 105 µs | 82.0 µs | 59.2 KiB | 12,903 |
| 40 | 128 µs | 181 µs | 133 µs | 116.7 KiB | 7,798 |
| 80 | 225 µs | 258 µs | 229 µs | 231.7 KiB | 4,454 |
| 160 | 389 µs | 446 µs | 403 µs | 461.7 KiB | 2,572 |
| 320 | 668 µs | 714 µs | 2.23 ms | 921.8 KiB | 1,497 |
| 640 | 1.14 ms | 1.21 ms | 2.71 ms | 1.8 MiB | 878 |
| 1280 | 2.24 ms | 2.39 ms | 3.57 ms | 3.6 MiB | 446 |
| 2560 | 4.67 ms | 4.72 ms | 5.05 ms | 6.9 MiB | 214 |
| 5120 | 10.2 ms | 10.3 ms | 10.3 ms | 13.8 MiB | 98 |
| 10240 | 20.3 ms | 22.5 ms | 20.9 ms | 27.7 MiB | 49 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 65.9 µs | 81.9 µs | 69.0 µs | 57.0 KiB | 15,182 |
| 40 | 114 µs | 131 µs | 118 µs | 112.3 KiB | 8,758 |
| 80 | 210 µs | 226 µs | 214 µs | 222.9 KiB | 4,755 |
| 160 | 418 µs | 445 µs | 1.32 ms | 444.2 KiB | 2,394 |
| 320 | 742 µs | 788 µs | 2.21 ms | 886.7 KiB | 1,348 |
| 640 | 1.38 ms | 1.39 ms | 3.03 ms | 1.7 MiB | 726 |
| 1280 | 2.74 ms | 2.83 ms | 5.18 ms | 3.5 MiB | 364 |
| 2560 | 4.90 ms | 4.95 ms | 6.37 ms | 6.9 MiB | 204 |
| 5120 | 10.8 ms | 11.5 ms | 15.2 ms | 13.8 MiB | 92 |
| 10240 | 22.1 ms | 24.5 ms | 28.7 ms | 27.7 MiB | 45 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 508 µs)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 197 µs | 197 µs | 39% |
| `run-policies` | 1 | 94.9 µs | 94.9 µs | 19% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 216 µs | 43% |

**At 10240 checks** (whole operation: 47.6 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 25.0 ms | 25.0 ms | 53% |
| `run-policies` | 1 | 22.6 ms | 22.6 ms | 47% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 0 | 0.0% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time. Override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-31T19:45:41.508Z` → `2026-12-31T19:46:58.154Z` (77 s), ci: CI (run 53026047098)
- Machine: Intel(R) Xeon(R) 6973P-C, 4 logical core(s) (2 physical), 15982 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `23ee86f551440fb7d25131ffb32edba01e05fda3` on `feat/mutation-queue-lease`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 checks: One check result entering evidence assembly and policy evaluation. 80 is a large real repository's contract; the ladder shows how both stages scale well beyond it.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware. They also show how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

