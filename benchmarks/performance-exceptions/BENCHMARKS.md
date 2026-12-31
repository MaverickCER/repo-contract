# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **640 entrys** per operation, routing the work through `repo-contract` adds **1.76 ms** per operation. Against a bare-minimum baseline, that is **226% of the baseline**. Overall, it grows O(n) with workload size (measured exponent 1.01). At list prices that is on the order of **~$0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (640 entrys) | Largest (10240 entrys) |
| --- | --- | --- |
| Added latency per operation | 1.76 ms | 32.7 ms |
| Added latency, relative to baseline | 226% | 367% |
| Added CPU time per operation | 1.77 ms | 33.2 ms |
| Added memory per operation (heap delta) | 1.4 MiB | 23.2 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.01 | ~$0.1 – $1 |
| Single-core throughput ceiling of the overhead alone | 569 ops/s | 31 ops/s |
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
| 20 | 48.3 µs | 449 µs | 394 µs | 814% | 1.25 ms | $0.00082 – $0.014 |
| 40 | 82.4 µs | 510 µs | 424 µs | 515% | 1.62 ms | $0.00088 – $0.018 |
| 80 | 142 µs | 745 µs | 604 µs | 427% | 2.17 ms | $0.0013 – $0.024 |
| 160 | 259 µs | 1.13 ms | 876 µs | 338% | 2.27 ms | $0.0018 – $0.026 |
| 320 | 515 µs | 1.45 ms | 940 µs | 182% | 1.30 ms | $0.002 – $0.015 |
| 640 | 779 µs | 2.54 ms | 1.76 ms | 226% | 1.77 ms | $0.0037 – $0.020 |
| 1280 | 1.26 ms | 4.86 ms | 3.59 ms | 285% | 3.17 ms | $0.0075 – $0.036 |
| 2560 | 2.25 ms | 9.86 ms | 7.61 ms | 339% | 7.41 ms | $0.016 – $0.083 |
| 5120 | 4.45 ms | 20.2 ms | 15.7 ms | 352% | 15.9 ms | $0.033 – $0.178 |
| 10240 | 8.91 ms | 41.6 ms | 32.7 ms | 367% | 33.2 ms | $0.068 – $0.373 |

**How the total grows:** O(n) (linear), exponent 1.01 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 640 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `reconcileExceptions` | entry | O(n) | O(n) | ✅ matches | 551 µs | 4.35 ms |
| `reconcileExceptions` | existing-records | O(n) | O(n) | ✅ matches | 71.8 µs | 1.45 ms |
| `loadExceptionRegistry` | entry | O(n) | O(n) | ✅ matches | 1.11 ms | 11.6 ms |
| `writeExceptionRegistry` | entry | O(n log n) | O(n) | 🟡 close (neighbouring class) | 1.48 ms | 23.8 ms |
| `resolveExceptionPolicy` (glob-match) | entry | O(n) | O(n) | ✅ matches | 5.23 ms | 89.0 ms |
| `resolveExceptionPolicy` (every-category) | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 172 µs | 4.43 ms |
| `evaluateExceptionRecord` | entry | O(n) | O(n) | ✅ matches | 9.16 ms | 140 ms |
| `evaluateExceptionRecord` | rules | O(n) | O(n) | ✅ matches | 5.12 ms | 83.1 ms |
| `validateExceptionPolicyConfig` | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 95.2 µs | 3.54 ms |
| `validateExceptionPolicyConfig` | valid-requirements | O(n) | O(n) | ✅ matches | 14.2 µs | 151 µs |
| `hashRequirementFields` | entry | O(n) | O(n) | ✅ matches | 187 µs | 2.32 ms |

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

