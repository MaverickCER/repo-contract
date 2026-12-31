# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **640 entrys** per operation, routing the work through `repo-contract` adds **1.98 ms** per operation. Against a bare-minimum baseline, that is **262% of the baseline**. Overall, it grows O(n) with workload size (measured exponent 1.01). At list prices that is on the order of **~$0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (640 entrys) | Largest (10240 entrys) |
| --- | --- | --- |
| Added latency per operation | 1.98 ms | 34.1 ms |
| Added latency, relative to baseline | 262% | 353% |
| Added CPU time per operation | 1.76 ms | 34.2 ms |
| Added memory per operation (heap delta) | 1.5 MiB | 23.8 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 504 ops/s | 29 ops/s |

## 1. End-to-end: the package's total impact

Shows what a check pays, once per run, to read an exception registry, reconcile it with what the check found and write it back. It is compared with the bare minimum of parsing the file and matching ids by hand. It is pure in-memory work, paid by every check that keeps a registry.

- **Baseline (no package):** Parse the registry JSON and match each finding to a record by id with a Map -- the least anyone would do.
- **With the package:** `loadExceptionRegistry` reads the registry, `reconcileExceptions` matches the findings and `writeExceptionRegistry` serializes it back.

Both sides use empty or minimal functions on purpose. The difference is then the package's own cost, not the cost of the work an application would plug into it. Real applications add their own work on top; this is the floor the package imposes.

**Variables that could change this result**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| entries | swept | The tier axis: how many entries the main input holds (records, findings, rules, fields or classifications, as each function says). |
| filesystem | fixed at "an in-memory stand-in" | A real disk adds its own latency; the benchmark isolates the package's own work, as the standard asks (no real I/O). |
| runtime | fixed at "Node (V8)" | Measured on Node only. |
| match rate | fixed at "every finding matches a record" | A registry with stale or new entries does a little more work. |

The baseline is an empty or minimal function, so it costs almost nothing. The _relative_ overhead can then look enormous (shown as a multiple of the baseline). Read the absolute columns (time, CPU and dollars added): they are what a bill and a latency budget are made of.

| entrys | Baseline | With package | Added | Added vs baseline | Added CPU | Est. $ / 1M ops |
| --- | --- | --- | --- | --- | --- | --- |
| 20 | 42.0 µs | 289 µs | 247 µs | 588% | 316 µs | $0.00051 – $0.0036 |
| 40 | 70.2 µs | 412 µs | 342 µs | 487% | 1.55 ms | $0.00071 – $0.017 |
| 80 | 121 µs | 595 µs | 473 µs | 390% | 1.92 ms | $0.00099 – $0.022 |
| 160 | 232 µs | 860 µs | 614 µs | 265% | 2.12 ms | $0.0013 – $0.024 |
| 320 | 450 µs | 1.40 ms | 947 µs | 210% | 1.50 ms | $0.002 – $0.017 |
| 640 | 757 µs | 2.74 ms | 1.98 ms | 262% | 1.76 ms | $0.0041 – $0.020 |
| 1280 | 1.26 ms | 5.11 ms | 3.81 ms | 302% | 3.57 ms | $0.0079 – $0.040 |
| 2560 | 2.42 ms | 10.4 ms | 8.02 ms | 332% | 7.86 ms | $0.017 – $0.088 |
| 5120 | 4.80 ms | 21.4 ms | 16.6 ms | 346% | 16.7 ms | $0.035 – $0.188 |
| 10240 | 9.65 ms | 43.7 ms | 34.1 ms | 353% | 34.2 ms | $0.071 – $0.384 |

**How the total grows:** O(n) (linear), exponent 1.01 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 640 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `reconcileExceptions` | entry | O(n) | O(n) | ✅ matches | 364 µs | 4.15 ms |
| `reconcileExceptions` | existing-records | O(n) | O(n log n) | 🟡 close (neighbouring class) | 57.1 µs | 1.35 ms |
| `loadExceptionRegistry` | entry | O(n) | O(n) | ✅ matches | 602 µs | 7.71 ms |
| `writeExceptionRegistry` | entry | O(n log n) | O(n) | 🟡 close (neighbouring class) | 1.90 ms | 31.3 ms |
| `resolveExceptionPolicy` (glob-match) | entry | O(n) | O(n) | ✅ matches | 40.3 ms | 599 ms |
| `resolveExceptionPolicy` (every-category) | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 150 µs | 4.28 ms |
| `evaluateExceptionRecord` | entry | O(n) | O(n) | ✅ matches | 71.2 ms | 1.14 s |
| `evaluateExceptionRecord` | rules | O(n) | O(n) | ✅ matches | 36.6 ms | 594 ms |
| `validateExceptionPolicyConfig` | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 85.5 µs | 3.52 ms |
| `validateExceptionPolicyConfig` | valid-requirements | O(n) | O(n) | ✅ matches | 13.0 µs | 149 µs |
| `hashRequirementFields` | entry | O(n) | O(n) | ✅ matches | 161 µs | 2.26 ms |

