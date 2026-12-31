# repo-contract: performance and cost report

What does adopting this package add to latency, CPU, memory and compute spend, and how does that grow with workload? Three views, from the whole to the part: **(1)** the end-to-end total, **(2)** every function on its own, **(3)** which functions make up the total. New to benchmarks? Read [READING-BENCHMARKS.md](../READING-BENCHMARKS.md) first.

## What adopting this package costs

For a typical workload of **640 entrys** per operation, routing the work through `repo-contract` adds **1.21 ms** per operation. Against a bare-minimum baseline, that is **230% of the baseline**. Overall, it grows O(n) with workload size (measured exponent 1.02). At list prices that is on the order of **~$0.001 – $0.01 per million operations** of compute.

> The relative figure and the growth class are the steadier ones. Both come from the same run, so they depend far less on the machine than a time does. Runtime behaviour and contention on the runner still move them. The growth class is an empirical fit to the sizes tested, not a proof of asymptotic complexity. Dollar figures are **order-of-magnitude** estimates from published list prices on shared hardware (see _Cost model_ below). They show scale, not a budget.

| Cost | Typical (640 entrys) | Largest (10240 entrys) |
| --- | --- | --- |
| Added latency per operation | 1.21 ms | 21.7 ms |
| Added latency, relative to baseline | 230% | 371% |
| Added CPU time per operation | 1.10 ms | 22.0 ms |
| Added memory per operation (heap delta) | 1.4 MiB | 23.2 MiB |
| Compute cost per 1M operations (order of magnitude) | ~$0.001 – $0.01 | ~$0.1 |
| Single-core throughput ceiling of the overhead alone | 828 ops/s | 46 ops/s |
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
| 20 | 33.8 µs | 260 µs | 226 µs | 670% | 380 µs | $0.00047 – $0.0043 |
| 40 | 48.8 µs | 306 µs | 257 µs | 527% | 275 µs | $0.00054 – $0.0031 |
| 80 | 79.9 µs | 466 µs | 381 µs | 477% | 1.35 ms | $0.00079 – $0.015 |
| 160 | 166 µs | 959 µs | 783 µs | 472% | 2.23 ms | $0.0016 – $0.025 |
| 320 | 275 µs | 1.20 ms | 910 µs | 331% | 2.17 ms | $0.0019 – $0.024 |
| 640 | 525 µs | 1.72 ms | 1.21 ms | 230% | 1.10 ms | $0.0025 – $0.012 |
| 1280 | 835 µs | 3.20 ms | 2.36 ms | 283% | 2.08 ms | $0.0049 – $0.023 |
| 2560 | 1.48 ms | 6.35 ms | 4.89 ms | 330% | 4.78 ms | $0.010 – $0.054 |
| 5120 | 3.10 ms | 14.5 ms | 11.3 ms | 363% | 11.3 ms | $0.023 – $0.128 |
| 10240 | 5.84 ms | 27.6 ms | 21.7 ms | 371% | 22.0 ms | $0.045 – $0.248 |

**How the total grows:** O(n) (linear), exponent 1.02 over 10 sizes.

## 2. Function by function

Every function the package exposes is measured on its own across the full size ladder. Its measured growth rate is then compared with the big-O we documented for it. A function whose measured class **differs** from its documented one is the most useful thing in this report. Either the documentation or the code is wrong.

| Function | Varies | Documented | Measured | Agreement | At 640 | At 10240 |
| --- | --- | --- | --- | --- | --- | --- |
| `reconcileExceptions` | entry | O(n) | O(n) | ✅ matches | 265 µs | 3.12 ms |
| `reconcileExceptions` | existing-records | O(n) | O(n log n) | 🟡 close (neighbouring class) | 44.5 µs | 1.04 ms |
| `loadExceptionRegistry` | entry | O(n) | O(n) | ✅ matches | 749 µs | 8.49 ms |
| `writeExceptionRegistry` | entry | O(n log n) | O(n) | 🟡 close (neighbouring class) | 1.01 ms | 15.3 ms |
| `resolveExceptionPolicy` (glob-match) | entry | O(n) | O(n) | ✅ matches | 3.36 ms | 67.2 ms |
| `resolveExceptionPolicy` (every-category) | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 101 µs | 3.36 ms |
| `evaluateExceptionRecord` | entry | O(n) | O(n) | ✅ matches | 6.21 ms | 109 ms |
| `evaluateExceptionRecord` | rules | O(n) | O(n) | ✅ matches | 3.29 ms | 63.8 ms |
| `validateExceptionPolicyConfig` | entry | O(n) | O(n log n) | 🟡 close (neighbouring class) | 55.6 µs | 2.56 ms |
| `validateExceptionPolicyConfig` | valid-requirements | O(n) | O(n) | ✅ matches | 9.27 µs | 98.3 µs |
| `hashRequirementFields` | entry | O(n) | O(n) | ✅ matches | 117 µs | 1.66 ms |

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

