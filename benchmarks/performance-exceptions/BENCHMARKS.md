# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **640 entrys** per operation, routing the work through `repo-contract` adds **2.05 ms** per operation compared with a bare-minimum baseline (**273% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 1.02). At list prices that is on the order of **~$0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (640 entrys) | Largest (10240 entrys) |
| --- | --- | --- |
| Added latency per operation | 2.05 ms | 37.5 ms |
| Added latency, relative to baseline | 273% | 402% |
| Added CPU time per operation | 1.78 ms | 37.9 ms |
| Added memory per operation (heap delta) | 1.5 MiB | 23.8 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 488 ops/s | 27 ops/s |

## 1. End-to-end: the package's total impact

Shows what a check pays, once per run, to read an exception registry, reconcile it with what the check found and write it back, compared with the bare minimum of parsing the file and matching ids by hand. It is pure in-memory work, paid by every check that keeps a registry.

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
| 20 | 42.1 µs | 300 µs | 258 µs | 612% | 726 µs | $0.00054 – $0.0082 |
| 40 | 69.5 µs | 411 µs | 341 µs | 492% | 1.23 ms | $0.00071 – $0.014 |
| 80 | 121 µs | 572 µs | 451 µs | 371% | 1.90 ms | $0.00094 – $0.021 |
| 160 | 230 µs | 843 µs | 612 µs | 266% | 2.10 ms | $0.0013 – $0.024 |
| 320 | 448 µs | 1.44 ms | 995 µs | 222% | 1.52 ms | $0.0021 – $0.017 |
| 640 | 750 µs | 2.79 ms | 2.05 ms | 273% | 1.78 ms | $0.0043 – $0.020 |
| 1280 | 1.25 ms | 5.20 ms | 3.94 ms | 315% | 3.65 ms | $0.0082 – $0.041 |
| 2560 | 2.32 ms | 10.6 ms | 8.31 ms | 358% | 8.23 ms | $0.017 – $0.092 |
| 5120 | 4.67 ms | 22.2 ms | 17.6 ms | 376% | 17.5 ms | $0.037 – $0.197 |
| 10240 | 9.34 ms | 46.8 ms | 37.5 ms | 402% | 37.9 ms | $0.078 – $0.426 |

**How the total grows:** O(n) (linear), exponent 1.02 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 640 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `reconcileExceptions` | entry | O(n) | O(n) | ✅ matches | 362 µs | 4.20 ms |
| `reconcileExceptions` | existing-records | O(n) | O(n log n) | 🟡 close (neighbouring class) | 56.7 µs | 1.37 ms |
| `loadExceptionRegistry` | entry | O(n) | O(n) | ✅ matches | 681 µs | 7.56 ms |
| `writeExceptionRegistry` | entry | O(n log n) | O(n) | 🟡 close (neighbouring class) | 1.92 ms | 32.3 ms |
| `resolveExceptionPolicy` (glob-match) | entry | O(n) | O(n) | ✅ matches | 40.0 ms | 599 ms |
| `resolveExceptionPolicy` (every-category) | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 154 µs | 4.72 ms |
| `evaluateExceptionRecord` | entry | O(n) | O(n) | ✅ matches | 71.5 ms | 1.14 s |
| `evaluateExceptionRecord` | rules | O(n) | O(n) | ✅ matches | 36.4 ms | 588 ms |
| `validateExceptionPolicyConfig` | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 85.2 µs | 3.58 ms |
| `validateExceptionPolicyConfig` | valid-requirements | O(n) | O(n) | ✅ matches | 13.3 µs | 152 µs |
| `hashRequirementFields` | entry | O(n) | O(n) | ✅ matches | 159 µs | 2.26 ms |

### `reconcileExceptions`

**Why we benchmark it.** Every check that keeps an exception registry reconciles it with what it found on every run, so its cost is paid by every contract run that has exceptions.

**What poor performance would mean.** Slower runs in proportion to the registry and the findings, and a quadratic match would punish the repositories with the most exceptions.

**Expected growth: O(n).** It indexes the existing records by id in a Map and looks each finding up once, so cost is proportional to the findings plus the records.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| findings | swept | The tier axis: findings to match. |
| existing-records | swept | How many records the registry already holds. |
| match rate | fixed at "findings carry the even ids 0, 2, 4 ...; each one below the registry's size matches a record" | Matched findings reuse a record; the rest create a stub. With the registry at its base size of 640 records at most 320 findings match (half of them at 640 findings); on the registry sweep, every finding matches once the registry holds twice as many records. |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Called once per run, between reading and writing the registry, but not attributed: the end-to-end run reconciles a registry in which every finding matches, while this benchmark holds the registry at 640 records with only some findings matching, so its time would misstate that share.

