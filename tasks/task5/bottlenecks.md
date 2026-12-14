> 🤖 Drafted by AI from the measurements in [perf/results/](/perf/results/) (commit `7ea8fd0`); reviewed by the author.

# Task 5: Bottleneck audit

Where the dashboard spends its time and memory, from runs of the Docker image
(2 CPUs, 4 GB, like staging) with the tooling in [perf/](/perf/README.md). Every
number below links to the report it comes from. Times are the median over repeated
runs; the range is the lowest and highest run.

## What was measured

| Journal                            | Transactions | Postings | Prices | Commodities (currencies) | Daily rates in the cache |
| ---------------------------------- | ------------ | -------- | ------ | ------------------------ | ------------------------ |
| `test` (the test journal, 2 years) | 339          | 703      | 144    | 4 (3)                    | 12,948                   |
| `10y` (generated, real prices)     | 51,400       | 102,926  | 72,471 | 29 (5)                   | 552,000                  |

Reports: load [test](/perf/results/7ea8fd0-test-load.md),
[10y](/perf/results/7ea8fd0-10y-load.md),
[10y at 7 GB](/perf/results/7ea8fd0-10y-load-7g.md); profile
[test](/perf/results/7ea8fd0-test-profile.md),
[10y](/perf/results/7ea8fd0-10y-profile.md),
[10y at 7 GB](/perf/results/7ea8fd0-10y-profile-7g.md); database
[test](/perf/results/7ea8fd0-test-explain.md),
[10y](/perf/results/7ea8fd0-10y-explain.md); web
[test](/perf/results/7ea8fd0-test-web.md),
[10y](/perf/results/7ea8fd0-10y-web.md).

## Baseline

| #   | Scenario                                         | test                 | 10y                                       | Growth |
| --- | ------------------------------------------------ | -------------------- | ----------------------------------------- | ------ |
| L6  | Start-up to ready (first ingest)                 | 1.5 s                | 116 s (73–117 s)                          | ×78    |
| L5  | Save a journal file                              | 1.8 s                | killed at 4 GB; 351 s (329–365 s) at 7 GB | ×195   |
| L6  | Sync now after a push                            | 2.0 s                | killed at 4 GB; 418 s (402–427 s) at 7 GB | ×209   |
| L1  | Open the dashboard, all time, 1 user (p50 / p95) | 22 / 31 ms           | 110 / 165 ms                              | ×5     |
| L1  | The same, 4 users                                | 92 / 101 ms          | 489 / 549 ms                              | ×5     |
| L3  | Unfold Exchange rates, 1 user                    | 7 ms                 | 250 ms                                    | ×36    |
| L3  | The same, 4 users                                | 18 ms                | 899 ms                                    | ×50    |
| L2  | Switch the main currency                         | 32 ms                | 216 ms                                    | ×7     |
| L4  | Drill into Spending                              | 6 ms                 | 19 ms                                     | ×3     |
| L7  | Lighthouse performance / LCP / INP (web-vitals)  | 100 / 390 ms / 48 ms | 100 / 457 ms / 64 ms                      | —      |

The journal grew 152 times. Reads grew 3 to 50 times; every write grew about
200 times and stopped working at the 4 GB limit.

## Top 3 bottlenecks

### 1. The ingest's daily rates: minutes of hledger CPU on every write

Every save, sync and start-up rebuilds the whole cache (ADR 0014). On the 10y
journal one ingest took 116 s at start-up
([load](/perf/results/7ea8fd0-10y-load.md), server log):

| Stage                                                                                              | Time   | Share |
| -------------------------------------------------------------------------------------------------- | ------ | ----- |
| Daily rates: `hledger bal ^probe: -D -H --value=end,<currency>`, one run per currency, in parallel | 93.6 s | 81%   |
| Reading the journal: `hledger print`, `accounts`, `commodities`, `prices`, the probe               | 19.3 s | 17%   |
| Writing the cache (DuckDB appenders and the swap)                                                  | 2.8 s  | 2%    |

- The five rate runs took 53–92 s each; the runs for EUR, GBP and PLN, which have no
  direct price to UAH, took 1.7 times longer than UAH's.
- **CPU, not waiting:** the container used 190% of its 2 CPUs during start-up, 173%
  in hledger and 15% in node. Node's main thread was idle 85% of the time
  ([profile](/perf/results/7ea8fd0-10y-profile.md)), waiting for hledger.
