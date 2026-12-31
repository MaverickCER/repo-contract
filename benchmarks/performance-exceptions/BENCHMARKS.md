# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **640 entrys** per operation, routing the work through `repo-contract` adds **1.83 ms** per operation. Against a bare-minimum baseline, that is **255% of the baseline**. Overall, it grows O(n) with workload size (measured exponent 0.98). At list prices that is on the order of **~$0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (640 entrys) | Largest (10240 entrys) |
| --- | --- | --- |
| Added latency per operation | 1.83 ms | 29.3 ms |
| Added latency, relative to baseline | 255% | 358% |
| Added CPU time per operation | 1.53 ms | 30.0 ms |
| Added memory per operation (heap delta) | 1.4 MiB | 23.2 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 548 ops/s | 34 ops/s |
| Shipped code parsed at every cold start (gzip) | 7.7 KiB | 7.7 KiB |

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
| 20 | 44.1 µs | 393 µs | 330 µs | 750% | 986 µs | $0.00069 – $0.011 |
| 40 | 66.8 µs | 449 µs | 386 µs | 578% | 1.66 ms | $0.0008 – $0.019 |
| 80 | 110 µs | 613 µs | 503 µs | 456% | 2.39 ms | $0.001 – $0.027 |
| 160 | 206 µs | 1.09 ms | 882 µs | 427% | 2.52 ms | $0.0018 – $0.028 |
| 320 | 389 µs | 1.56 ms | 1.16 ms | 298% | 2.80 ms | $0.0024 – $0.031 |
| 640 | 716 µs | 2.53 ms | 1.83 ms | 255% | 1.53 ms | $0.0038 – $0.017 |
| 1280 | 1.18 ms | 4.55 ms | 3.35 ms | 285% | 2.98 ms | $0.007 – $0.034 |
| 2560 | 2.14 ms | 9.30 ms | 7.22 ms | 337% | 7.18 ms | $0.015 – $0.081 |
| 5120 | 4.00 ms | 18.3 ms | 14.3 ms | 359% | 15.1 ms | $0.030 – $0.170 |
| 10240 | 8.18 ms | 37.5 ms | 29.3 ms | 358% | 30.0 ms | $0.061 – $0.337 |

**How the total grows:** O(n) (linear), exponent 0.98 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 640 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `reconcileExceptions` | entry | O(n) | O(n) | ✅ matches | 390 µs | 3.91 ms |
| `reconcileExceptions` | existing-records | O(n) | O(n log n) | 🟡 close (neighbouring class) | 68.2 µs | 1.39 ms |
| `loadExceptionRegistry` | entry | O(n) | O(n) | ✅ matches | 965 µs | 10.2 ms |
| `writeExceptionRegistry` | entry | O(n log n) | O(n) | 🟡 close (neighbouring class) | 1.43 ms | 22.7 ms |
| `resolveExceptionPolicy` (glob-match) | entry | O(n) | O(n) | ✅ matches | 4.70 ms | 79.9 ms |
| `resolveExceptionPolicy` (every-category) | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 146 µs | 4.39 ms |
| `evaluateExceptionRecord` | entry | O(n) | O(n) | ✅ matches | 8.27 ms | 127 ms |
| `evaluateExceptionRecord` | rules | O(n) | O(n) | ✅ matches | 4.65 ms | 74.7 ms |
| `validateExceptionPolicyConfig` | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 83.5 µs | 3.47 ms |
| `validateExceptionPolicyConfig` | valid-requirements | O(n) | O(n) | ✅ matches | 13.5 µs | 144 µs |
| `hashRequirementFields` | entry | O(n) | O(n) | ✅ matches | 158 µs | 2.14 ms |

### reconcileExceptions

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