**Measured: O(n)** (exponent 0.90, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 74.7 µs | 105 µs | 277 µs | 117.4 KiB | 13,388 |
| 40 | 51.7 µs | 58.6 µs | 169 µs | 97.5 KiB | 19,331 |
| 80 | 67.7 µs | 71.2 µs | 234 µs | 122.1 KiB | 14,771 |
| 160 | 88.2 µs | 91.3 µs | 290 µs | 158.7 KiB | 11,338 |
| 320 | 116 µs | 131 µs | 391 µs | 237.1 KiB | 8,629 |
| 640 | 265 µs | 443 µs | 1.06 ms | 656.2 KiB | 3,776 |
| 1280 | 390 µs | 412 µs | 1.16 ms | 1.0 MiB | 2,563 |
| 2560 | 676 µs | 735 µs | 1.44 ms | 2.1 MiB | 1,478 |
| 5120 | 1.48 ms | 1.71 ms | 2.92 ms | 4.3 MiB | 676 |
| 10240 | 3.12 ms | 3.23 ms | 4.44 ms | 8.6 MiB | 321 |

#### Varying existing-records

How many records the registry already holds.

**Expected: O(n).** Each existing record is indexed once and checked for staleness once.

**Measured: O(n log n)** (exponent 1.14, 10 sizes): 🟡 close (neighbouring class).

| existing-records | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 8.43 µs | 8.96 µs | 8.56 µs | 17.0 KiB | 118,682 |
| 40 | 8.78 µs | 9.49 µs | 8.93 µs | 16.3 KiB | 113,905 |
| 80 | 11.4 µs | 13.0 µs | 18.7 µs | 20.5 KiB | 87,399 |
| 160 | 16.0 µs | 18.0 µs | 66.8 µs | 28.6 KiB | 62,336 |
| 320 | 24.8 µs | 26.4 µs | 93.8 µs | 48.2 KiB | 40,389 |
| 640 | 44.5 µs | 47.4 µs | 151 µs | 86.7 KiB | 22,481 |
| 1280 | 93.0 µs | 98.0 µs | 329 µs | 166.1 KiB | 10,756 |
| 2560 | 191 µs | 209 µs | 626 µs | 329.7 KiB | 5,235 |
| 5120 | 473 µs | 513 µs | 1.43 ms | 634.3 KiB | 2,113 |
| 10240 | 1.04 ms | 1.14 ms | 3.24 ms | 1.3 MiB | 959 |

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

**Measured: O(n)** (exponent 0.89, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 325 µs | 373 µs | 989 µs | 15.1 KiB | 3,073 |
| 40 | 180 µs | 222 µs | 448 µs | 23.0 KiB | 5,568 |
| 80 | 288 µs | 398 µs | 921 µs | 40.4 KiB | 3,468 |
| 160 | 192 µs | 208 µs | 590 µs | 73.7 KiB | 5,206 |
| 320 | 416 µs | 441 µs | 830 µs | 141.3 KiB | 2,404 |
| 640 | 749 µs | 774 µs | 1.35 ms | 276.7 KiB | 1,335 |
| 1280 | 1.22 ms | 1.49 ms | 2.77 ms | 547.7 KiB | 823 |
| 2560 | 2.29 ms | 2.62 ms | 3.91 ms | 1.1 MiB | 437 |
| 5120 | 4.40 ms | 4.78 ms | 6.13 ms | 2.1 MiB | 227 |
| 10240 | 8.49 ms | 9.09 ms | 10.6 ms | 4.3 MiB | 118 |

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

**Measured: O(n)** (exponent 0.96, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 51.1 µs | 59.9 µs | 73.4 µs | 39.7 KiB | 19,557 |
| 40 | 69.9 µs | 80.5 µs | 248 µs | 75.3 KiB | 14,300 |
| 80 | 129 µs | 144 µs | 401 µs | 146.0 KiB | 7,742 |
| 160 | 250 µs | 269 µs | 785 µs | 295.2 KiB | 4,007 |
| 320 | 459 µs | 515 µs | 1.27 ms | 595.9 KiB | 2,176 |
| 640 | 1.01 ms | 1.11 ms | 2.68 ms | 1.1 MiB | 992 |
| 1280 | 1.94 ms | 2.37 ms | 3.84 ms | 2.2 MiB | 516 |
| 2560 | 3.77 ms | 3.90 ms | 5.78 ms | 4.5 MiB | 265 |
| 5120 | 6.65 ms | 7.77 ms | 8.96 ms | 8.9 MiB | 150 |
| 10240 | 15.3 ms | 15.6 ms | 18.0 ms | 17.8 MiB | 65 |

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

**Measured: O(n)** (exponent 1.09, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 274 µs | 344 µs | 836 µs | 176.7 KiB | 3,649 |
| 40 | 300 µs | 457 µs | 844 µs | 355.6 KiB | 3,328 |
| 80 | 495 µs | 625 µs | 1.31 ms | 686.5 KiB | 2,021 |
| 160 | 1.02 ms | 1.33 ms | 2.77 ms | 1.4 MiB | 976 |
| 320 | 1.97 ms | 2.03 ms | 3.84 ms | 2.8 MiB | 507 |
| 640 | 3.36 ms | 3.75 ms | 5.18 ms | 5.6 MiB | 298 |
| 1280 | 6.87 ms | 8.31 ms | 9.24 ms | 11.6 MiB | 146 |
| 2560 | 14.7 ms | 16.5 ms | 16.9 ms | 23.7 MiB | 68 |
| 5120 | 32.4 ms | 32.7 ms | 37.6 ms | 48.0 MiB | 31 |
| 10240 | 67.2 ms | 69.2 ms | 73.8 ms | 32.9 MiB | 15 |

#### Variant every-category

The category is `*`: every rule is combined with the stricter-of rule.

**Measured: O(n log n)** (exponent 1.20, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 4.77 µs | 5.38 µs | 4.87 µs | 7.4 KiB | 209,720 |
| 40 | 8.24 µs | 9.13 µs | 26.2 µs | 14.0 KiB | 121,356 |
| 80 | 14.7 µs | 15.6 µs | 54.1 µs | 27.3 KiB | 68,249 |
| 160 | 27.5 µs | 29.4 µs | 93.7 µs | 53.9 KiB | 36,334 |
| 320 | 52.1 µs | 62.5 µs | 165 µs | 107.0 KiB | 19,184 |
| 640 | 101 µs | 110 µs | 323 µs | 213.3 KiB | 9,861 |
| 1280 | 439 µs | 452 µs | 1.25 ms | 467.0 KiB | 2,280 |
| 2560 | 716 µs | 841 µs | 1.94 ms | 871.5 KiB | 1,396 |
| 5120 | 1.59 ms | 1.84 ms | 3.35 ms | 2.1 MiB | 629 |
| 10240 | 3.36 ms | 3.69 ms | 6.04 ms | 4.0 MiB | 298 |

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

**Measured: O(n)** (exponent 1.03, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 302 µs | 332 µs | 1.02 ms | 340.0 KiB | 3,312 |
| 40 | 545 µs | 659 µs | 1.62 ms | 678.6 KiB | 1,834 |
| 80 | 1.07 ms | 1.15 ms | 3.21 ms | 1.3 MiB | 933 |
| 160 | 1.80 ms | 1.92 ms | 3.97 ms | 2.6 MiB | 554 |
| 320 | 3.12 ms | 3.34 ms | 5.28 ms | 5.2 MiB | 321 |
| 640 | 6.21 ms | 7.21 ms | 8.51 ms | 10.4 MiB | 161 |
| 1280 | 13.1 ms | 14.3 ms | 15.4 ms | 20.9 MiB | 77 |
| 2560 | 26.1 ms | 26.4 ms | 28.1 ms | 41.7 MiB | 38 |
| 5120 | 55.0 ms | 55.2 ms | 57.5 ms | 19.5 MiB | 18 |
| 10240 | 109 ms | 111 ms | 112 ms | 39.0 MiB | 9 |

#### Varying rules

How many rules the policy group has.

**Expected: O(n).** Each classification scans the group's rules once.

**Measured: O(n)** (exponent 1.07, 10 sizes): ✅ matches.

| rules | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 158 µs | 167 µs | 586 µs | 167.2 KiB | 6,338 |
| 40 | 260 µs | 268 µs | 786 µs | 337.6 KiB | 3,852 |
| 80 | 523 µs | 546 µs | 1.58 ms | 679.2 KiB | 1,911 |
| 160 | 1.06 ms | 1.09 ms | 3.21 ms | 1.4 MiB | 941 |
| 320 | 1.79 ms | 1.87 ms | 3.91 ms | 2.8 MiB | 560 |
| 640 | 3.29 ms | 3.39 ms | 5.48 ms | 5.6 MiB | 304 |
| 1280 | 6.92 ms | 7.27 ms | 9.19 ms | 11.5 MiB | 145 |
| 2560 | 13.3 ms | 15.1 ms | 15.5 ms | 23.5 MiB | 75 |
| 5120 | 30.9 ms | 33.1 ms | 33.3 ms | 47.5 MiB | 32 |
| 10240 | 63.8 ms | 65.1 ms | 66.9 ms | 31.9 MiB | 16 |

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

**Measured: O(n log n)** (exponent 1.31, 10 sizes): 🟡 close (neighbouring class).

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 3.56 µs | 9.29 µs | 3.65 µs | 9.3 KiB | 280,779 |
| 40 | 4.86 µs | 5.91 µs | 4.97 µs | 8.4 KiB | 205,845 |
| 80 | 8.89 µs | 9.39 µs | 36.2 µs | 16.2 KiB | 112,498 |
| 160 | 15.7 µs | 17.1 µs | 56.9 µs | 31.8 KiB | 63,616 |
| 320 | 28.8 µs | 30.2 µs | 92.8 µs | 63.1 KiB | 34,762 |
| 640 | 55.6 µs | 58.0 µs | 173 µs | 127.6 KiB | 17,995 |
| 1280 | 306 µs | 317 µs | 873 µs | 352.8 KiB | 3,272 |
| 2560 | 600 µs | 631 µs | 1.47 ms | 694.2 KiB | 1,667 |
| 5120 | 1.29 ms | 1.33 ms | 3.05 ms | 1.3 MiB | 775 |
| 10240 | 2.56 ms | 2.62 ms | 4.49 ms | 2.7 MiB | 391 |

#### Varying valid-requirements

How many requirement names are valid.

**Expected: O(n).** Each requirement is looked up by scanning the list of valid names.

**Measured: O(n)** (exponent 0.86, 10 sizes): ✅ matches.

| valid-requirements | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 2.72 µs | 2.91 µs | 2.76 µs | 4.5 KiB | 367,299 |
| 40 | 2.98 µs | 3.17 µs | 3.01 µs | 4.5 KiB | 335,837 |
| 80 | 3.48 µs | 3.88 µs | 3.54 µs | 4.5 KiB | 287,547 |
| 160 | 4.20 µs | 4.47 µs | 4.26 µs | 4.5 KiB | 237,937 |
| 320 | 5.99 µs | 6.29 µs | 6.06 µs | 4.5 KiB | 167,049 |
| 640 | 9.27 µs | 9.68 µs | 34.0 µs | 4.5 KiB | 107,899 |
| 1280 | 15.0 µs | 15.9 µs | 56.8 µs | 4.5 KiB | 66,575 |
| 2560 | 30.8 µs | 31.9 µs | 47.4 µs | 4.5 KiB | 32,514 |
| 5120 | 53.3 µs | 55.1 µs | 187 µs | 4.5 KiB | 18,758 |
| 10240 | 98.3 µs | 102 µs | 314 µs | 4.5 KiB | 10,172 |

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

**Measured: O(n)** (exponent 0.99, 10 sizes): ✅ matches.

| entrys | Median | p95 | CPU (median) | Heap Δ | Ops/s |
| --- | --- | --- | --- | --- | --- |
| 20 | 9.61 µs | 11.7 µs | 9.88 µs | 3.7 KiB | 104,008 |
| 40 | 13.5 µs | 14.9 µs | 13.7 µs | 6.3 KiB | 74,100 |
| 80 | 20.6 µs | 23.6 µs | 20.9 µs | 11.6 KiB | 48,550 |
| 160 | 36.0 µs | 38.4 µs | 76.8 µs | 22.3 KiB | 27,792 |
| 320 | 57.5 µs | 60.6 µs | 189 µs | 44.4 KiB | 17,402 |
| 640 | 117 µs | 125 µs | 401 µs | 91.0 KiB | 8,524 |
| 1280 | 211 µs | 228 µs | 627 µs | 186.4 KiB | 4,742 |
| 2560 | 437 µs | 471 µs | 1.35 ms | 360.9 KiB | 2,289 |
| 5120 | 967 µs | 1.02 ms | 2.75 ms | 685.3 KiB | 1,034 |
| 10240 | 1.66 ms | 1.76 ms | 3.50 ms | 1.3 MiB | 601 |

## 3. What makes up one end-to-end operation

Each function's measured cost is multiplied by how many times one end-to-end operation calls it. A function measured on its own includes everything it calls. So where one attributed function calls another, the nested time is subtracted from the caller (its _exclusive_ time). Every moment of the operation then belongs to at most one row. Shares are measured against the whole operation with the package, a figure measured directly. They are not measured against the _added_ time, which is the small difference of two noisy medians. They are estimates (each function was measured separately); the remainder is shown as _unattributed_.

**At 640 entrys** (whole operation: 1.72 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 1.01 ms | 1.01 ms | 59% |
| `load-exception-registry` | 1 | 749 µs | 749 µs | 43% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 0 | 0.0% |

**At 10240 entrys** (whole operation: 27.6 ms)

| Function | Calls / operation | Time if called that often | Exclusive time | Share of operation |
| --- | --- | --- | --- | --- |
| `write-exception-registry` | 1 | 15.3 ms | 15.3 ms | 55% |
| `load-exception-registry` | 1 | 8.49 ms | 8.49 ms | 31% |
| `reconcile-exceptions` | 0 | 0 | 0 | 0.0% |
| `resolve-exception-policy` | 0 | 0 | 0 | 0.0% |
| `evaluate-exception-record` | 0 | 0 | 0 | 0.0% |
| `validate-exception-policy-config` | 0 | 0 | 0 | 0.0% |
| `hash-requirement-fields` | 0 | 0 | 0 | 0.0% |
| _unattributed_ |  |  | 3.78 ms | 14% |

## Cost model

Estimates use two bracketing price shapes. **Low** is CPU-priced compute ($0.040 per vCPU-hour, billed on CPU time). **High** is duration-and-memory-priced functions ($0.000017 per GB-second, billed on wall time, at least 128 MB reserved). Both are rounded list prices and change over time. Override them in `benchmark.config.json` → `costRates` to match your platform and negotiated pricing.

## Environment and method

- Run: `2026-12-31T19:49:56.870Z` → `2026-12-31T19:50:31.240Z` (34 s), ci: CI (run 53026047098)
- Machine: Intel(R) Xeon(R) 6973P-C, 4 logical core(s) (2 physical), 15982 MB RAM, linux/x64, Node v24.24.0, GitHub Actions
- Git: `23ee86f551440fb7d25131ffb32edba01e05fda3` on `feat/mutation-queue-lease`
- Sizes: 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240 entrys: One entry of the main input a helper reads, writes or judges. An exception record, a finding, a rule of a policy config, a requirement field or a classification. Each function says which. 640 is a very large registry.

**Do not compare these numbers with another machine's, another day's, or another package's.** They show how _this_ package's cost changes between runs on comparable hardware. They also show how it scales with size. See [READING-BENCHMARKS.md](../READING-BENCHMARKS.md).

