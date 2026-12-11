# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **640 entrys** per operation, routing the work through `repo-contract` adds **1.96 ms** per operation compared with a bare-minimum baseline (**261% of the baseline**). Overall, it grows O(n) with workload size (measured exponent 1.04). At list prices that is on the order of **~$0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (640 entrys) | Largest (10240 entrys) |
| --- | --- | --- |
| Added latency per operation | 1.96 ms | 38.8 ms |
| Added latency, relative to baseline | 261% | 413% |
| Added CPU time per operation | 1.95 ms | 38.2 ms |
| Added memory per operation (heap delta) | 1.5 MiB | 23.8 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 511 ops/s | 26 ops/s |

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
| 20 | 47.1 µs | 429 µs | 376 µs | 799% | 1.41 ms | $0.00078 – $0.016 |
| 40 | 73.1 µs | 472 µs | 399 µs | 546% | 1.71 ms | $0.00083 – $0.019 |
| 80 | 125 µs | 591 µs | 467 µs | 372% | 1.95 ms | $0.00097 – $0.022 |
| 160 | 233 µs | 899 µs | 663 µs | 284% | 2.15 ms | $0.0014 – $0.024 |
| 320 | 456 µs | 1.48 ms | 1.03 ms | 226% | 1.18 ms | $0.0021 – $0.013 |
| 640 | 749 µs | 2.70 ms | 1.96 ms | 261% | 1.95 ms | $0.0041 – $0.022 |
| 1280 | 1.28 ms | 5.19 ms | 3.90 ms | 305% | 3.91 ms | $0.0081 – $0.044 |
| 2560 | 2.39 ms | 10.1 ms | 7.71 ms | 322% | 7.84 ms | $0.016 – $0.088 |
| 5120 | 4.85 ms | 22.6 ms | 17.8 ms | 367% | 17.9 ms | $0.037 – $0.201 |
| 10240 | 9.40 ms | 48.2 ms | 38.8 ms | 413% | 38.2 ms | $0.081 – $0.430 |

**How the total grows:** O(n) (linear), exponent 1.04 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 640 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `reconcileExceptions` | entry | O(n) | O(n) | ✅ matches | 367 µs | 4.36 ms |
| `reconcileExceptions` | existing-records | O(n) | O(n log n) | 🟡 close (neighbouring class) | 61.7 µs | 1.43 ms |
| `loadExceptionRegistry` | entry | O(n) | O(n) | ✅ matches | 616 µs | 7.76 ms |
| `writeExceptionRegistry` | entry | O(n log n) | O(n) | 🟡 close (neighbouring class) | 1.92 ms | 32.7 ms |
| `resolveExceptionPolicy` (glob-match) | entry | O(n) | O(n) | ✅ matches | 39.5 ms | 585 ms |
| `resolveExceptionPolicy` (every-category) | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 155 µs | 4.47 ms |
| `evaluateExceptionRecord` | entry | O(n) | O(n) | ✅ matches | 70.3 ms | 1.11 s |
| `evaluateExceptionRecord` | rules | O(n) | O(n) | ✅ matches | 35.8 ms | 579 ms |
| `validateExceptionPolicyConfig` | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 89.5 µs | 3.57 ms |
| `validateExceptionPolicyConfig` | valid-requirements | O(n) | O(n) | ✅ matches | 13.0 µs | 144 µs |
| `hashRequirementFields` | entry | O(n) | O(n) | ✅ matches | 162 µs | 2.30 ms |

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

