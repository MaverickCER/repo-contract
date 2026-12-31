# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **444 µs** per operation. Against a bare-minimum baseline, that is **136% of the baseline**. Overall, it grows O(n) with workload size (measured exponent 0.82). At list prices that is on the order of **~$0.001 – $0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (10240 checks) |
| --- | --- | --- |
| Added latency per operation | 444 µs | 45.3 ms |
| Added latency, relative to baseline | 136% | 218% |
| Added CPU time per operation | 2.22 ms | 52.1 ms |
| Added memory per operation (heap delta) | 350.0 KiB | 45.9 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 2,254 ops/s | 22 ops/s |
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
| 20 | 101 µs | 319 µs | 212 µs | 209% | 234 µs | $0.00044 – $0.0026 |
| 40 | 172 µs | 479 µs | 304 µs | 177% | 1.44 ms | $0.00063 – $0.016 |
| 80 | 326 µs | 770 µs | 444 µs | 136% | 2.22 ms | $0.00092 – $0.025 |
| 160 | 610 µs | 1.36 ms | 755 µs | 124% | 733 µs | $0.0016 – $0.0082 |
| 320 | 916 µs | 2.56 ms | 1.62 ms | 176% | 1.62 ms | $0.0034 – $0.018 |
| 640 | 1.55 ms | 6.10 ms | 4.55 ms | 294% | 4.91 ms | $0.0095 – $0.055 |
| 1280 | 2.82 ms | 14.0 ms | 11.0 ms | 390% | 11.6 ms | $0.023 – $0.131 |
| 2560 | 5.47 ms | 20.9 ms | 15.4 ms | 281% | 16.4 ms | $0.032 – $0.184 |
| 5120 | 10.4 ms | 35.1 ms | 24.6 ms | 236% | 26.3 ms | $0.051 – $0.295 |
| 10240 | 20.8 ms | 66.3 ms | 45.3 ms | 218% | 52.1 ms | $0.094 – $0.586 |

**How the total grows:** O(n) (linear), exponent 0.82 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `buildEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 333 µs | 38.3 ms |
| `buildEvidence` (chatty-output) | check | O(n) | O(n) | ✅ matches | 2.87 ms | 395 ms |
| `runPolicies` (quiet-output) | check | O(n) | O(n) | ✅ matches | 164 µs | 31.6 ms |
| `runPolicies` (chatty-output) | check | O(n) | O(n) | ✅ matches | 229 µs | 41.8 ms |
| `runPolicies with an onVerdict hook` (quiet-output) | check | O(n) | O(n) | ✅ matches | 180 µs | 31.9 ms |
| `runPolicies with an onVerdict hook` (chatty-output) | check | O(n) | O(n) | ✅ matches | 225 µs | 43.6 ms |
| `renderMarkdownSummary` | check | O(n log n) | O(n log n) | ✅ matches | 206 µs | 64.0 ms |
| `renderMarkdownSummary` | slowest | O(1) | O(1) | ✅ matches | 1.10 ms | 1.14 ms |
| `serializeRun` (quiet-output) | check | O(n) | O(n) | ✅ matches | 750 µs | 87.3 ms |
| `serializeRun` (chatty-output) | check | O(n) | O(n) | ✅ matches | 7.30 ms | 1.22 s |
| `createRepoContractLogs saveEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 297 µs | 28.5 ms |
| `createRepoContractLogs saveEvidence` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 412 µs | 74.7 ms |
| `createRepoContractLogs insertVerdict` (quiet-output) | check | O(n) | O(n) | ✅ matches | 343 µs | 26.0 ms |
| `createRepoContractLogs insertVerdict` (chatty-output) | check | O(n) | O(n) | ✅ matches | 336 µs | 29.0 ms |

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
| 20 | 107 µs | 111 µs | 399 µs | 53.2 KiB | 9,323 |
| 40 | 188 µs | 220 µs | 628 µs | 104.6 KiB | 5,312 |
| 80 | 333 µs | 413 µs | 919 µs | 211.4 KiB | 3,005 |
| 160 | 629 µs | 675 µs | 1.53 ms | 438.0 KiB | 1,589 |
| 320 | 1.25 ms | 1.31 ms | 3.06 ms | 940.9 KiB | 803 |
| 640 | 2.25 ms | 2.40 ms | 4.09 ms | 2.1 MiB | 444 |
| 1280 | 8.38 ms | 8.46 ms | 10.5 ms | 4.7 MiB | 119 |
| 2560 | 12.5 ms | 13.1 ms | 15.1 ms | 8.0 MiB | 80 |
| 5120 | 21.8 ms | 21.9 ms | 24.7 ms | 14.6 MiB | 46 |
| 10240 | 38.3 ms | 39.6 ms | 43.8 ms | 27.8 MiB | 26 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.07, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 788 µs | 924 µs | 1.71 ms | 295.2 KiB | 1,269 |
| 40 | 1.59 ms | 1.66 ms | 3.56 ms | 587.0 KiB | 630 |
| 80 | 2.87 ms | 3.27 ms | 5.03 ms | 1.1 MiB | 348 |
| 160 | 5.40 ms | 5.64 ms | 7.96 ms | 2.3 MiB | 185 |
| 320 | 10.4 ms | 10.8 ms | 13.5 ms | 4.7 MiB | 96 |
| 640 | 20.5 ms | 20.6 ms | 24.7 ms | 9.8 MiB | 49 |
| 1280 | 44.8 ms | 45.0 ms | 51.9 ms | 20.1 MiB | 22 |
| 2560 | 85.2 ms | 89.7 ms | 97.6 ms | 38.7 MiB | 12 |
| 5120 | 199 ms | 203 ms | 318 ms | 73.5 MiB | 5 |
| 10240 | 395 ms | 396 ms | 627 ms | 145.5 MiB | 3 |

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