**Measured: O(n)** (exponent 0.79, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 124 µs | 156 µs | 477 µs | 115.6 KiB | 8,057 |
| 40 | 89.2 µs | 130 µs | 344 µs | 99.2 KiB | 11,216 |
| 80 | 90.9 µs | 93.5 µs | 292 µs | 120.8 KiB | 10,999 |
| 160 | 134 µs | 139 µs | 492 µs | 160.4 KiB | 7,453 |
| 320 | 174 µs | 177 µs | 537 µs | 237.4 KiB | 5,758 |
| 640 | 551 µs | 774 µs | 1.99 ms | 670.1 KiB | 1,816 |
| 1280 | 574 µs | 659 µs | 1.48 ms | 1.0 MiB | 1,742 |
| 2560 | 1.14 ms | 1.18 ms | 2.83 ms | 2.1 MiB | 880 |
| 5120 | 2.15 ms | 2.21 ms | 3.77 ms | 4.3 MiB | 466 |
| 10240 | 4.35 ms | 4.45 ms | 5.80 ms | 8.6 MiB | 230 |

#### Varying existing-records

How many records the registry already holds.

**Expected: O(n).** Each existing record is indexed once and checked for staleness once.

**Measured: O(n)** (exponent 1.09, 10 sizes): ✅ matches.

| existing-records | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 13.7 µs | 14.1 µs | 42.9 µs | 17.0 KiB | 73,108 |
| 40 | 14.2 µs | 14.6 µs | 48.6 µs | 16.3 KiB | 70,338 |
| 80 | 17.5 µs | 18.4 µs | 69.4 µs | 20.5 KiB | 57,024 |
| 160 | 24.7 µs | 25.5 µs | 92.8 µs | 28.6 KiB | 40,536 |
| 320 | 39.8 µs | 41.5 µs | 144 µs | 48.4 KiB | 25,119 |
| 640 | 71.8 µs | 76.0 µs | 249 µs | 86.9 KiB | 13,932 |
| 1280 | 138 µs | 145 µs | 447 µs | 168.3 KiB | 7,222 |
| 2560 | 294 µs | 304 µs | 943 µs | 335.9 KiB | 3,405 |
| 5120 | 640 µs | 662 µs | 1.71 ms | 634.3 KiB | 1,563 |
| 10240 | 1.45 ms | 1.49 ms | 3.97 ms | 1.3 MiB | 691 |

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

**Measured: O(n)** (exponent 0.86, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 171 µs | 211 µs | 440 µs | 14.5 KiB | 5,855 |
| 40 | 185 µs | 204 µs | 464 µs | 23.0 KiB | 5,418 |
| 80 | 275 µs | 338 µs | 1.09 ms | 40.4 KiB | 3,638 |
| 160 | 339 µs | 436 µs | 897 µs | 73.8 KiB | 2,946 |
| 320 | 604 µs | 633 µs | 1.48 ms | 141.7 KiB | 1,656 |
| 640 | 1.11 ms | 1.43 ms | 2.89 ms | 277.7 KiB | 903 |
| 1280 | 1.87 ms | 2.13 ms | 3.59 ms | 547.7 KiB | 534 |
| 2560 | 3.33 ms | 4.13 ms | 5.31 ms | 1.1 MiB | 300 |
| 5120 | 6.55 ms | 7.38 ms | 8.57 ms | 2.1 MiB | 153 |
| 10240 | 11.6 ms | 12.7 ms | 13.9 ms | 4.3 MiB | 87 |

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

**Measured: O(n)** (exponent 1.00, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 81.3 µs | 88.6 µs | 327 µs | 48.5 KiB | 12,302 |
| 40 | 121 µs | 139 µs | 419 µs | 75.1 KiB | 8,275 |
| 80 | 215 µs | 225 µs | 660 µs | 146.1 KiB | 4,648 |
| 160 | 428 µs | 453 µs | 1.31 ms | 299.5 KiB | 2,337 |
| 320 | 852 µs | 976 µs | 2.64 ms | 621.8 KiB | 1,174 |
| 640 | 1.48 ms | 1.62 ms | 3.30 ms | 1.1 MiB | 673 |
| 1280 | 2.65 ms | 2.85 ms | 4.57 ms | 2.2 MiB | 377 |
| 2560 | 5.12 ms | 5.33 ms | 7.28 ms | 4.5 MiB | 195 |
| 5120 | 10.3 ms | 11.8 ms | 13.0 ms | 8.9 MiB | 97 |
| 10240 | 23.8 ms | 24.2 ms | 27.3 ms | 17.8 MiB | 42 |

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
| 20 | 485 µs | 559 µs | 1.48 ms | 178.2 KiB | 2,063 |
| 40 | 502 µs | 613 µs | 1.40 ms | 356.2 KiB | 1,990 |
| 80 | 962 µs | 1.22 ms | 2.78 ms | 704.4 KiB | 1,039 |
| 160 | 1.53 ms | 2.44 ms | 3.35 ms | 1.4 MiB | 652 |
| 320 | 2.76 ms | 3.15 ms | 4.73 ms | 2.8 MiB | 362 |
| 640 | 5.23 ms | 5.30 ms | 7.22 ms | 5.6 MiB | 191 |
| 1280 | 10.5 ms | 12.5 ms | 13.3 ms | 11.6 MiB | 95 |
| 2560 | 21.0 ms | 23.3 ms | 24.1 ms | 23.7 MiB | 48 |
| 5120 | 42.0 ms | 46.3 ms | 45.3 ms | 47.9 MiB | 24 |
| 10240 | 89.0 ms | 90.8 ms | 99.1 ms | 32.9 MiB | 11 |

#### Variant every-category

The category is `*`: every rule is combined with the stricter-of rule.

**Measured: O(n log n)** (exponent 1.13, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 8.33 µs | 9.54 µs | 8.62 µs | 7.4 KiB | 120,010 |
| 40 | 13.9 µs | 14.8 µs | 56.6 µs | 14.0 KiB | 72,002 |
| 80 | 24.7 µs | 27.2 µs | 91.3 µs | 27.3 KiB | 40,567 |
| 160 | 47.0 µs | 50.4 µs | 168 µs | 53.9 KiB | 21,260 |
| 320 | 87.3 µs | 94.3 µs | 291 µs | 107.0 KiB | 11,461 |
| 640 | 172 µs | 204 µs | 555 µs | 213.3 KiB | 5,829 |
| 1280 | 579 µs | 761 µs | 1.55 ms | 516.0 KiB | 1,726 |
| 2560 | 1.15 ms | 1.22 ms | 3.10 ms | 1.0 MiB | 869 |
| 5120 | 2.15 ms | 2.25 ms | 4.09 ms | 2.1 MiB | 465 |
| 10240 | 4.43 ms | 4.57 ms | 7.08 ms | 4.2 MiB | 226 |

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

**Measured: O(n)** (exponent 0.98, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 512 µs | 545 µs | 1.69 ms | 340.9 KiB | 1,951 |
| 40 | 997 µs | 1.06 ms | 3.32 ms | 681.2 KiB | 1,003 |
| 80 | 1.60 ms | 1.74 ms | 4.09 ms | 1.3 MiB | 625 |
| 160 | 2.71 ms | 2.82 ms | 5.06 ms | 2.6 MiB | 368 |
| 320 | 5.03 ms | 7.16 ms | 7.39 ms | 5.3 MiB | 199 |
| 640 | 9.16 ms | 9.95 ms | 11.7 ms | 10.4 MiB | 109 |
| 1280 | 17.9 ms | 18.0 ms | 20.6 ms | 20.9 MiB | 56 |
| 2560 | 35.2 ms | 35.9 ms | 38.0 ms | 41.7 MiB | 28 |
| 5120 | 70.2 ms | 70.4 ms | 73.4 ms | 19.5 MiB | 14 |
| 10240 | 140 ms | 141 ms | 144 ms | 39.0 MiB | 7 |

#### Varying rules

How many rules the policy group has.

**Expected: O(n).** Each classification scans the group's rules once.

**Measured: O(n)** (exponent 1.00, 10 sizes): ✅ matches.

| rules | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 245 µs | 257 µs | 825 µs | 167.5 KiB | 4,079 |
| 40 | 488 µs | 512 µs | 1.65 ms | 338.8 KiB | 2,050 |
| 80 | 984 µs | 1.02 ms | 3.31 ms | 681.6 KiB | 1,016 |
| 160 | 1.57 ms | 1.63 ms | 3.90 ms | 1.4 MiB | 638 |
| 320 | 2.74 ms | 2.78 ms | 5.08 ms | 2.8 MiB | 364 |
| 640 | 5.12 ms | 5.17 ms | 7.48 ms | 5.6 MiB | 195 |
| 1280 | 10.2 ms | 10.3 ms | 12.7 ms | 11.5 MiB | 98 |
| 2560 | 20.5 ms | 20.6 ms | 23.3 ms | 23.5 MiB | 49 |
| 5120 | 40.9 ms | 41.1 ms | 44.0 ms | 47.5 MiB | 24 |
| 10240 | 83.1 ms | 86.3 ms | 87.3 ms | 31.9 MiB | 12 |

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

**Measured: O(n log n)** (exponent 1.24, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 6.79 µs | 15.6 µs | 6.95 µs | 9.3 KiB | 147,238 |
| 40 | 8.52 µs | 10.1 µs | 34.5 µs | 8.4 KiB | 117,380 |
| 80 | 14.2 µs | 14.7 µs | 53.1 µs | 16.2 KiB | 70,490 |
| 160 | 25.4 µs | 26.4 µs | 88.3 µs | 31.8 KiB | 39,401 |
| 320 | 49.2 µs | 51.6 µs | 171 µs | 63.1 KiB | 20,340 |
| 640 | 95.2 µs | 101 µs | 324 µs | 127.4 KiB | 10,505 |
| 1280 | 461 µs | 477 µs | 1.37 ms | 340.8 KiB | 2,170 |
| 2560 | 834 µs | 854 µs | 1.80 ms | 694.2 KiB | 1,199 |
| 5120 | 1.77 ms | 1.80 ms | 3.77 ms | 1.3 MiB | 564 |
| 10240 | 3.54 ms | 3.69 ms | 5.75 ms | 2.7 MiB | 283 |

#### Varying valid-requirements

How many requirement names are valid.

**Expected: O(n).** Each requirement is looked up by scanning the list of valid names.

**Measured: O(n)** (exponent 0.86, 10 sizes): ✅ matches.

| valid-requirements | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 4.73 µs | 4.92 µs | 4.77 µs | 4.5 KiB | 211,434 |
| 40 | 5.13 µs | 5.38 µs | 5.17 µs | 4.5 KiB | 194,769 |
| 80 | 5.54 µs | 5.98 µs | 22.8 µs | 4.5 KiB | 180,497 |
| 160 | 7.43 µs | 7.66 µs | 7.50 µs | 4.5 KiB | 134,579 |
| 320 | 9.41 µs | 10.1 µs | 38.8 µs | 4.5 KiB | 106,300 |
| 640 | 14.2 µs | 15.3 µs | 56.7 µs | 4.5 KiB | 70,518 |
| 1280 | 23.4 µs | 25.7 µs | 85.0 µs | 4.5 KiB | 42,812 |
| 2560 | 41.6 µs | 45.2 µs | 139 µs | 4.5 KiB | 24,011 |
| 5120 | 78.6 µs | 83.5 µs | 251 µs | 4.5 KiB | 12,728 |
| 10240 | 151 µs | 172 µs | 467 µs | 4.5 KiB | 6,641 |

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

**Measured: O(n)** (exponent 0.93, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 15.4 µs | 18.2 µs | 15.7 µs | 3.7 KiB | 65,121 |
| 40 | 21.7 µs | 23.1 µs | 22.1 µs | 6.3 KiB | 46,102 |
| 80 | 34.5 µs | 37.8 µs | 36.5 µs | 11.7 KiB | 29,023 |
| 160 | 58.1 µs | 62.7 µs | 239 µs | 22.4 KiB | 17,212 |
| 320 | 100 µs | 109 µs | 363 µs | 45.3 KiB | 9,971 |
| 640 | 187 µs | 202 µs | 648 µs | 93.6 KiB | 5,346 |
| 1280 | 325 µs | 353 µs | 945 µs | 191.5 KiB | 3,077 |
| 2560 | 626 µs | 674 µs | 1.55 ms | 360.0 KiB | 1,597 |
| 5120 | 1.33 ms | 1.42 ms | 3.30 ms | 685.3 KiB | 753 |
| 10240 | 2.32 ms | 2.42 ms | 4.33 ms | 1.3 MiB | 431 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 640 entrys** (whole operation: 2.54 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 1.48 ms | 1.48 ms | 58% |
| `load-exception-registry` | 1 | 1.11 ms | 1.11 ms | 44% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 0 | 0.0% |

**At 10240 entrys** (whole operation: 41.6 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 23.8 ms | 23.8 ms | 57% |
| `load-exception-registry` | 1 | 11.6 ms | 11.6 ms | 28% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 6.23 ms | 15% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time. Override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-31T15:11:12.611Z` → `2026-12-31T15:11:51.800Z` (39 s), ci: CI (run 52984720426)
- Machine: Intel(R) Xeon(R) Platinum 8370C CPU @ 2.80GHz, 4 logical core(s) (2 physical), 15982 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `6891fc7cb47840c50810f534c5be9ca640f33d8e` on `feat/mutation-queue-lease`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 entrys: One entry of the main input a helper reads, writes or judges. An exception record, a finding, a rule of a policy config, a requirement field or a classification. Each function says which. 640 is a very large registry.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware. They also show how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