**Measured: O(n)** (exponent 0.91, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 109 µs | 180 µs | 364 µs | 115.4 KiB | 9,191 |
| 40 | 77.4 µs | 91.6 µs | 293 µs | 99.2 KiB | 12,912 |
| 80 | 78.0 µs | 82.6 µs | 249 µs | 120.8 KiB | 12,829 |
| 160 | 106 µs | 110 µs | 320 µs | 159.3 KiB | 9,414 |
| 320 | 153 µs | 163 µs | 464 µs | 237.4 KiB | 6,517 |
| 640 | 367 µs | 489 µs | 1.09 ms | 656.2 KiB | 2,722 |
| 1280 | 537 µs | 558 µs | 1.31 ms | 1.0 MiB | 1,863 |
| 2560 | 1.05 ms | 1.11 ms | 2.52 ms | 2.1 MiB | 954 |
| 5120 | 2.14 ms | 2.20 ms | 3.55 ms | 4.3 MiB | 466 |
| 10240 | 4.36 ms | 4.47 ms | 5.05 ms | 8.6 MiB | 229 |

##### Varying `existing-records`

How many records the registry already holds.

**Expected: O(n).** Each existing record is indexed once and checked for staleness once.

**Measured: O(n log n)** (exponent 1.15, 10 sizes): 🟡 close (neighbouring class).

| existing-records | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 11.5 µs | 12.1 µs | 46.6 µs | 17.0 KiB | 86,949 |
| 40 | 12.1 µs | 12.7 µs | 50.2 µs | 16.3 KiB | 82,676 |
| 80 | 14.8 µs | 15.6 µs | 56.8 µs | 20.5 KiB | 67,508 |
| 160 | 21.3 µs | 23.9 µs | 77.6 µs | 28.6 KiB | 46,962 |
| 320 | 34.0 µs | 39.0 µs | 118 µs | 48.3 KiB | 29,393 |
| 640 | 61.7 µs | 67.1 µs | 206 µs | 86.8 KiB | 16,212 |
| 1280 | 116 µs | 122 µs | 343 µs | 166.1 KiB | 8,611 |
| 2560 | 242 µs | 249 µs | 664 µs | 329.7 KiB | 4,140 |
| 5120 | 626 µs | 642 µs | 1.55 ms | 634.3 KiB | 1,598 |
| 10240 | 1.43 ms | 1.48 ms | 3.64 ms | 1.3 MiB | 702 |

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

**Measured: O(n)** (exponent 0.94, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 134 µs | 155 µs | 341 µs | 11.7 KiB | 7,456 |
| 40 | 290 µs | 322 µs | 837 µs | 18.2 KiB | 3,445 |
| 80 | 261 µs | 394 µs | 904 µs | 30.0 KiB | 3,835 |
| 160 | 273 µs | 389 µs | 1.04 ms | 53.8 KiB | 3,657 |
| 320 | 424 µs | 444 µs | 802 µs | 101.0 KiB | 2,358 |
| 640 | 616 µs | 730 µs | 1.39 ms | 196.3 KiB | 1,624 |
| 1280 | 1.17 ms | 1.43 ms | 2.70 ms | 387.2 KiB | 851 |
| 2560 | 2.08 ms | 2.55 ms | 3.79 ms | 767.2 KiB | 482 |
| 5120 | 4.87 ms | 5.06 ms | 6.28 ms | 1.5 MiB | 205 |
| 10240 | 7.76 ms | 8.68 ms | 9.49 ms | 3.0 MiB | 129 |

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

**Measured: O(n)** (exponent 1.02, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 92.6 µs | 111 µs | 345 µs | 44.5 KiB | 10,798 |
| 40 | 147 µs | 164 µs | 449 µs | 83.3 KiB | 6,796 |
| 80 | 275 µs | 317 µs | 776 µs | 162.0 KiB | 3,640 |
| 160 | 520 µs | 565 µs | 1.27 ms | 319.5 KiB | 1,923 |
| 320 | 1.03 ms | 1.10 ms | 2.53 ms | 634.7 KiB | 971 |
| 640 | 1.92 ms | 2.02 ms | 3.51 ms | 1.2 MiB | 521 |
| 1280 | 3.57 ms | 3.70 ms | 5.18 ms | 2.5 MiB | 280 |
| 2560 | 6.99 ms | 7.16 ms | 8.75 ms | 4.9 MiB | 143 |
| 5120 | 14.2 ms | 14.5 ms | 16.5 ms | 9.8 MiB | 70 |
| 10240 | 32.7 ms | 33.2 ms | 35.6 ms | 19.7 MiB | 31 |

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
| 20 | 1.94 ms | 2.49 ms | 4.18 ms | 653.2 KiB | 516 |
| 40 | 2.51 ms | 3.92 ms | 4.07 ms | 1.3 MiB | 399 |
| 80 | 4.75 ms | 6.17 ms | 6.35 ms | 2.6 MiB | 211 |
| 160 | 9.27 ms | 12.1 ms | 10.9 ms | 5.3 MiB | 108 |
| 320 | 18.2 ms | 21.6 ms | 20.3 ms | 10.6 MiB | 55 |
| 640 | 39.5 ms | 40.1 ms | 44.4 ms | 21.5 MiB | 25 |
| 1280 | 71.7 ms | 72.1 ms | 74.2 ms | 43.7 MiB | 14 |
| 2560 | 144 ms | 151 ms | 147 ms | 25.9 MiB | 7 |
| 5120 | 298 ms | 304 ms | 309 ms | 54.2 MiB | 3 |
| 10240 | 585 ms | 591 ms | 598 ms | 47.0 MiB | 2 |

#### Variant `every-category`

The category is `*`: every rule is combined with the stricter-of rule.

**Measured: O(n log n)** (exponent 1.17, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 7.79 µs | 8.92 µs | 8.06 µs | 7.4 KiB | 128,327 |
| 40 | 11.8 µs | 13.1 µs | 43.3 µs | 14.0 KiB | 84,602 |
| 80 | 21.5 µs | 26.7 µs | 70.1 µs | 27.3 KiB | 46,543 |
| 160 | 40.7 µs | 47.9 µs | 126 µs | 53.9 KiB | 24,590 |
| 320 | 77.4 µs | 88.1 µs | 230 µs | 107.0 KiB | 12,914 |
| 640 | 155 µs | 173 µs | 473 µs | 213.3 KiB | 6,434 |
| 1280 | 531 µs | 546 µs | 1.32 ms | 516.0 KiB | 1,883 |
| 2560 | 1.07 ms | 1.19 ms | 2.74 ms | 1.0 MiB | 937 |
| 5120 | 2.11 ms | 2.28 ms | 3.78 ms | 2.1 MiB | 474 |
| 10240 | 4.47 ms | 4.79 ms | 7.43 ms | 4.0 MiB | 224 |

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
| 20 | 2.62 ms | 2.75 ms | 4.66 ms | 1.2 MiB | 382 |
| 40 | 4.80 ms | 4.92 ms | 6.85 ms | 2.5 MiB | 208 |
| 80 | 9.17 ms | 9.78 ms | 11.5 ms | 5.0 MiB | 109 |
| 160 | 18.0 ms | 26.7 ms | 20.5 ms | 10.0 MiB | 56 |
| 320 | 35.2 ms | 36.1 ms | 37.6 ms | 20.0 MiB | 28 |
| 640 | 70.3 ms | 73.3 ms | 72.6 ms | 40.1 MiB | 14 |
| 1280 | 144 ms | 145 ms | 147 ms | 16.1 MiB | 7 |
| 2560 | 278 ms | 279 ms | 281 ms | 32.3 MiB | 4 |
| 5120 | 556 ms | 557 ms | 559 ms | 707.4 KiB | 2 |
| 10240 | 1.11 s | 1.11 s | 1.12 s | 1.4 MiB | 1 |

##### Varying `rules`

How many rules the policy group has.

**Expected: O(n).** Each classification scans the group's rules once.

**Measured: O(n)** (exponent 1.01, 10 sizes): ✅ matches.

| rules | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 1.48 ms | 1.59 ms | 3.43 ms | 645.7 KiB | 674 |
| 40 | 2.56 ms | 2.60 ms | 4.50 ms | 1.3 MiB | 391 |
| 80 | 4.79 ms | 4.90 ms | 6.92 ms | 2.5 MiB | 209 |
| 160 | 9.16 ms | 9.37 ms | 11.4 ms | 5.2 MiB | 109 |
| 320 | 18.0 ms | 18.2 ms | 20.4 ms | 10.6 MiB | 55 |
| 640 | 35.8 ms | 35.8 ms | 38.2 ms | 21.4 MiB | 28 |
| 1280 | 71.6 ms | 74.3 ms | 74.0 ms | 43.6 MiB | 14 |
| 2560 | 144 ms | 149 ms | 147 ms | 25.7 MiB | 7 |
| 5120 | 291 ms | 294 ms | 295 ms | 53.9 MiB | 3 |
| 10240 | 579 ms | 584 ms | 584 ms | 46.2 MiB | 2 |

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

**Measured: O(n log n)** (exponent 1.26, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 5.73 µs | 14.6 µs | 5.86 µs | 9.3 KiB | 174,585 |
| 40 | 7.61 µs | 9.07 µs | 29.8 µs | 8.4 KiB | 131,435 |
| 80 | 12.3 µs | 14.3 µs | 42.5 µs | 16.2 KiB | 81,120 |
| 160 | 22.9 µs | 23.5 µs | 74.5 µs | 31.8 KiB | 43,703 |
| 320 | 42.8 µs | 45.9 µs | 133 µs | 63.1 KiB | 23,340 |
| 640 | 89.5 µs | 92.7 µs | 287 µs | 127.4 KiB | 11,172 |
| 1280 | 436 µs | 452 µs | 1.21 ms | 340.8 KiB | 2,292 |
| 2560 | 798 µs | 822 µs | 1.62 ms | 694.2 KiB | 1,254 |
| 5120 | 1.73 ms | 1.76 ms | 3.43 ms | 1.3 MiB | 579 |
| 10240 | 3.57 ms | 3.71 ms | 5.44 ms | 2.7 MiB | 280 |

##### Varying `valid-requirements`

How many requirement names are valid.

**Expected: O(n).** Each requirement is looked up by scanning the list of valid names.

**Measured: O(n)** (exponent 0.87, 10 sizes): ✅ matches.

| valid-requirements | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 4.30 µs | 4.56 µs | 8.98 µs | 4.5 KiB | 232,582 |
| 40 | 4.70 µs | 4.99 µs | 4.75 µs | 4.5 KiB | 212,832 |
| 80 | 5.30 µs | 5.55 µs | 21.6 µs | 4.5 KiB | 188,771 |
| 160 | 6.42 µs | 6.74 µs | 25.2 µs | 4.5 KiB | 155,717 |
| 320 | 8.55 µs | 9.75 µs | 31.4 µs | 4.5 KiB | 116,902 |
| 640 | 13.0 µs | 13.6 µs | 45.2 µs | 4.5 KiB | 76,879 |
| 1280 | 22.1 µs | 22.6 µs | 70.4 µs | 4.5 KiB | 45,284 |
| 2560 | 39.7 µs | 42.6 µs | 123 µs | 4.5 KiB | 25,162 |
| 5120 | 75.7 µs | 77.4 µs | 234 µs | 4.5 KiB | 13,218 |
| 10240 | 144 µs | 148 µs | 427 µs | 4.5 KiB | 6,958 |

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
| 20 | 12.5 µs | 14.5 µs | 12.7 µs | 3.6 KiB | 79,938 |
| 40 | 18.7 µs | 21.4 µs | 19.0 µs | 6.3 KiB | 53,497 |
| 80 | 31.5 µs | 34.1 µs | 87.2 µs | 11.7 KiB | 31,728 |
| 160 | 51.1 µs | 63.8 µs | 192 µs | 22.4 KiB | 19,564 |
| 320 | 92.8 µs | 111 µs | 313 µs | 45.3 KiB | 10,780 |
| 640 | 162 µs | 184 µs | 468 µs | 92.1 KiB | 6,162 |
| 1280 | 302 µs | 330 µs | 817 µs | 191.5 KiB | 3,316 |
| 2560 | 589 µs | 651 µs | 1.41 ms | 360.8 KiB | 1,698 |
| 5120 | 1.29 ms | 1.38 ms | 2.93 ms | 685.2 KiB | 774 |
| 10240 | 2.30 ms | 2.36 ms | 4.05 ms | 1.3 MiB | 435 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 640 entrys** (whole operation: 2.70 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 1.92 ms | 1.92 ms | 71% |
| `load-exception-registry` | 1 | 616 µs | 616 µs | 23% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 167 µs | 6.2% |

**At 10240 entrys** (whole operation: 48.2 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 32.7 ms | 32.7 ms | 68% |
| `load-exception-registry` | 1 | 7.76 ms | 7.76 ms | 16% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 7.71 ms | 16% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time; override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-11T10:36:36.236Z` → `2026-12-11T10:37:38.191Z` (62 s), ci: CI (run 48761363202)
- Machine: AMD EPYC 7763 64-Core Processor, 4 logical core(s) (2 physical), 15983 MB RAM, linux/x64, Node v24.22.3, GitHub Actions
- Git: `9075db91f725e06fdd6eabef19bc113a03d52564` on `dependabot/npm_and_yarn/cross-spawn-7.1.2`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 entrys: One entry of the main input a helper reads, writes or judges: an exception record, a finding, a rule of a policy config, a requirement field or a classification. Each function says which. 640 is a very large registry.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware, and how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