**Measured: O(n)** (exponent 0.90, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 112 µs | 166 µs | 405 µs | 115.6 KiB | 8,951 |
| 40 | 78.2 µs | 120 µs | 293 µs | 99.2 KiB | 12,784 |
| 80 | 72.8 µs | 78.2 µs | 217 µs | 120.4 KiB | 13,735 |
| 160 | 104 µs | 106 µs | 316 µs | 159.3 KiB | 9,644 |
| 320 | 140 µs | 145 µs | 395 µs | 237.1 KiB | 7,156 |
| 640 | 362 µs | 595 µs | 1.09 ms | 656.2 KiB | 2,761 |
| 1280 | 528 µs | 588 µs | 1.29 ms | 1.0 MiB | 1,895 |
| 2560 | 1.04 ms | 1.08 ms | 2.55 ms | 2.1 MiB | 959 |
| 5120 | 2.07 ms | 2.10 ms | 3.55 ms | 4.3 MiB | 482 |
| 10240 | 4.20 ms | 4.32 ms | 5.49 ms | 8.6 MiB | 238 |

##### Varying `existing-records`

How many records the registry already holds.

**Expected: O(n).** Each existing record is indexed once and checked for staleness once.

**Measured: O(n log n)** (exponent 1.14, 10 sizes): 🟡 close (neighbouring class).

| existing-records | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 11.3 µs | 12.1 µs | 44.8 µs | 17.0 KiB | 88,503 |
| 40 | 11.3 µs | 12.0 µs | 43.2 µs | 16.3 KiB | 88,542 |
| 80 | 14.1 µs | 15.1 µs | 51.7 µs | 20.5 KiB | 70,738 |
| 160 | 19.9 µs | 21.5 µs | 68.8 µs | 28.6 KiB | 50,182 |
| 320 | 31.8 µs | 35.9 µs | 105 µs | 48.2 KiB | 31,472 |
| 640 | 56.7 µs | 59.6 µs | 176 µs | 86.8 KiB | 17,640 |
| 1280 | 126 µs | 131 µs | 383 µs | 168.3 KiB | 7,960 |
| 2560 | 233 µs | 258 µs | 641 µs | 329.7 KiB | 4,300 |
| 5120 | 599 µs | 646 µs | 1.51 ms | 634.3 KiB | 1,671 |
| 10240 | 1.37 ms | 1.41 ms | 3.53 ms | 1.3 MiB | 729 |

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

**Measured: O(n)** (exponent 0.89, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 237 µs | 281 µs | 820 µs | 12.4 KiB | 4,211 |
| 40 | 227 µs | 301 µs | 586 µs | 18.1 KiB | 4,397 |
| 80 | 174 µs | 189 µs | 356 µs | 29.6 KiB | 5,748 |
| 160 | 263 µs | 388 µs | 972 µs | 53.9 KiB | 3,809 |
| 320 | 342 µs | 425 µs | 827 µs | 101.1 KiB | 2,922 |
| 640 | 681 µs | 736 µs | 1.30 ms | 196.5 KiB | 1,469 |
| 1280 | 1.21 ms | 1.42 ms | 2.66 ms | 387.4 KiB | 826 |
| 2560 | 2.33 ms | 2.74 ms | 3.73 ms | 767.4 KiB | 430 |
| 5120 | 4.63 ms | 4.94 ms | 6.28 ms | 1.5 MiB | 216 |
| 10240 | 7.56 ms | 9.21 ms | 9.63 ms | 3.0 MiB | 132 |

### `writeExceptionRegistry`

**Why we benchmark it.** Every check that reconciles a registry writes it back when it changed.

**What poor performance would mean.** Slower runs whenever a registry changes, in proportion to its size.

**Expected growth: O(n log n).** Each record's keys are put in canonical order and the whole registry is serialized once, so cost grows a little faster than the number of records.

**Variables that could change its cost**

| Variable | How it is handled | What it is |
| --- | --- | --- |
| records | swept | The tier axis: records written. |
| filesystem | fixed at "an in-memory stand-in" | A real disk adds its own latency; the benchmark isolates the package's own work, as the standard asks (no real I/O). |
| runtime | fixed at "Node (V8)" | Measured on Node only. |

**In the end-to-end run:** Once per run, after reconciling, when the registry changed.

**Measured: O(n)** (exponent 1.01, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 93.2 µs | 115 µs | 344 µs | 44.5 KiB | 10,731 |
| 40 | 149 µs | 169 µs | 451 µs | 83.3 KiB | 6,722 |
| 80 | 278 µs | 313 µs | 781 µs | 162.0 KiB | 3,602 |
| 160 | 518 µs | 538 µs | 1.26 ms | 319.5 KiB | 1,931 |
| 320 | 1.03 ms | 1.09 ms | 2.53 ms | 634.7 KiB | 973 |
| 640 | 1.92 ms | 2.04 ms | 3.43 ms | 1.2 MiB | 520 |
| 1280 | 3.60 ms | 3.69 ms | 5.22 ms | 2.5 MiB | 278 |
| 2560 | 6.98 ms | 7.10 ms | 8.73 ms | 4.9 MiB | 143 |
| 5120 | 14.1 ms | 14.4 ms | 16.1 ms | 9.8 MiB | 71 |
| 10240 | 32.3 ms | 32.5 ms | 35.0 ms | 19.7 MiB | 31 |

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

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 2.00 ms | 2.37 ms | 4.29 ms | 652.9 KiB | 501 |
| 40 | 2.56 ms | 3.97 ms | 4.10 ms | 1.3 MiB | 390 |
| 80 | 4.84 ms | 6.61 ms | 6.35 ms | 2.6 MiB | 206 |
| 160 | 9.48 ms | 12.1 ms | 11.0 ms | 5.3 MiB | 105 |
| 320 | 19.6 ms | 24.9 ms | 21.5 ms | 10.6 MiB | 51 |
| 640 | 40.0 ms | 40.7 ms | 44.4 ms | 21.5 MiB | 25 |
| 1280 | 72.6 ms | 73.7 ms | 74.8 ms | 43.7 MiB | 14 |
| 2560 | 146 ms | 151 ms | 149 ms | 25.9 MiB | 7 |
| 5120 | 302 ms | 303 ms | 313 ms | 54.2 MiB | 3 |
| 10240 | 599 ms | 602 ms | 611 ms | 47.0 MiB | 2 |

#### Variant `every-category`

The category is `*`: every rule is combined with the stricter-of rule.

**Measured: O(n log n)** (exponent 1.19, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 7.72 µs | 9.05 µs | 7.81 µs | 7.4 KiB | 129,576 |
| 40 | 11.7 µs | 14.2 µs | 41.5 µs | 14.0 KiB | 85,309 |
| 80 | 21.7 µs | 25.4 µs | 70.9 µs | 27.3 KiB | 46,126 |
| 160 | 41.0 µs | 45.6 µs | 127 µs | 53.9 KiB | 24,363 |
| 320 | 77.2 µs | 91.0 µs | 232 µs | 107.0 KiB | 12,951 |
| 640 | 154 µs | 183 µs | 461 µs | 213.3 KiB | 6,500 |
| 1280 | 538 µs | 588 µs | 1.33 ms | 516.0 KiB | 1,859 |
| 2560 | 1.08 ms | 1.20 ms | 2.66 ms | 1.0 MiB | 923 |
| 5120 | 2.23 ms | 2.58 ms | 3.87 ms | 2.1 MiB | 449 |
| 10240 | 4.72 ms | 6.70 ms | 6.90 ms | 4.2 MiB | 212 |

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

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 2.80 ms | 4.08 ms | 4.77 ms | 1.2 MiB | 357 |
| 40 | 5.04 ms | 8.10 ms | 7.01 ms | 2.5 MiB | 198 |
| 80 | 9.69 ms | 16.3 ms | 11.7 ms | 5.0 MiB | 103 |
| 160 | 18.1 ms | 24.7 ms | 20.2 ms | 10.0 MiB | 55 |
| 320 | 35.9 ms | 36.0 ms | 37.9 ms | 20.0 MiB | 28 |
| 640 | 71.5 ms | 78.4 ms | 73.4 ms | 40.1 MiB | 14 |
| 1280 | 147 ms | 149 ms | 149 ms | 16.1 MiB | 7 |
| 2560 | 285 ms | 287 ms | 287 ms | 32.3 MiB | 4 |
| 5120 | 565 ms | 568 ms | 568 ms | 707.4 KiB | 2 |
| 10240 | 1.14 s | 1.14 s | 1.14 s | 1.4 MiB | 1 |

##### Varying `rules`

How many rules the policy group has.

**Expected: O(n).** Each classification scans the group's rules once.

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| rules | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.50 ms | 1.52 ms | 3.44 ms | 645.7 KiB | 669 |
| 40 | 2.60 ms | 2.65 ms | 4.58 ms | 1.3 MiB | 384 |
| 80 | 4.81 ms | 4.95 ms | 6.78 ms | 2.5 MiB | 208 |
| 160 | 9.27 ms | 9.36 ms | 11.2 ms | 5.2 MiB | 108 |
| 320 | 18.3 ms | 19.4 ms | 20.3 ms | 10.6 MiB | 55 |
| 640 | 36.4 ms | 36.5 ms | 38.4 ms | 21.4 MiB | 28 |
| 1280 | 72.2 ms | 73.4 ms | 74.3 ms | 43.6 MiB | 14 |
| 2560 | 146 ms | 147 ms | 148 ms | 25.7 MiB | 7 |
| 5120 | 294 ms | 295 ms | 297 ms | 53.9 MiB | 3 |
| 10240 | 588 ms | 591 ms | 592 ms | 46.2 MiB | 2 |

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

**Measured: O(n log n)** (exponent 1.28, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 5.80 µs | 14.6 µs | 5.95 µs | 9.3 KiB | 172,430 |
| 40 | 7.50 µs | 9.03 µs | 29.3 µs | 8.4 KiB | 133,252 |
| 80 | 12.5 µs | 15.7 µs | 43.2 µs | 16.2 KiB | 79,749 |
| 160 | 23.4 µs | 24.3 µs | 75.8 µs | 31.8 KiB | 42,787 |
| 320 | 43.9 µs | 52.3 µs | 134 µs | 63.1 KiB | 22,776 |
| 640 | 85.2 µs | 89.3 µs | 259 µs | 127.7 KiB | 11,741 |
| 1280 | 440 µs | 460 µs | 1.22 ms | 340.8 KiB | 2,274 |
| 2560 | 804 µs | 816 µs | 1.61 ms | 694.2 KiB | 1,244 |
| 5120 | 1.73 ms | 1.76 ms | 3.40 ms | 1.3 MiB | 578 |
| 10240 | 3.58 ms | 3.67 ms | 5.43 ms | 2.7 MiB | 280 |

##### Varying `valid-requirements`

How many requirement names are valid.

**Expected: O(n).** Each requirement is looked up by scanning the list of valid names.

**Measured: O(n)** (exponent 0.88, 10 sizes): ✅ matches.

| valid-requirements | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 4.40 µs | 4.59 µs | 13.9 µs | 4.5 KiB | 227,051 |
| 40 | 4.77 µs | 4.96 µs | 15.0 µs | 4.5 KiB | 209,696 |
| 80 | 5.57 µs | 5.81 µs | 22.5 µs | 4.5 KiB | 179,452 |
| 160 | 6.53 µs | 7.25 µs | 24.9 µs | 4.5 KiB | 153,125 |
| 320 | 8.89 µs | 9.32 µs | 32.4 µs | 4.5 KiB | 112,498 |
| 640 | 13.3 µs | 14.0 µs | 45.1 µs | 4.5 KiB | 75,293 |
| 1280 | 22.1 µs | 23.0 µs | 71.3 µs | 4.5 KiB | 45,244 |
| 2560 | 40.4 µs | 41.6 µs | 126 µs | 4.5 KiB | 24,728 |
| 5120 | 75.7 µs | 78.7 µs | 237 µs | 4.5 KiB | 13,216 |
| 10240 | 152 µs | 166 µs | 488 µs | 4.5 KiB | 6,564 |

### `hashRequirementFields`

**Why we benchmark it.** It fingerprints the fields of a record that a policy requires, so a record that changed after review can be told from one that did not.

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
| 20 | 12.4 µs | 14.1 µs | 12.6 µs | 3.6 KiB | 80,811 |
| 40 | 18.3 µs | 19.6 µs | 18.5 µs | 6.3 KiB | 54,769 |
| 80 | 31.2 µs | 33.0 µs | 103 µs | 11.7 KiB | 32,092 |
| 160 | 56.6 µs | 61.3 µs | 224 µs | 22.4 KiB | 17,673 |
| 320 | 88.6 µs | 106 µs | 282 µs | 45.0 KiB | 11,292 |
| 640 | 159 µs | 190 µs | 468 µs | 92.1 KiB | 6,279 |
| 1280 | 299 µs | 318 µs | 819 µs | 191.5 KiB | 3,340 |
| 2560 | 568 µs | 765 µs | 1.40 ms | 360.0 KiB | 1,760 |
| 5120 | 1.28 ms | 1.33 ms | 2.89 ms | 685.3 KiB | 784 |
| 10240 | 2.26 ms | 2.34 ms | 3.96 ms | 1.3 MiB | 443 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 640 entrys** (whole operation: 2.79 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 1.92 ms | 1.92 ms | 69% |
| `load-exception-registry` | 1 | 681 µs | 681 µs | 24% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 184 µs | 6.6% |

**At 10240 entrys** (whole operation: 46.8 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 32.3 ms | 32.3 ms | 69% |
| `load-exception-registry` | 1 | 7.56 ms | 7.56 ms | 16% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 7.02 ms | 15% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-28T09:48:59.589Z` → `2026-12-28T09:50:01.814Z` (62 s), ci: CI (run 52265679829)
- Machine: AMD EPYC 7763 64-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `649cd67e5bb494505e675f121d134c1df66e4e66` on `dependabot/npm_and_yarn/dev-dependencies-63ba07f656`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 entrys: One entry of the main input a helper reads, writes or judges: an exception record, a finding, a rule of a policy config, a requirement field or a classification. Each function says which. 640 is a very large registry.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

