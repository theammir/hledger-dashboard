# Load: test journal, commit 7ea8fd0

Measured 2026-12-14T21:56:37.228Z by `perf/load.ts` against the Docker image, limited to 2 CPUs and 4g.
Each cell: median over 5 runs (min–max, coefficient of variation). Times in ms.
CPU is the container's CPU time over wall time; 100% is one core busy. The rest of the wall time is waiting.
Memory: container peak / node resident peak, MB.

## Read scenarios (k6 replays of the page's requests)

| #   | Scenario                                | Users | Requests | p50             | p95               | p99               | CPU                              | Memory    | Failed |
| --- | --------------------------------------- | ----- | -------- | --------------- | ----------------- | ----------------- | -------------------------------- | --------- | ------ |
| L1  | Open the dashboard (all time)           | 1     | 8        | 22 (21–24, 4%)  | 31 (29–32, 4%)    | 34 (31–42, 12%)   | 119% (node 109%, hledger/git 0%) | 454 / 541 | 0      |
| L1  | Open the dashboard (all time)           | 4     | 8        | 92 (88–97, 4%)  | 101 (94–103, 3%)  | 102 (94–105, 4%)  | 137% (node 118%, hledger/git 0%) | 469 / 552 | 0      |
| L3  | Open the dashboard (last year)          | 1     | 7        | 19 (18–20, 4%)  | 36 (34–39, 5%)    | 39 (36–54, 15%)   | 140% (node 109%, hledger/git 0%) | 481 / 564 | 0      |
| L3  | Open the dashboard (last year)          | 4     | 7        | 91 (87–96, 3%)  | 102 (95–141, 15%) | 102 (96–141, 15%) | 152% (node 110%, hledger/git 0%) | 494 / 573 | 0      |
| L3  | Unfold Exchange rates (daily, all time) | 1     | 1        | 7 (7–8, 5%)     | 10 (9–11, 8%)     | 10 (9–12, 9%)     | 87% (node 29%, hledger/git 0%)   | 446 / 524 | 0      |
| L3  | Unfold Exchange rates (daily, all time) | 4     | 1        | 18 (17–22, 10%) | 24 (21–37, 23%)   | 24 (21–38, 23%)   | 108% (node 35%, hledger/git 0%)  | 342 / 418 | 0      |
| L4  | Drill into Spending                     | 1     | 1        | 6 (5–6, 9%)     | 8 (7–9, 8%)       | 9 (7–10, 10%)     | 100% (node 26%, hledger/git 0%)  | 383 / 457 | 0      |
| L4  | Drill into Spending                     | 4     | 1        | 11 (9–16, 19%)  | 20 (17–34, 29%)   | 20 (18–35, 28%)   | 111% (node 31%, hledger/git 0%)  | 438 / 509 | 0      |
| L2  | Switch the main currency                | 1     | 8        | 32 (27–33, 8%)  | 52 (46–58, 8%)    | 60 (52–84, 17%)   | 177% (node 93%, hledger/git 0%)  | 503 / 571 | 0      |

## Write scenarios and start-up

| #   | Scenario                              | Time                 | CPU                               | Memory    |
| --- | ------------------------------------- | -------------------- | --------------------------------- | --------- |
| L6  | Start-up to ready (first ingest)      | 1482 (1431–1551, 3%) | 151% (node 42%, hledger/git 107%) | 248 / 334 |
| L5  | Save a journal file                   | 1797 (1763–1909, 3%) | 200% (node 12%, hledger/git 98%)  | 532 / 571 |
| L5  | Open the dashboard right after a save | 27 (27–45, 23%)      |                                   |           |
| L6  | Sync now after a push                 | 1980 (1851–2104, 4%) | 195% (node 12%, hledger/git 82%)  | 521 / 508 |
|     | Ingest alone (server log)             | 1800 (954–2013, 15%) |                                   |           |

## Where an ingest spends its time (server log, every ingest of the last server)

| Stage                                                           | Time                 |
| --------------------------------------------------------------- | -------------------- |
| Read the journal (hledger print, accounts, commodities, prices) | 97 (67–112, 17%)     |
| Daily rates (hledger bal -D --value, one run per currency)      | 1632 (840–1811, 16%) |
| Write the cache (DuckDB appenders and swap)                     | 62 (38–93, 20%)      |

| hledger run                                                                | Runs | p50  | p95  |
| -------------------------------------------------------------------------- | ---- | ---- | ---- |
| `-f bal ^probe: -D -H --value=end,EUR -b 2024-01-01 -e 2026-12-15 -O json` | 11   | 1606 | 1767 |
| `-f bal ^probe: -D -H --value=end,USD -b 2024-01-01 -e 2026-12-15 -O json` | 11   | 1408 | 1591 |
| `-f bal ^probe: -D -H --value=end,UAH -b 2024-01-01 -e 2026-12-15 -O json` | 11   | 579  | 680  |
| `-f print -O json`                                                         | 11   | 69   | 84   |
| `-f prices`                                                                | 11   | 22   | 43   |
| `-f commodities`                                                           | 11   | 22   | 27   |
| `-f accounts --types`                                                      | 11   | 22   | 42   |
| `-f bal acct:^probe: -O json`                                              | 11   | 16   | 38   |
| `-f print acct:^probe: -O json`                                            | 11   | 16   | 36   |
| `-f files`                                                                 | 10   | 16   | 22   |
| `-f check`                                                                 | 5    | 14   | 16   |

## Per request, L1 at one user (k6, median of the runs' percentiles)

| Request            | p50 | p95 | p99 | DuckDB query p50 (server log) |
| ------------------ | --- | --- | --- | ----------------------------- |
| Net worth          | 13  | 19  | 22  | 12                            |
| Invested           | 13  | 19  | 20  | 11                            |
| Savings rate       | 12  | 17  | 19  | 9                             |
| Cash flow          | 11  | 19  | 19  | 9                             |
| Journal            | 11  | 15  | 17  | 5                             |
| Spending           | 7   | 13  | 14  | 5                             |
| GET /api/dashboard | 4   | 6   | 7   | –                             |
