# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **80 checks** per operation, routing the work through `repo-contract` adds **450 µs** per operation. Against a bare-minimum baseline, that is **168% of the baseline**. Overall, it grows O(n) with workload size (measured exponent 0.81). At list prices that is on the order of **~$0.001 – $0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (80 checks) | Largest (10240 checks) |
| --- | --- | --- |
| Added latency per operation | 450 µs | 41.6 ms |
| Added latency, relative to baseline | 168% | 231% |
| Added CPU time per operation | 2.19 ms | 45.4 ms |
| Added memory per operation (heap delta) | 367.9 KiB | 45.7 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 2,224 ops/s | 24 ops/s |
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
| 20 | 85.3 µs | 286 µs | 203 µs | 238% | 211 µs | $0.00042 – $0.0024 |
| 40 | 140 µs | 436 µs | 294 µs | 209% | 317 µs | $0.00061 – $0.0036 |
| 80 | 268 µs | 730 µs | 450 µs | 168% | 2.19 ms | $0.00094 – $0.025 |
| 160 | 499 µs | 1.25 ms | 753 µs | 151% | 2.82 ms | $0.0016 – $0.032 |
| 320 | 849 µs | 2.17 ms | 1.35 ms | 159% | 1.18 ms | $0.0028 – $0.013 |
| 640 | 1.38 ms | 5.69 ms | 4.29 ms | 311% | 4.79 ms | $0.0089 – $0.054 |
| 1280 | 2.54 ms | 12.5 ms | 10.0 ms | 395% | 10.6 ms | $0.021 – $0.119 |
| 2560 | 4.74 ms | 18.9 ms | 14.2 ms | 299% | 15.3 ms | $0.030 – $0.172 |
| 5120 | 9.21 ms | 32.2 ms | 23.2 ms | 252% | 25.6 ms | $0.048 – $0.287 |
| 10240 | 18.0 ms | 59.6 ms | 41.6 ms | 231% | 45.4 ms | $0.087 – $0.510 |