**Measured: O(n)** (exponent 1.02, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 59.4 µs | 63.8 µs | 61.4 µs | 50.7 KiB | 16,845 |
| 40 | 91.7 µs | 111 µs | 333 µs | 96.4 KiB | 10,907 |
| 80 | 164 µs | 209 µs | 538 µs | 194.7 KiB | 6,080 |
| 160 | 318 µs | 402 µs | 1.00 ms | 405.2 KiB | 3,145 |
| 320 | 613 µs | 799 µs | 1.64 ms | 876.1 KiB | 1,631 |
| 640 | 1.38 ms | 1.72 ms | 3.59 ms | 2.0 MiB | 725 |
| 1280 | 6.41 ms | 7.86 ms | 9.54 ms | 4.5 MiB | 156 |
| 2560 | 8.58 ms | 8.96 ms | 12.1 ms | 7.5 MiB | 117 |
| 5120 | 13.9 ms | 14.5 ms | 19.3 ms | 13.6 MiB | 72 |
| 10240 | 31.6 ms | 32.0 ms | 40.8 ms | 39.9 MiB | 32 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 63.5 µs | 72.2 µs | 116 µs | 56.7 KiB | 15,742 |
| 40 | 120 µs | 134 µs | 430 µs | 110.8 KiB | 8,338 |
| 80 | 229 µs | 275 µs | 781 µs | 223.7 KiB | 4,371 |
| 160 | 479 µs | 546 µs | 1.67 ms | 463.7 KiB | 2,088 |
| 320 | 1.05 ms | 1.15 ms | 3.91 ms | 997.1 KiB | 955 |
| 640 | 1.98 ms | 2.21 ms | 6.07 ms | 2.2 MiB | 505 |
| 1280 | 8.21 ms | 9.02 ms | 15.7 ms | 4.9 MiB | 122 |
| 2560 | 11.3 ms | 11.5 ms | 23.5 ms | 8.4 MiB | 89 |
| 5120 | 18.8 ms | 19.4 ms | 41.4 ms | 15.3 MiB | 53 |
| 10240 | 41.8 ms | 42.3 ms | 84.9 ms | 43.4 MiB | 24 |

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

**Measured: O(n)** (exponent 1.04, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 53.6 µs | 57.6 µs | 98.6 µs | 49.5 KiB | 18,655 |
| 40 | 88.1 µs | 105 µs | 303 µs | 96.3 KiB | 11,354 |
| 80 | 180 µs | 208 µs | 628 µs | 194.9 KiB | 5,547 |
| 160 | 325 µs | 442 µs | 1.03 ms | 405.5 KiB | 3,074 |
| 320 | 590 µs | 812 µs | 1.59 ms | 876.1 KiB | 1,696 |
| 640 | 1.32 ms | 1.74 ms | 3.50 ms | 2.0 MiB | 757 |
| 1280 | 6.31 ms | 6.71 ms | 9.28 ms | 4.5 MiB | 159 |
| 2560 | 8.66 ms | 9.20 ms | 12.4 ms | 7.5 MiB | 115 |
| 5120 | 14.6 ms | 15.1 ms | 20.6 ms | 13.6 MiB | 69 |
| 10240 | 31.9 ms | 36.6 ms | 41.3 ms | 39.8 MiB | 31 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 65.2 µs | 86.8 µs | 69.7 µs | 56.8 KiB | 15,331 |
| 40 | 111 µs | 135 µs | 382 µs | 110.8 KiB | 8,982 |
| 80 | 225 µs | 271 µs | 763 µs | 223.7 KiB | 4,446 |
| 160 | 491 µs | 557 µs | 1.72 ms | 463.8 KiB | 2,036 |
| 320 | 1.14 ms | 1.32 ms | 4.14 ms | 997.1 KiB | 874 |
| 640 | 2.17 ms | 2.53 ms | 6.71 ms | 2.2 MiB | 461 |
| 1280 | 8.19 ms | 8.56 ms | 15.8 ms | 4.9 MiB | 122 |
| 2560 | 11.3 ms | 11.9 ms | 23.6 ms | 8.4 MiB | 88 |
| 5120 | 19.3 ms | 19.8 ms | 42.1 ms | 15.4 MiB | 52 |
| 10240 | 43.6 ms | 43.8 ms | 86.7 ms | 43.4 MiB | 23 |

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

**Measured: O(n log n)** (exponent 1.30, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 73.8 µs | 99.2 µs | 92.6 µs | 46.6 KiB | 13,541 |
| 40 | 106 µs | 118 µs | 364 µs | 83.5 KiB | 9,463 |
| 80 | 206 µs | 249 µs | 684 µs | 159.7 KiB | 4,859 |
| 160 | 347 µs | 412 µs | 1.01 ms | 315.0 KiB | 2,883 |
| 320 | 642 µs | 832 µs | 1.64 ms | 619.1 KiB | 1,557 |
| 640 | 1.26 ms | 1.78 ms | 3.46 ms | 1.2 MiB | 792 |
| 1280 | 2.81 ms | 3.26 ms | 5.46 ms | 2.6 MiB | 356 |
| 2560 | 4.47 ms | 4.56 ms | 7.62 ms | 4.3 MiB | 224 |
| 5120 | 9.16 ms | 11.8 ms | 13.9 ms | 8.7 MiB | 109 |
| 10240 | 64.0 ms | 67.0 ms | 76.1 ms | 58.4 MiB | 16 |

#### Varying slowest

How many of the slowest checks the summary lists.

**Expected: O(1).** Each listed check adds one table row, so cost rises with this value until it reaches the 640 checks held during the sweep, then stops. The list never outgrows the checks it ranks. Sorting all 640 costs the same throughout, which keeps the rise to about half.

**Measured: O(1)** (exponent -0.02, 10 sizes): ✅ matches.

| slowests | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 975 µs | 1.13 ms | 2.37 ms | 1014.4 KiB | 1,026 |
| 40 | 1.11 ms | 1.23 ms | 3.54 ms | 1023.8 KiB | 905 |
| 80 | 1.10 ms | 1.23 ms | 3.47 ms | 1.1 MiB | 908 |
| 160 | 1.08 ms | 1.16 ms | 3.33 ms | 1.1 MiB | 928 |
| 320 | 1.12 ms | 1.26 ms | 3.26 ms | 1.1 MiB | 893 |
| 640 | 1.24 ms | 1.64 ms | 3.42 ms | 1.3 MiB | 808 |
| 1280 | 1.12 ms | 1.24 ms | 3.32 ms | 1.2 MiB | 894 |
| 2560 | 1.13 ms | 1.25 ms | 3.35 ms | 1.2 MiB | 886 |
| 5120 | 1.15 ms | 1.29 ms | 3.33 ms | 1.2 MiB | 872 |
| 10240 | 1.14 ms | 1.26 ms | 3.35 ms | 1.2 MiB | 879 |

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

**Measured: O(n)** (exponent 1.02, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 241 µs | 290 µs | 847 µs | 45.9 KiB | 4,150 |
| 40 | 413 µs | 444 µs | 1.32 ms | 90.3 KiB | 2,420 |
| 80 | 750 µs | 804 µs | 1.74 ms | 178.7 KiB | 1,333 |
| 160 | 1.48 ms | 1.56 ms | 3.44 ms | 357.5 KiB | 676 |
| 320 | 2.64 ms | 2.81 ms | 5.03 ms | 712.5 KiB | 379 |
| 640 | 5.08 ms | 5.25 ms | 7.78 ms | 1.4 MiB | 197 |
| 1280 | 9.95 ms | 11.6 ms | 12.9 ms | 2.8 MiB | 101 |
| 2560 | 19.5 ms | 19.8 ms | 22.6 ms | 5.7 MiB | 51 |
| 5120 | 39.4 ms | 39.8 ms | 42.7 ms | 11.3 MiB | 25 |
| 10240 | 87.3 ms | 88.7 ms | 90.2 ms | 22.7 MiB | 11 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.06, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 2.11 ms | 2.30 ms | 4.31 ms | 599.9 KiB | 473 |
| 40 | 3.81 ms | 4.06 ms | 6.16 ms | 1.2 MiB | 262 |
| 80 | 7.30 ms | 7.55 ms | 9.88 ms | 2.3 MiB | 137 |
| 160 | 14.4 ms | 14.6 ms | 17.2 ms | 4.6 MiB | 70 |
| 320 | 28.3 ms | 28.7 ms | 30.6 ms | 9.3 MiB | 35 |
| 640 | 63.2 ms | 64.6 ms | 65.6 ms | 18.5 MiB | 16 |
| 1280 | 141 ms | 142 ms | 142 ms | 37.0 MiB | 7 |
| 2560 | 296 ms | 296 ms | 296 ms | 73.9 MiB | 3 |
| 5120 | 606 ms | 623 ms | 628 ms | 147.7 MiB | 2 |
| 10240 | 1.22 s | 1.23 s | 1.26 s | 295.3 MiB | 1 |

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

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 136 µs | 184 µs | 477 µs | 101.9 KiB | 7,380 |
| 40 | 180 µs | 237 µs | 611 µs | 182.7 KiB | 5,566 |
| 80 | 297 µs | 390 µs | 870 µs | 332.4 KiB | 3,370 |
| 160 | 522 µs | 572 µs | 1.42 ms | 641.5 KiB | 1,916 |
| 320 | 1.01 ms | 1.10 ms | 2.82 ms | 1.2 MiB | 993 |
| 640 | 1.75 ms | 1.87 ms | 3.53 ms | 2.5 MiB | 573 |
| 1280 | 3.34 ms | 3.49 ms | 5.08 ms | 4.9 MiB | 300 |
| 2560 | 6.61 ms | 6.74 ms | 9.00 ms | 9.9 MiB | 151 |
| 5120 | 13.5 ms | 19.0 ms | 17.1 ms | 19.8 MiB | 74 |
| 10240 | 28.5 ms | 28.8 ms | 33.8 ms | 39.6 MiB | 35 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.21, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 114 µs | 121 µs | 407 µs | 281.1 KiB | 8,763 |
| 40 | 205 µs | 214 µs | 647 µs | 549.7 KiB | 4,873 |
| 80 | 412 µs | 431 µs | 1.31 ms | 1.1 MiB | 2,426 |
| 160 | 712 µs | 740 µs | 1.63 ms | 2.1 MiB | 1,405 |
| 320 | 1.42 ms | 1.54 ms | 3.33 ms | 4.2 MiB | 706 |
| 640 | 2.69 ms | 2.89 ms | 4.74 ms | 8.3 MiB | 372 |
| 1280 | 5.39 ms | 5.73 ms | 7.83 ms | 16.7 MiB | 186 |
| 2560 | 11.1 ms | 11.8 ms | 14.8 ms | 33.3 MiB | 90 |
| 5120 | 30.7 ms | 33.7 ms | 36.0 ms | 52.0 MiB | 33 |
| 10240 | 74.7 ms | 77.9 ms | 87.6 ms | 103.7 MiB | 13 |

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

**Measured: O(n)** (exponent 0.96, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 109 µs | 139 µs | 112 µs | 59.4 KiB | 9,216 |
| 40 | 186 µs | 216 µs | 189 µs | 116.9 KiB | 5,370 |
| 80 | 343 µs | 372 µs | 347 µs | 230.6 KiB | 2,919 |
| 160 | 601 µs | 645 µs | 2.35 ms | 459.4 KiB | 1,664 |
| 320 | 995 µs | 1.08 ms | 2.87 ms | 917.1 KiB | 1,005 |
| 640 | 1.80 ms | 2.03 ms | 3.74 ms | 1.8 MiB | 555 |
| 1280 | 3.36 ms | 3.47 ms | 5.37 ms | 3.6 MiB | 297 |
| 2560 | 6.45 ms | 7.12 ms | 7.43 ms | 6.9 MiB | 155 |
| 5120 | 12.5 ms | 12.6 ms | 12.8 ms | 13.8 MiB | 80 |
| 10240 | 26.0 ms | 26.8 ms | 26.5 ms | 27.7 MiB | 38 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 98.7 µs | 114 µs | 102 µs | 57.0 KiB | 10,135 |
| 40 | 178 µs | 194 µs | 182 µs | 112.3 KiB | 5,625 |
| 80 | 336 µs | 354 µs | 341 µs | 222.9 KiB | 2,977 |
| 160 | 604 µs | 648 µs | 2.25 ms | 444.2 KiB | 1,655 |
| 320 | 1.01 ms | 1.20 ms | 2.84 ms | 886.7 KiB | 986 |
| 640 | 1.82 ms | 1.97 ms | 3.77 ms | 1.7 MiB | 551 |
| 1280 | 3.45 ms | 3.52 ms | 6.04 ms | 3.5 MiB | 290 |
| 2560 | 6.49 ms | 6.58 ms | 8.54 ms | 6.9 MiB | 154 |
| 5120 | 13.4 ms | 14.2 ms | 17.6 ms | 13.8 MiB | 75 |
| 10240 | 29.0 ms | 30.1 ms | 35.5 ms | 27.7 MiB | 35 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 770 µs)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 333 µs | 333 µs | 43% |
| `run-policies` | 1 | 164 µs | 164 µs | 21% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 273 µs | 35% |

**At 10240 checks** (whole operation: 66.3 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 38.3 ms | 38.3 ms | 58% |
| `run-policies` | 1 | 31.6 ms | 31.6 ms | 48% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 0 | 0.0% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time. Override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-31T15:05:39.310Z` → `2026-12-31T15:07:10.371Z` (91 s), ci: CI (run 52984720426)
- Machine: Intel(R) Xeon(R) Platinum 8370C CPU @ 2.80GHz, 4 logical core(s) (2 physical), 15982 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `6891fc7cb47840c50810f534c5be9ca640f33d8e` on `feat/mutation-queue-lease`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 checks: One check result entering evidence assembly and policy evaluation. 80 is a large real repository's contract; the ladder shows how both stages scale well beyond it.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware. They also show how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