**Measured: O(n)** (exponent 0.86, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 110 µs | 153 µs | 432 µs | 115.4 KiB | 9,063 |
| 40 | 82.7 µs | 86.5 µs | 207 µs | 99.2 KiB | 12,092 |
| 80 | 92.6 µs | 97.1 µs | 348 µs | 118.5 KiB | 10,801 |
| 160 | 121 µs | 127 µs | 457 µs | 159.8 KiB | 8,288 |
| 320 | 165 µs | 173 µs | 577 µs | 237.4 KiB | 6,053 |
| 640 | 390 µs | 575 µs | 1.37 ms | 656.1 KiB | 2,566 |
| 1280 | 538 µs | 566 µs | 1.51 ms | 1.0 MiB | 1,860 |
| 2560 | 1.05 ms | 1.09 ms | 2.88 ms | 2.1 MiB | 954 |
| 5120 | 2.02 ms | 2.08 ms | 3.84 ms | 4.3 MiB | 496 |
| 10240 | 3.91 ms | 4.07 ms | 5.65 ms | 8.6 MiB | 256 |

#### Varying existing-records

How many records the registry already holds.

**Expected: O(n).** Each existing record is indexed once and checked for staleness once.

**Measured: O(n log n)** (exponent 1.10, 10 sizes): 🟡 close (neighbouring class).

| existing-records | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 11.4 µs | 12.0 µs | 11.7 µs | 17.0 KiB | 87,485 |
| 40 | 11.8 µs | 12.6 µs | 12.1 µs | 16.3 KiB | 84,420 |
| 80 | 15.5 µs | 16.5 µs | 27.1 µs | 20.5 KiB | 64,639 |
| 160 | 22.8 µs | 23.9 µs | 72.9 µs | 28.6 KiB | 43,862 |
| 320 | 37.8 µs | 39.5 µs | 154 µs | 48.4 KiB | 26,431 |
| 640 | 68.2 µs | 71.5 µs | 249 µs | 86.8 KiB | 14,659 |
| 1280 | 129 µs | 139 µs | 425 µs | 166.1 KiB | 7,741 |
| 2560 | 285 µs | 298 µs | 1.02 ms | 335.9 KiB | 3,513 |
| 5120 | 642 µs | 684 µs | 1.84 ms | 634.3 KiB | 1,558 |
| 10240 | 1.39 ms | 1.48 ms | 4.22 ms | 1.3 MiB | 717 |

### loadExceptionRegistry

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

**Measured: O(n)** (exponent 0.85, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 334 µs | 407 µs | 1.08 ms | 15.1 KiB | 2,998 |
| 40 | 138 µs | 215 µs | 498 µs | 23.0 KiB | 7,249 |
| 80 | 185 µs | 199 µs | 682 µs | 39.9 KiB | 5,417 |
| 160 | 295 µs | 400 µs | 946 µs | 73.8 KiB | 3,391 |
| 320 | 582 µs | 703 µs | 1.48 ms | 141.7 KiB | 1,719 |
| 640 | 965 µs | 1.37 ms | 3.00 ms | 277.7 KiB | 1,036 |
| 1280 | 1.80 ms | 1.96 ms | 3.45 ms | 547.7 KiB | 555 |
| 2560 | 3.10 ms | 3.47 ms | 5.05 ms | 1.1 MiB | 323 |
| 5120 | 5.91 ms | 6.22 ms | 8.01 ms | 2.1 MiB | 169 |
| 10240 | 10.2 ms | 11.6 ms | 12.7 ms | 4.3 MiB | 98 |

### writeExceptionRegistry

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

**Measured: O(n)** (exponent 0.99, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 70.3 µs | 84.1 µs | 128 µs | 48.5 KiB | 14,231 |
| 40 | 108 µs | 120 µs | 394 µs | 75.4 KiB | 9,257 |
| 80 | 202 µs | 215 µs | 704 µs | 146.1 KiB | 4,947 |
| 160 | 399 µs | 431 µs | 1.41 ms | 299.5 KiB | 2,508 |
| 320 | 663 µs | 736 µs | 1.68 ms | 595.9 KiB | 1,508 |
| 640 | 1.43 ms | 1.57 ms | 3.49 ms | 1.1 MiB | 701 |
| 1280 | 2.50 ms | 2.73 ms | 4.61 ms | 2.2 MiB | 399 |
| 2560 | 4.77 ms | 4.97 ms | 7.05 ms | 4.5 MiB | 210 |
| 5120 | 9.55 ms | 9.86 ms | 12.3 ms | 8.9 MiB | 105 |
| 10240 | 22.7 ms | 23.0 ms | 26.3 ms | 17.8 MiB | 44 |

### resolveExceptionPolicy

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

#### Variant glob-match

The category matches one glob rule.

**Measured: O(n)** (exponent 1.02, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 488 µs | 567 µs | 1.61 ms | 178.2 KiB | 2,050 |
| 40 | 476 µs | 648 µs | 1.50 ms | 356.2 KiB | 2,103 |
| 80 | 731 µs | 1.20 ms | 1.78 ms | 689.9 KiB | 1,369 |
| 160 | 1.38 ms | 2.33 ms | 3.45 ms | 1.4 MiB | 726 |
| 320 | 2.50 ms | 2.62 ms | 4.60 ms | 2.8 MiB | 399 |
| 640 | 4.70 ms | 5.83 ms | 6.96 ms | 5.6 MiB | 213 |
| 1280 | 9.44 ms | 9.85 ms | 12.2 ms | 11.6 MiB | 106 |
| 2560 | 19.1 ms | 24.1 ms | 22.0 ms | 23.7 MiB | 52 |
| 5120 | 38.9 ms | 39.6 ms | 42.6 ms | 47.9 MiB | 26 |
| 10240 | 79.9 ms | 80.7 ms | 89.1 ms | 32.8 MiB | 13 |

#### Variant every-category

The category is `*`: every rule is combined with the stricter-of rule.

**Measured: O(n log n)** (exponent 1.17, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 6.88 µs | 8.46 µs | 7.24 µs | 7.4 KiB | 145,262 |
| 40 | 11.7 µs | 12.6 µs | 18.7 µs | 14.0 KiB | 85,544 |
| 80 | 21.2 µs | 22.9 µs | 84.0 µs | 27.3 KiB | 47,149 |
| 160 | 39.2 µs | 43.2 µs | 142 µs | 53.9 KiB | 25,527 |
| 320 | 75.4 µs | 83.9 µs | 260 µs | 107.0 KiB | 13,271 |
| 640 | 146 µs | 173 µs | 487 µs | 213.3 KiB | 6,842 |
| 1280 | 555 µs | 580 µs | 1.63 ms | 516.0 KiB | 1,800 |
| 2560 | 1.12 ms | 1.26 ms | 3.26 ms | 1.0 MiB | 894 |
| 5120 | 2.07 ms | 2.24 ms | 4.23 ms | 2.1 MiB | 483 |
| 10240 | 4.39 ms | 4.65 ms | 7.19 ms | 4.2 MiB | 228 |

### evaluateExceptionRecord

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

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 474 µs | 517 µs | 1.76 ms | 340.9 KiB | 2,110 |
| 40 | 746 µs | 818 µs | 2.08 ms | 678.7 KiB | 1,340 |
| 80 | 1.49 ms | 1.60 ms | 4.13 ms | 1.3 MiB | 672 |
| 160 | 2.51 ms | 3.66 ms | 5.17 ms | 2.6 MiB | 398 |
| 320 | 4.52 ms | 4.71 ms | 7.22 ms | 5.3 MiB | 221 |
| 640 | 8.27 ms | 8.58 ms | 11.0 ms | 10.4 MiB | 121 |
| 1280 | 16.1 ms | 16.4 ms | 19.0 ms | 20.9 MiB | 62 |
| 2560 | 31.6 ms | 32.3 ms | 34.7 ms | 41.7 MiB | 32 |
| 5120 | 63.4 ms | 64.7 ms | 66.7 ms | 19.5 MiB | 16 |
| 10240 | 127 ms | 128 ms | 131 ms | 39.0 MiB | 8 |

#### Varying rules

How many rules the policy group has.

**Expected: O(n).** Each classification scans the group's rules once.

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| rules | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 219 µs | 233 µs | 752 µs | 167.2 KiB | 4,558 |
| 40 | 468 µs | 495 µs | 1.72 ms | 338.8 KiB | 2,138 |
| 80 | 740 µs | 779 µs | 2.09 ms | 679.2 KiB | 1,351 |
| 160 | 1.48 ms | 1.56 ms | 4.13 ms | 1.4 MiB | 677 |
| 320 | 2.54 ms | 2.67 ms | 5.23 ms | 2.8 MiB | 394 |
| 640 | 4.65 ms | 4.86 ms | 7.38 ms | 5.6 MiB | 215 |
| 1280 | 9.20 ms | 9.87 ms | 12.0 ms | 11.5 MiB | 109 |
| 2560 | 18.4 ms | 18.9 ms | 21.5 ms | 23.5 MiB | 54 |
| 5120 | 37.2 ms | 38.9 ms | 40.9 ms | 47.5 MiB | 27 |
| 10240 | 74.7 ms | 75.5 ms | 79.0 ms | 31.9 MiB | 13 |

### validateExceptionPolicyConfig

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
| 20 | 5.56 µs | 12.2 µs | 5.72 µs | 9.3 KiB | 179,941 |
| 40 | 7.06 µs | 8.38 µs | 8.19 µs | 8.4 KiB | 141,627 |
| 80 | 12.8 µs | 13.3 µs | 51.4 µs | 16.2 KiB | 78,178 |
| 160 | 23.1 µs | 24.1 µs | 89.3 µs | 31.8 KiB | 43,328 |
| 320 | 43.2 µs | 46.5 µs | 157 µs | 63.1 KiB | 23,131 |
| 640 | 83.5 µs | 87.7 µs | 290 µs | 127.5 KiB | 11,980 |
| 1280 | 461 µs | 476 µs | 1.52 ms | 340.8 KiB | 2,170 |
| 2560 | 830 µs | 864 µs | 1.92 ms | 694.2 KiB | 1,205 |
| 5120 | 1.75 ms | 1.79 ms | 3.95 ms | 1.3 MiB | 572 |
| 10240 | 3.47 ms | 3.56 ms | 5.89 ms | 2.7 MiB | 288 |

#### Varying valid-requirements

How many requirement names are valid.

**Expected: O(n).** Each requirement is looked up by scanning the list of valid names.

**Measured: O(n)** (exponent 0.86, 10 sizes): ✅ matches.

| valid-requirements | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 3.93 µs | 4.20 µs | 3.97 µs | 4.5 KiB | 254,382 |
| 40 | 4.22 µs | 4.41 µs | 4.28 µs | 4.5 KiB | 236,782 |
| 80 | 4.92 µs | 5.25 µs | 4.97 µs | 4.5 KiB | 203,351 |
| 160 | 6.04 µs | 6.59 µs | 6.18 µs | 4.5 KiB | 165,683 |
| 320 | 8.72 µs | 9.00 µs | 14.4 µs | 4.5 KiB | 114,654 |
| 640 | 13.5 µs | 14.1 µs | 45.8 µs | 4.5 KiB | 74,261 |
| 1280 | 22.1 µs | 24.3 µs | 86.8 µs | 4.5 KiB | 45,336 |
| 2560 | 39.5 µs | 41.5 µs | 149 µs | 4.5 KiB | 25,297 |
| 5120 | 75.4 µs | 79.4 µs | 273 µs | 4.5 KiB | 13,261 |
| 10240 | 144 µs | 153 µs | 517 µs | 4.5 KiB | 6,928 |

### hashRequirementFields

**Why we benchmark it.** It fingerprints the fields of a record that a policy requires. So a record that changed after review can be told from one that did not.

**What poor performance would mean.** Slower review checks for every record in proportion to how many fields a policy requires.

**Expected growth: O(n).** Each field's value is read once and the whole list is hashed once, so cost is proportional to the number of fields.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| fields | swept | The tier axis: fields hashed. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Not part of the end-to-end operation, which reads and writes a registry.

**Measured: O(n)** (exponent 0.96, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 13.1 µs | 15.8 µs | 13.5 µs | 3.7 KiB | 76,349 |
| 40 | 17.8 µs | 19.6 µs | 18.1 µs | 6.3 KiB | 56,127 |
| 80 | 28.0 µs | 31.9 µs | 29.2 µs | 11.7 KiB | 35,665 |
| 160 | 48.0 µs | 51.3 µs | 84.8 µs | 22.3 KiB | 20,838 |
| 320 | 86.0 µs | 91.9 µs | 344 µs | 45.0 KiB | 11,634 |
| 640 | 158 µs | 170 µs | 573 µs | 92.1 KiB | 6,345 |
| 1280 | 295 µs | 319 µs | 991 µs | 191.5 KiB | 3,385 |
| 2560 | 548 µs | 624 µs | 1.63 ms | 360.9 KiB | 1,824 |
| 5120 | 1.23 ms | 1.33 ms | 3.40 ms | 683.6 KiB | 814 |
| 10240 | 2.14 ms | 2.23 ms | 4.41 ms | 1.3 MiB | 468 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 640 entrys** (whole operation: 2.53 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 1.43 ms | 1.43 ms | 56% |
| `load-exception-registry` | 1 | 965 µs | 965 µs | 38% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 134 µs | 5.3% |

**At 10240 entrys** (whole operation: 37.5 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 22.7 ms | 22.7 ms | 61% |
| `load-exception-registry` | 1 | 10.2 ms | 10.2 ms | 27% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 4.62 ms | 12% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time. Override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-31T21:52:48.737Z` → `2026-12-31T21:53:27.283Z` (39 s), ci: CI (run 53041470117)
- Machine: INTEL(R) XEON(R) PLATINUM 8573C, 4 logical core(s) (2 physical), 15982 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `43a3eaa003c81667a40295e5916d58cbf73a07de` on `feat/mutation-queue-lease`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 entrys: One entry of the main input a helper reads, writes or judges. An exception record, a finding, a rule of a policy config, a requirement field or a classification. Each function says which. 640 is a very large registry.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware. They also show how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