### `reconcileExceptions`

**Why we benchmark it.** Every check that keeps an exception registry reconciles it with what it found on every run. So its cost is paid by every contract run that has exceptions.

**What poor performance would mean.** Slower runs in proportion to the registry and the findings, and a quadratic match would punish the repositories with the most exceptions.

**Expected growth: O(n).** It indexes the existing records by id in a Map and looks each finding up once. So cost is proportional to the findings plus the records.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| findings | swept | The tier axis: findings to match. |
| existing-records | swept | How many records the registry already holds. |
| match rate | fixed at "findings carry the even ids 0, 2, 4 ...; each one below the registry's size matches a record" | Matched findings reuse a record; the rest create a stub. With the registry at its base size of 640 records at most 320 findings match (half of them at 640 findings). On the registry sweep, every finding matches once the registry holds twice as many records. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Called once per run, between reading and writing the registry, but not attributed. The end-to-end run reconciles a registry in which every finding matches. This benchmark holds the registry at 640 records with only some findings matching, so its time would misstate that share.

**Measured: O(n)** (exponent 0.90, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 102 µs | 177 µs | 341 µs | 115.4 KiB | 9,811 |
| 40 | 82.9 µs | 89.6 µs | 332 µs | 99.8 KiB | 12,069 |
| 80 | 88.0 µs | 94.9 µs | 335 µs | 117.7 KiB | 11,369 |
| 160 | 107 µs | 112 µs | 357 µs | 159.8 KiB | 9,333 |
| 320 | 150 µs | 158 µs | 454 µs | 237.4 KiB | 6,651 |
| 640 | 364 µs | 449 µs | 1.09 ms | 656.2 KiB | 2,750 |
| 1280 | 513 µs | 533 µs | 1.28 ms | 1.0 MiB | 1,948 |
| 2560 | 1.03 ms | 1.06 ms | 2.51 ms | 2.1 MiB | 966 |
| 5120 | 2.07 ms | 2.10 ms | 3.55 ms | 4.3 MiB | 483 |
| 10240 | 4.15 ms | 4.23 ms | 5.48 ms | 8.6 MiB | 241 |

#### Varying `existing-records`

How many records the registry already holds.

**Expected: O(n).** Each existing record is indexed once and checked for staleness once.

**Measured: O(n log n)** (exponent 1.15, 10 sizes): 🟡 close (neighbouring class).

| existing-records | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 11.1 µs | 12.2 µs | 43.3 µs | 17.0 KiB | 90,196 |
| 40 | 11.5 µs | 12.2 µs | 45.3 µs | 16.3 KiB | 87,218 |
| 80 | 12.8 µs | 13.4 µs | 41.5 µs | 20.5 KiB | 78,260 |
| 160 | 19.6 µs | 20.9 µs | 69.4 µs | 28.6 KiB | 51,007 |
| 320 | 30.8 µs | 35.9 µs | 102 µs | 48.1 KiB | 32,419 |
| 640 | 57.1 µs | 58.8 µs | 180 µs | 86.8 KiB | 17,521 |
| 1280 | 113 µs | 118 µs | 333 µs | 166.1 KiB | 8,824 |
| 2560 | 233 µs | 240 µs | 644 µs | 329.7 KiB | 4,299 |
| 5120 | 592 µs | 610 µs | 1.49 ms | 634.3 KiB | 1,688 |
| 10240 | 1.35 ms | 1.37 ms | 3.51 ms | 1.3 MiB | 740 |

### `loadExceptionRegistry`

**Why we benchmark it.** Every check that keeps a registry reads it at the start of every run.

**What poor performance would mean.** Slower starts for every check in proportion to the registry, which is the part of a contract run that cannot be skipped.

**Expected growth: O(n).** The file is parsed once and its array is handed to the schema once, so cost is proportional to the size of the registry.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| records | swept | The tier axis: records in the registry. |
| filesystem | fixed at "an in-memory stand-in" | A real disk adds its own latency; the benchmark isolates the package's own work, as the standard asks (no real I/O). |
| schema | fixed at "accepts every array" | A caller's own schema adds its own validation cost on top. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Once per run, before reconciling.

**Measured: O(n)** (exponent 0.92, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 106 µs | 121 µs | 108 µs | 12.4 KiB | 9,452 |
| 40 | 132 µs | 164 µs | 302 µs | 17.7 KiB | 7,548 |
| 80 | 179 µs | 288 µs | 588 µs | 30.2 KiB | 5,595 |
| 160 | 208 µs | 247 µs | 585 µs | 53.5 KiB | 4,800 |
| 320 | 419 µs | 433 µs | 771 µs | 101.1 KiB | 2,384 |
| 640 | 602 µs | 692 µs | 1.35 ms | 196.5 KiB | 1,662 |
| 1280 | 1.37 ms | 1.44 ms | 2.49 ms | 387.4 KiB | 731 |
| 2560 | 2.30 ms | 2.65 ms | 3.74 ms | 767.4 KiB | 434 |
| 5120 | 4.80 ms | 4.93 ms | 6.13 ms | 1.5 MiB | 208 |
| 10240 | 7.71 ms | 8.75 ms | 9.43 ms | 3.0 MiB | 130 |

### `writeExceptionRegistry`

**Why we benchmark it.** Every check that reconciles a registry writes it back when it changed.

**What poor performance would mean.** Slower runs whenever a registry changes, in proportion to its size.

**Expected growth: O(n log n).** Each record's keys are put in canonical order and the whole registry is serialized once. So cost grows a little faster than the number of records.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| records | swept | The tier axis: records written. |
| filesystem | fixed at "an in-memory stand-in" | A real disk adds its own latency; the benchmark isolates the package's own work, as the standard asks (no real I/O). |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Once per run, after reconciling, when the registry changed.

**Measured: O(n)** (exponent 1.00, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 84.7 µs | 98.3 µs | 301 µs | 44.3 KiB | 11,801 |
| 40 | 146 µs | 160 µs | 449 µs | 83.3 KiB | 6,860 |
| 80 | 273 µs | 315 µs | 779 µs | 162.0 KiB | 3,661 |
| 160 | 509 µs | 565 µs | 1.26 ms | 319.5 KiB | 1,966 |
| 320 | 999 µs | 1.07 ms | 2.52 ms | 634.7 KiB | 1,001 |
| 640 | 1.90 ms | 1.98 ms | 3.41 ms | 1.2 MiB | 527 |
| 1280 | 3.54 ms | 3.62 ms | 5.17 ms | 2.5 MiB | 282 |
| 2560 | 6.82 ms | 6.92 ms | 8.58 ms | 4.9 MiB | 147 |
| 5120 | 13.6 ms | 13.7 ms | 15.7 ms | 9.8 MiB | 74 |
| 10240 | 31.3 ms | 32.0 ms | 34.0 ms | 19.7 MiB | 32 |

### `resolveExceptionPolicy`

**Why we benchmark it.** It decides, for each exception record, which policy applies, and runs once per classification of every record.

**What poor performance would mean.** Slower judgement of every record in proportion to how many rules a policy has.

**Expected growth: O(n).** It scans the group's rules for an exact match and then for glob matches, so cost is proportional to the number of rules.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| rules | swept | The tier axis: rules in the group. |
| category | variant | An exact rule, a category matched by a glob, or every category at once. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which reads and writes a registry.

#### Variant `glob-match`

The category matches one glob rule.

**Measured: O(n)** (exponent 0.98, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 2.04 ms | 2.32 ms | 4.32 ms | 653.2 KiB | 489 |
| 40 | 2.55 ms | 3.85 ms | 4.08 ms | 1.3 MiB | 392 |
| 80 | 4.81 ms | 6.03 ms | 6.32 ms | 2.6 MiB | 208 |
| 160 | 9.47 ms | 11.8 ms | 11.1 ms | 5.3 MiB | 106 |
| 320 | 19.2 ms | 21.9 ms | 21.1 ms | 10.6 MiB | 52 |
| 640 | 40.3 ms | 40.8 ms | 44.6 ms | 21.5 MiB | 25 |
| 1280 | 72.8 ms | 72.9 ms | 74.8 ms | 43.7 MiB | 14 |
| 2560 | 146 ms | 152 ms | 149 ms | 25.9 MiB | 7 |
| 5120 | 299 ms | 303 ms | 309 ms | 54.2 MiB | 3 |
| 10240 | 599 ms | 602 ms | 610 ms | 47.0 MiB | 2 |

#### Variant `every-category`

The category is `*`: every rule is combined with the stricter-of rule.

**Measured: O(n log n)** (exponent 1.17, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 7.73 µs | 8.71 µs | 8.06 µs | 7.4 KiB | 129,441 |
| 40 | 10.1 µs | 11.2 µs | 30.8 µs | 14.0 KiB | 98,835 |
| 80 | 20.8 µs | 24.0 µs | 68.3 µs | 27.3 KiB | 48,058 |
| 160 | 39.9 µs | 48.5 µs | 125 µs | 53.9 KiB | 25,040 |
| 320 | 80.0 µs | 88.5 µs | 249 µs | 107.0 KiB | 12,503 |
| 640 | 150 µs | 185 µs | 457 µs | 213.3 KiB | 6,682 |
| 1280 | 525 µs | 570 µs | 1.32 ms | 516.0 KiB | 1,904 |
| 2560 | 1.07 ms | 1.18 ms | 2.65 ms | 1.0 MiB | 934 |
| 5120 | 2.08 ms | 2.29 ms | 3.70 ms | 2.1 MiB | 481 |
| 10240 | 4.28 ms | 4.44 ms | 6.41 ms | 4.2 MiB | 234 |

### `evaluateExceptionRecord`

**Why we benchmark it.** It decides whether one record is permitted, and runs for every record of a registry.

**What poor performance would mean.** Slower judgement of a whole registry, multiplied by the number of classifications each record carries and the rules each policy has.

**Expected growth: O(n).** Each classification is resolved once, so cost is proportional to the number of classifications.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| classifications | swept | The tier axis: classifications the record is judged under. |
| rules | swept | How many rules the policy group has. |
| requirements | fixed at 4 | How many fields the policy's matching rule requires. Each costs one field read and one trim, which is too small next to resolving the rules to measure a growth rate of its own. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which reads and writes a registry.

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 2.62 ms | 2.78 ms | 4.59 ms | 1.2 MiB | 382 |
| 40 | 4.80 ms | 5.01 ms | 6.76 ms | 2.5 MiB | 208 |
| 80 | 9.21 ms | 9.32 ms | 11.2 ms | 5.0 MiB | 109 |
| 160 | 18.1 ms | 18.3 ms | 20.1 ms | 10.0 MiB | 55 |
| 320 | 35.8 ms | 36.0 ms | 37.8 ms | 20.0 MiB | 28 |
| 640 | 71.2 ms | 72.1 ms | 73.4 ms | 40.1 MiB | 14 |
| 1280 | 142 ms | 149 ms | 145 ms | 16.1 MiB | 7 |
| 2560 | 285 ms | 290 ms | 287 ms | 32.3 MiB | 4 |
| 5120 | 571 ms | 572 ms | 573 ms | 707.4 KiB | 2 |
| 10240 | 1.14 s | 1.16 s | 1.14 s | 1.4 MiB | 1 |

#### Varying `rules`

How many rules the policy group has.

**Expected: O(n).** Each classification scans the group's rules once.

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| rules | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.64 ms | 1.68 ms | 3.60 ms | 645.7 KiB | 609 |
| 40 | 2.80 ms | 2.91 ms | 4.75 ms | 1.3 MiB | 358 |
| 80 | 5.10 ms | 5.19 ms | 7.04 ms | 2.5 MiB | 196 |
| 160 | 9.70 ms | 10.6 ms | 11.6 ms | 5.2 MiB | 103 |
| 320 | 18.5 ms | 25.1 ms | 20.6 ms | 10.6 MiB | 54 |
| 640 | 36.6 ms | 37.0 ms | 38.6 ms | 21.4 MiB | 27 |
| 1280 | 73.0 ms | 73.0 ms | 75.0 ms | 43.6 MiB | 14 |
| 2560 | 147 ms | 148 ms | 150 ms | 25.7 MiB | 7 |
| 5120 | 297 ms | 298 ms | 300 ms | 53.9 MiB | 3 |
| 10240 | 594 ms | 599 ms | 598 ms | 46.2 MiB | 2 |

### `validateExceptionPolicyConfig`

**Why we benchmark it.** A check validates its policy config before it judges a single record, once per run.

**What poor performance would mean.** Slower starts for every check in proportion to how large its policy is.

**Expected growth: O(n).** Each rule is validated once, and each required field is looked up in the list of valid ones.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| rules | swept | The tier axis: rules in the config. |
| valid-requirements | swept | How many requirement names are valid. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which reads and writes a registry.

**Measured: O(n log n)** (exponent 1.27, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 5.76 µs | 14.8 µs | 5.91 µs | 9.3 KiB | 173,658 |
| 40 | 7.55 µs | 8.46 µs | 29.8 µs | 8.4 KiB | 132,435 |
| 80 | 12.4 µs | 13.0 µs | 42.4 µs | 16.2 KiB | 80,714 |
| 160 | 22.9 µs | 23.8 µs | 74.5 µs | 31.8 KiB | 43,683 |
| 320 | 43.9 µs | 50.9 µs | 135 µs | 63.1 KiB | 22,794 |
| 640 | 85.5 µs | 87.9 µs | 259 µs | 127.7 KiB | 11,699 |
| 1280 | 434 µs | 448 µs | 1.23 ms | 340.8 KiB | 2,306 |
| 2560 | 790 µs | 804 µs | 1.61 ms | 694.2 KiB | 1,266 |
| 5120 | 1.72 ms | 1.75 ms | 3.43 ms | 1.3 MiB | 582 |
| 10240 | 3.52 ms | 3.64 ms | 5.38 ms | 2.7 MiB | 284 |

#### Varying `valid-requirements`

How many requirement names are valid.

**Expected: O(n).** Each requirement is looked up by scanning the list of valid names.

**Measured: O(n)** (exponent 0.86, 10 sizes): ✅ matches.

| valid-requirements | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 4.34 µs | 4.55 µs | 12.0 µs | 4.5 KiB | 230,331 |
| 40 | 4.68 µs | 4.90 µs | 16.9 µs | 4.5 KiB | 213,571 |
| 80 | 5.31 µs | 5.70 µs | 21.7 µs | 4.5 KiB | 188,278 |
| 160 | 6.34 µs | 7.19 µs | 24.7 µs | 4.5 KiB | 157,762 |
| 320 | 8.58 µs | 9.01 µs | 31.3 µs | 4.5 KiB | 116,495 |
| 640 | 13.0 µs | 13.5 µs | 44.4 µs | 4.5 KiB | 76,689 |
| 1280 | 25.6 µs | 27.5 µs | 102 µs | 4.5 KiB | 39,010 |
| 2560 | 38.9 µs | 40.0 µs | 120 µs | 4.5 KiB | 25,692 |
| 5120 | 75.7 µs | 78.3 µs | 237 µs | 4.5 KiB | 13,216 |
| 10240 | 149 µs | 155 µs | 474 µs | 4.5 KiB | 6,699 |

### `hashRequirementFields`

**Why we benchmark it.** It fingerprints the fields of a record that a policy requires. So a record that changed after review can be told from one that did not.

**What poor performance would mean.** Slower review checks for every record in proportion to how many fields a policy requires.

**Expected growth: O(n).** Each field's value is read once and the whole list is hashed once, so cost is proportional to the number of fields.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| fields | swept | The tier axis: fields hashed. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which reads and writes a registry.

**Measured: O(n)** (exponent 0.97, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 12.4 µs | 14.7 µs | 12.7 µs | 3.7 KiB | 80,450 |
| 40 | 17.9 µs | 19.9 µs | 18.2 µs | 6.3 KiB | 55,758 |
| 80 | 31.0 µs | 32.4 µs | 96.9 µs | 11.6 KiB | 32,255 |
| 160 | 51.6 µs | 57.6 µs | 193 µs | 22.3 KiB | 19,362 |
| 320 | 87.2 µs | 100 µs | 282 µs | 45.0 KiB | 11,469 |
| 640 | 161 µs | 181 µs | 476 µs | 92.0 KiB | 6,211 |
| 1280 | 300 µs | 319 µs | 818 µs | 191.5 KiB | 3,335 |
| 2560 | 562 µs | 581 µs | 1.40 ms | 360.0 KiB | 1,779 |
| 5120 | 1.29 ms | 1.37 ms | 2.93 ms | 685.2 KiB | 777 |
| 10240 | 2.26 ms | 2.31 ms | 3.97 ms | 1.3 MiB | 442 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 640 entrys** (whole operation: 2.74 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 1.90 ms | 1.90 ms | 69% |
| `load-exception-registry` | 1 | 602 µs | 602 µs | 22% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 247 µs | 9.0% |

**At 10240 entrys** (whole operation: 43.7 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 31.3 ms | 31.3 ms | 72% |
| `load-exception-registry` | 1 | 7.71 ms | 7.71 ms | 18% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 4.74 ms | 11% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time. Override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-23T15:56:14.537Z` → `2026-12-23T15:57:16.852Z` (62 s), ci: CI (run 51369999755)
- Machine: AMD EPYC 7763 64-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `bc46f7ff5ebe1f1e72b82f63ad7cd8cf3a2abf75` on `feat/mutation-queue-lease`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 entrys: One entry of the main input a helper reads, writes or judges: an exception record, a finding, a rule of a policy config, a requirement field or a classification. Each function says which. 640 is a very large registry.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware. They also show how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