**How the total grows:** O(n) (linear), exponent 0.81 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 80 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `buildEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 306 µs | 34.3 ms |
| `buildEvidence` (chatty-output) | check | O(n) | O(n) | ✅ matches | 2.64 ms | 351 ms |
| `runPolicies` (quiet-output) | check | O(n) | O(n) | ✅ matches | 158 µs | 29.6 ms |
| `runPolicies` (chatty-output) | check | O(n) | O(n) | ✅ matches | 206 µs | 39.8 ms |
| `runPolicies with an onVerdict hook` (quiet-output) | check | O(n) | O(n) | ✅ matches | 169 µs | 30.0 ms |
| `runPolicies with an onVerdict hook` (chatty-output) | check | O(n) | O(n) | ✅ matches | 210 µs | 40.2 ms |
| `renderMarkdownSummary` | check | O(n log n) | O(n log n) | ✅ matches | 172 µs | 56.9 ms |
| `renderMarkdownSummary` | slowest | O(1) | O(1) | ✅ matches | 980 µs | 1.06 ms |
| `serializeRun` (quiet-output) | check | O(n) | O(n) | ✅ matches | 693 µs | 82.8 ms |
| `serializeRun` (chatty-output) | check | O(n) | O(n) | ✅ matches | 7.01 ms | 1.19 s |
| `createRepoContractLogs saveEvidence` (quiet-output) | check | O(n) | O(n) | ✅ matches | 295 µs | 26.5 ms |
| `createRepoContractLogs saveEvidence` (chatty-output) | check | O(n) | O(n log n) | 🟡 close (neighbouring class) | 337 µs | 70.0 ms |
| `createRepoContractLogs insertVerdict` (quiet-output) | check | O(n) | O(n) | ✅ matches | 296 µs | 26.1 ms |
| `createRepoContractLogs insertVerdict` (chatty-output) | check | O(n) | O(n) | ✅ matches | 308 µs | 26.8 ms |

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
| 20 | 96.0 µs | 100 µs | 376 µs | 53.1 KiB | 10,413 |
| 40 | 164 µs | 189 µs | 564 µs | 104.4 KiB | 6,099 |
| 80 | 306 µs | 319 µs | 971 µs | 211.4 KiB | 3,266 |
| 160 | 564 µs | 623 µs | 1.58 ms | 438.0 KiB | 1,773 |
| 320 | 1.13 ms | 1.18 ms | 3.19 ms | 940.9 KiB | 882 |
| 640 | 2.03 ms | 2.11 ms | 4.21 ms | 2.1 MiB | 492 |
| 1280 | 7.11 ms | 7.41 ms | 9.44 ms | 4.7 MiB | 141 |
| 2560 | 10.6 ms | 12.4 ms | 12.4 ms | 8.0 MiB | 95 |
| 5120 | 19.4 ms | 20.3 ms | 22.9 ms | 14.6 MiB | 52 |
| 10240 | 34.3 ms | 34.8 ms | 40.1 ms | 27.8 MiB | 29 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.06, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 733 µs | 764 µs | 1.77 ms | 295.2 KiB | 1,363 |
| 40 | 1.48 ms | 1.57 ms | 3.63 ms | 587.0 KiB | 674 |
| 80 | 2.64 ms | 3.14 ms | 4.93 ms | 1.1 MiB | 379 |
| 160 | 4.96 ms | 5.21 ms | 7.66 ms | 2.3 MiB | 202 |
| 320 | 9.60 ms | 9.77 ms | 12.9 ms | 4.7 MiB | 104 |
| 640 | 18.8 ms | 21.3 ms | 23.6 ms | 9.8 MiB | 53 |
| 1280 | 40.3 ms | 40.7 ms | 48.3 ms | 20.1 MiB | 25 |
| 2560 | 78.4 ms | 83.7 ms | 92.5 ms | 38.7 MiB | 13 |
| 5120 | 182 ms | 185 ms | 287 ms | 73.5 MiB | 5 |
| 10240 | 351 ms | 358 ms | 567 ms | 145.4 MiB | 3 |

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

**Measured: O(n)** (exponent 1.03, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 56.8 µs | 66.9 µs | 59.4 µs | 50.8 KiB | 17,611 |
| 40 | 88.4 µs | 105 µs | 294 µs | 96.4 KiB | 11,309 |
| 80 | 158 µs | 178 µs | 562 µs | 194.7 KiB | 6,334 |
| 160 | 340 µs | 461 µs | 1.10 ms | 405.2 KiB | 2,943 |
| 320 | 690 µs | 809 µs | 1.90 ms | 876.1 KiB | 1,450 |
| 640 | 1.27 ms | 1.41 ms | 3.69 ms | 2.0 MiB | 788 |
| 1280 | 5.29 ms | 5.73 ms | 8.55 ms | 4.5 MiB | 189 |
| 2560 | 7.67 ms | 7.98 ms | 11.7 ms | 7.5 MiB | 130 |
| 5120 | 12.4 ms | 12.7 ms | 17.8 ms | 13.6 MiB | 81 |
| 10240 | 29.6 ms | 29.9 ms | 39.1 ms | 40.0 MiB | 34 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.03, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 55.9 µs | 61.4 µs | 89.3 µs | 56.6 KiB | 17,899 |
| 40 | 106 µs | 113 µs | 405 µs | 110.8 KiB | 9,431 |
| 80 | 206 µs | 222 µs | 760 µs | 223.7 KiB | 4,859 |
| 160 | 442 µs | 467 µs | 1.68 ms | 463.7 KiB | 2,264 |
| 320 | 944 µs | 981 µs | 2.39 ms | 997.1 KiB | 1,060 |
| 640 | 1.78 ms | 1.89 ms | 6.55 ms | 2.2 MiB | 561 |
| 1280 | 6.74 ms | 7.09 ms | 14.5 ms | 4.9 MiB | 148 |
| 2560 | 9.64 ms | 10.1 ms | 21.7 ms | 8.4 MiB | 104 |
| 5120 | 17.3 ms | 17.9 ms | 37.5 ms | 15.4 MiB | 58 |
| 10240 | 39.8 ms | 40.3 ms | 83.1 ms | 43.5 MiB | 25 |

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

**Measured: O(n)** (exponent 1.03, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 47.1 µs | 52.9 µs | 78.1 µs | 49.5 KiB | 21,239 |
| 40 | 81.8 µs | 92.2 µs | 296 µs | 96.3 KiB | 12,232 |
| 80 | 169 µs | 183 µs | 566 µs | 194.7 KiB | 5,920 |
| 160 | 332 µs | 361 µs | 1.04 ms | 405.5 KiB | 3,010 |
| 320 | 595 µs | 738 µs | 1.88 ms | 876.1 KiB | 1,680 |
| 640 | 1.29 ms | 1.56 ms | 3.76 ms | 2.0 MiB | 776 |
| 1280 | 5.43 ms | 5.86 ms | 8.95 ms | 4.5 MiB | 184 |
| 2560 | 7.58 ms | 7.79 ms | 11.3 ms | 7.5 MiB | 132 |
| 5120 | 12.5 ms | 16.4 ms | 18.0 ms | 13.6 MiB | 80 |
| 10240 | 30.0 ms | 30.4 ms | 39.7 ms | 40.0 MiB | 33 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.03, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 56.7 µs | 62.0 µs | 106 µs | 56.7 KiB | 17,624 |
| 40 | 107 µs | 118 µs | 359 µs | 110.8 KiB | 9,354 |
| 80 | 210 µs | 231 µs | 761 µs | 223.7 KiB | 4,762 |
| 160 | 450 µs | 475 µs | 1.73 ms | 463.8 KiB | 2,221 |
| 320 | 947 µs | 1.02 ms | 2.76 ms | 997.1 KiB | 1,056 |
| 640 | 1.81 ms | 1.93 ms | 6.60 ms | 2.2 MiB | 552 |
| 1280 | 6.93 ms | 7.42 ms | 15.1 ms | 4.9 MiB | 144 |
| 2560 | 9.91 ms | 10.5 ms | 22.1 ms | 8.4 MiB | 101 |
| 5120 | 17.9 ms | 18.2 ms | 40.1 ms | 15.3 MiB | 56 |
| 10240 | 40.2 ms | 40.7 ms | 84.1 ms | 43.5 MiB | 25 |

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

**Measured: O(n log n)** (exponent 1.28, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 65.8 µs | 89.5 µs | 73.4 µs | 46.6 KiB | 15,206 |
| 40 | 97.3 µs | 107 µs | 386 µs | 83.5 KiB | 10,279 |
| 80 | 172 µs | 210 µs | 597 µs | 159.5 KiB | 5,799 |
| 160 | 321 µs | 457 µs | 1.05 ms | 314.9 KiB | 3,118 |
| 320 | 586 µs | 751 µs | 1.73 ms | 619.1 KiB | 1,705 |
| 640 | 1.19 ms | 1.48 ms | 3.65 ms | 1.2 MiB | 842 |
| 1280 | 2.68 ms | 3.93 ms | 5.83 ms | 2.6 MiB | 373 |
| 2560 | 3.95 ms | 4.19 ms | 7.32 ms | 4.3 MiB | 253 |
| 5120 | 8.23 ms | 9.33 ms | 13.3 ms | 8.7 MiB | 122 |
| 10240 | 56.9 ms | 68.6 ms | 69.6 ms | 58.4 MiB | 18 |

#### Varying slowest

How many of the slowest checks the summary lists.

**Expected: O(1).** Each listed check adds one table row, so cost rises with this value until it reaches the 640 checks held during the sweep, then stops. The list never outgrows the checks it ranks. Sorting all 640 costs the same throughout, which keeps the rise to about half.

**Measured: O(1)** (exponent -0.03, 10 sizes): ✅ matches.

| slowests | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 815 µs | 934 µs | 2.25 ms | 1014.4 KiB | 1,227 |
| 40 | 980 µs | 1.05 ms | 3.35 ms | 1023.8 KiB | 1,021 |
| 80 | 980 µs | 1.04 ms | 3.29 ms | 1.1 MiB | 1,021 |
| 160 | 1.02 ms | 1.08 ms | 3.40 ms | 1.1 MiB | 985 |
| 320 | 1.06 ms | 1.16 ms | 3.50 ms | 1.1 MiB | 948 |
| 640 | 1.18 ms | 1.35 ms | 3.62 ms | 1.3 MiB | 849 |
| 1280 | 1.07 ms | 1.17 ms | 3.61 ms | 1.2 MiB | 936 |
| 2560 | 1.09 ms | 1.19 ms | 3.53 ms | 1.2 MiB | 921 |
| 5120 | 1.08 ms | 1.19 ms | 3.53 ms | 1.2 MiB | 930 |
| 10240 | 1.06 ms | 1.18 ms | 3.50 ms | 1.2 MiB | 942 |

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

**Measured: O(n)** (exponent 1.04, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 199 µs | 211 µs | 719 µs | 45.7 KiB | 5,021 |
| 40 | 334 µs | 352 µs | 1.05 ms | 115.7 KiB | 2,998 |
| 80 | 693 µs | 729 µs | 1.79 ms | 178.6 KiB | 1,442 |
| 160 | 1.38 ms | 1.53 ms | 3.61 ms | 357.3 KiB | 727 |
| 320 | 2.45 ms | 2.60 ms | 5.03 ms | 712.4 KiB | 408 |
| 640 | 4.49 ms | 4.66 ms | 7.12 ms | 1.4 MiB | 223 |
| 1280 | 9.30 ms | 19.1 ms | 12.3 ms | 2.8 MiB | 108 |
| 2560 | 18.4 ms | 18.6 ms | 22.2 ms | 5.7 MiB | 54 |
| 5120 | 36.8 ms | 37.2 ms | 41.7 ms | 11.3 MiB | 27 |
| 10240 | 82.8 ms | 84.2 ms | 87.7 ms | 22.7 MiB | 12 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 1.07, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 2.04 ms | 2.16 ms | 4.50 ms | 599.9 KiB | 491 |
| 40 | 3.65 ms | 3.85 ms | 6.24 ms | 1.2 MiB | 274 |
| 80 | 7.01 ms | 7.23 ms | 9.84 ms | 2.3 MiB | 143 |
| 160 | 13.5 ms | 14.7 ms | 16.6 ms | 4.6 MiB | 74 |
| 320 | 27.0 ms | 28.6 ms | 31.3 ms | 9.3 MiB | 37 |
| 640 | 61.3 ms | 62.5 ms | 66.0 ms | 18.5 MiB | 16 |
| 1280 | 135 ms | 139 ms | 140 ms | 37.0 MiB | 7 |
| 2560 | 282 ms | 289 ms | 283 ms | 73.9 MiB | 4 |
| 5120 | 584 ms | 589 ms | 606 ms | 147.7 MiB | 2 |
| 10240 | 1.19 s | 1.19 s | 1.23 s | 295.3 MiB | 1 |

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
| 20 | 127 µs | 170 µs | 272 µs | 101.9 KiB | 7,903 |
| 40 | 179 µs | 210 µs | 658 µs | 182.7 KiB | 5,585 |
| 80 | 295 µs | 344 µs | 964 µs | 354.6 KiB | 3,388 |
| 160 | 485 µs | 591 µs | 1.48 ms | 641.5 KiB | 2,062 |
| 320 | 963 µs | 1.05 ms | 3.02 ms | 1.2 MiB | 1,038 |
| 640 | 1.64 ms | 1.77 ms | 3.74 ms | 2.5 MiB | 609 |
| 1280 | 3.07 ms | 3.28 ms | 5.08 ms | 4.9 MiB | 325 |
| 2560 | 6.23 ms | 6.42 ms | 8.79 ms | 9.9 MiB | 161 |
| 5120 | 12.8 ms | 13.2 ms | 16.3 ms | 19.8 MiB | 78 |
| 10240 | 26.5 ms | 27.3 ms | 32.1 ms | 39.6 MiB | 38 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n log n)** (exponent 1.21, 10 sizes): 🟡 close (neighbouring class).

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 112 µs | 123 µs | 260 µs | 281.1 KiB | 8,959 |
| 40 | 190 µs | 205 µs | 688 µs | 549.7 KiB | 5,260 |
| 80 | 337 µs | 358 µs | 994 µs | 1.1 MiB | 2,965 |
| 160 | 653 µs | 711 µs | 1.70 ms | 2.1 MiB | 1,532 |
| 320 | 1.34 ms | 1.44 ms | 3.51 ms | 4.2 MiB | 747 |
| 640 | 2.48 ms | 2.62 ms | 4.78 ms | 8.3 MiB | 404 |
| 1280 | 5.01 ms | 5.38 ms | 7.72 ms | 16.7 MiB | 200 |
| 2560 | 10.2 ms | 10.5 ms | 13.8 ms | 33.3 MiB | 98 |
| 5120 | 28.3 ms | 29.8 ms | 34.4 ms | 52.0 MiB | 35 |
| 10240 | 70.0 ms | 72.6 ms | 84.5 ms | 103.7 MiB | 14 |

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

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 103 µs | 116 µs | 106 µs | 59.4 KiB | 9,754 |
| 40 | 167 µs | 204 µs | 170 µs | 116.9 KiB | 5,995 |
| 80 | 296 µs | 352 µs | 304 µs | 231.9 KiB | 3,378 |
| 160 | 569 µs | 599 µs | 1.86 ms | 461.9 KiB | 1,758 |
| 320 | 933 µs | 987 µs | 2.90 ms | 921.8 KiB | 1,072 |
| 640 | 1.69 ms | 1.76 ms | 3.73 ms | 1.8 MiB | 593 |
| 1280 | 3.21 ms | 3.38 ms | 4.72 ms | 3.6 MiB | 311 |
| 2560 | 6.15 ms | 6.39 ms | 6.69 ms | 6.9 MiB | 163 |
| 5120 | 12.5 ms | 12.7 ms | 12.8 ms | 13.8 MiB | 80 |
| 10240 | 26.1 ms | 45.1 ms | 26.6 ms | 27.7 MiB | 38 |

#### Variant chatty-output

Each check printed about 10 KB of JSON (a linter with many findings).

**Measured: O(n)** (exponent 0.98, 10 sizes): ✅ matches.

| checks | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 92.7 µs | 110 µs | 97.0 µs | 57.0 KiB | 10,786 |
| 40 | 163 µs | 183 µs | 167 µs | 112.3 KiB | 6,148 |
| 80 | 308 µs | 329 µs | 314 µs | 222.9 KiB | 3,246 |
| 160 | 585 µs | 604 µs | 2.47 ms | 444.2 KiB | 1,708 |
| 320 | 978 µs | 1.00e+3 µs | 3.01 ms | 886.7 KiB | 1,022 |
| 640 | 1.77 ms | 1.81 ms | 4.13 ms | 1.7 MiB | 563 |
| 1280 | 3.30 ms | 3.35 ms | 6.04 ms | 3.5 MiB | 303 |
| 2560 | 6.30 ms | 6.43 ms | 8.55 ms | 6.9 MiB | 159 |
| 5120 | 13.1 ms | 13.5 ms | 17.9 ms | 13.8 MiB | 76 |
| 10240 | 26.8 ms | 27.6 ms | 34.3 ms | 27.7 MiB | 37 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 80 checks** (whole operation: 730 µs)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 306 µs | 306 µs | 42% |
| `run-policies` | 1 | 158 µs | 158 µs | 22% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 266 µs | 36% |

**At 10240 checks** (whole operation: 59.6 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `build-evidence` | 1 | 34.3 ms | 34.3 ms | 58% |
| `run-policies` | 1 | 29.6 ms | 29.6 ms | 50% |
| `run-policies-with-verdict-hook` | 0 | 0 | 0 | 0.0% |
| `render-markdown-summary` | 0 | 0 | 0 | 0.0% |
| `serialize-run` | 0 | 0 | 0 | 0.0% |
| `save-evidence-to-logs` | 0 | 0 | 0 | 0.0% |
| `prepend-verdict-to-logs` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 0 | 0.0% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time. Override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-31T21:47:34.365Z` → `2026-12-31T21:49:02.324Z` (88 s), ci: CI (run 53041470117)
- Machine: INTEL(R) XEON(R) PLATINUM 8573C, 4 logical core(s) (2 physical), 15982 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `43a3eaa003c81667a40295e5916d58cbf73a07de` on `feat/mutation-queue-lease`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 checks: One check result entering evidence assembly and policy evaluation. 80 is a large real repository's contract; the ladder shows how both stages scale well beyond it.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware. They also show how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