- **Cost grows with days × commodities × currencies,** not with what changed: a
  one-line comment costs the same as a new journal. The test journal shows the
  same split at a small scale: rates take 1.6 of 1.8 s.

### 2. Memory: a save on the large journal kills the server

- The first ingest peaks at 3.4 GB in the container (5 runs, 3.40–3.42 GB).
- After start-up node keeps 1.5–1.8 GB resident. A save's ingest adds the same
  hledger peak on top, so the kernel killed the server for memory in both the load
  run and the profile run at 4 GB ([load](/perf/results/7ea8fd0-10y-load.md),
  [profile](/perf/results/7ea8fd0-10y-profile.md)). Staging runs with the same
  image.
- At 7 GB the save finishes, peaking at 4.3–4.7 GB
  ([load at 7 GB](/perf/results/7ea8fd0-10y-load-7g.md)), but its rates take 2.4 to 3.2
  times longer than at start-up (266–352 s against 111 s), and longer on each
  repeat. Container CPU was 665 s for a 333 s save, of which node and hledger
  account for 379 s. The rest is most likely the kernel reclaiming memory; it was not
  measured directly.
- Where the memory goes: five hledger processes each load the whole journal at
  once, and node parses their JSON in full: `print` is 135 MB and each rate report
  82 MB. `parseHledgerJson` is the busiest function of node's start-up, 8.4 s of
  self time ([profile](/perf/results/7ea8fd0-10y-profile.md)).

### 3. Large widget results are built row by row in JavaScript

- The Exchange rates section returns 96,655 rows, 7.4 MB of uncompressed JSON per
  unfold. DuckDB answers it in 12 ms ([database](/perf/results/7ea8fd0-10y-explain.md)),
  the HTTP request takes 250 ms, and 899 ms with 4 users
  ([load](/perf/results/7ea8fd0-10y-load.md)).
- The profile of that scenario: `plain()` in `server/src/adapters/duckdb/cache.ts`
  12%, DuckDB's row-object conversion about 10%, Hono's `json` 8%, garbage
  collection 9% ([profile](/perf/results/7ea8fd0-10y-profile.md)).
- The same per-row cost shows in the main page: at 4 users the dashboard takes
  4.4 times longer than at 1, with the container at 200% CPU; node does the work.
  Responses are not compressed.

## Checked and not a bottleneck

- **Widget SQL.** The slowest query, Cash flow over all time, takes 43 ms in DuckDB
  on 102,926 postings and 552,000 rates; the rest take 1–28 ms
  ([database](/perf/results/7ea8fd0-10y-explain.md)). The plans join `posting` to
  `rate` with hash joins over all rows; no index would help an analytical scan of
  this size.
- **Indexes.** There is no explicit index. The primary keys are ART indexes, and the
  one on `rate (date, commodity, currency)` makes the ingest's table swap 10 times
  slower: 1.87 s with the keys, 0.19 s without
  ([database](/perf/results/7ea8fd0-10y-explain.md)). This is part of the 2.8 s write
  stage of bottleneck 1, so it is small next to the rates.
- **The page.** Lighthouse scores 100 at both sizes; LCP 457 ms, TBT 30 ms, CLS 0,
  1.6 MB loaded; INP 64 ms over range, drill and currency switches
  ([web](/perf/results/7ea8fd0-10y-web.md)).
- **Git.** `hledger check` and `files` before a commit take 4 s on the 10y journal
  (server log); git itself is not visible next to the ingest.

## How the numbers were cross-checked

- k6's time per request against the server's own `widget.query` log: the same
  widgets are the slowest in both (Cash flow, Net worth). The log is higher because
  it also covers the runs at 4 users.
- CPU from the container's cgroup against node's and its children's CPU from
  `/proc/1/stat`: at start-up they add up (249 s against 23 + 226 s); during saves
  under memory pressure they do not, which is the gap noted in bottleneck 2.
- Each read scenario ran 5 times with 20 actions; most medians vary by less than
  10%. Start-up varied more (73–117 s, 19%), so the ingest numbers are quoted from
  the server log of single ingests, next to the range.
- The write scenarios at 7 GB ran 3 times, since one save takes 6 minutes.

## The weakest module

By the numbers, the weakest module is the **ingest**: `server/src/app/ingest.ts` and
the rate and snapshot parts of `server/src/adapters/hledger/ledger.ts`. It holds
bottlenecks 1 and 2: 98% of a write's time and the memory that kills the server.
Its scope and the DI design of the library are to be agreed with the author before
any code moves (ADR 0035).
