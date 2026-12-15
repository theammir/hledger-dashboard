# Load: test journal, commit bc1da0d

Measured 2026-12-15T00:53:30.851Z by `perf/load.ts` against the Docker image, limited to 2 CPUs and 4g.
Each cell: median over 5 runs (min–max, coefficient of variation). Times in ms.
CPU is the container's CPU time over wall time; 100% is one core busy. The rest of the wall time is waiting.
Memory: container peak / node resident peak, MB.

## Read scenarios (k6 replays of the page's requests)

| #   | Scenario                                | Users | Requests | p50               | p95                | p99                | CPU                              | Memory    | Failed |
| --- | --------------------------------------- | ----- | -------- | ----------------- | ------------------ | ------------------ | -------------------------------- | --------- | ------ |
| L1  | Open the dashboard (all time)           | 1     | 8        | 52 (50–53, 2%)    | 65 (58–71, 7%)     | 76 (70–90, 9%)     | 153% (node 140%, hledger/git 0%) | 416 / 505 | 0      |
| L1  | Open the dashboard (all time)           | 4     | 8        | 209 (194–225, 6%) | 264 (220–290, 12%) | 270 (221–291, 12%) | 162% (node 131%, hledger/git 0%) | 463 / 547 | 0      |
| L3  | Open the dashboard (last year)          | 1     | 7        | 55 (48–59, 7%)    | 78 (71–82, 6%)     | 80 (71–84, 6%)     | 166% (node 124%, hledger/git 0%) | 467 / 547 | 0      |
| L3  | Open the dashboard (last year)          | 4     | 7        | 200 (165–221, 9%) | 215 (209–493, 39%) | 256 (211–539, 40%) | 169% (node 112%, hledger/git 0%) | 487 / 565 | 0      |
| L3  | Unfold Exchange rates (daily, all time) | 1     | 1        | 14 (13–15, 5%)    | 18 (17–27, 19%)    | 18 (17–30, 23%)    | 115% (node 42%, hledger/git 0%)  | 457 / 535 | 0      |
| L3  | Unfold Exchange rates (daily, all time) | 4     | 1        | 34 (33–41, 9%)    | 44 (39–49, 8%)     | 46 (44–51, 5%)     | 139% (node 46%, hledger/git 0%)  | 330 / 402 | 0      |
| L4  | Drill into Spending                     | 1     | 1        | 11 (11–13, 8%)    | 14 (14–14, 0%)     | 15 (15–16, 4%)     | 142% (node 36%, hledger/git 0%)  | 399 / 472 | 0      |
| L4  | Drill into Spending                     | 4     | 1        | 19 (19–21, 5%)    | 54 (52–71, 14%)    | 59 (52–84, 19%)    | 162% (node 42%, hledger/git 0%)  | 481 / 549 | 0      |
| L2  | Switch the main currency                | 1     | 8        | 105 (98–117, 6%)  | 178 (145–196, 10%) | 185 (155–198, 9%)  | 197% (node 69%, hledger/git 0%)  | 504 / 574 | 0      |

## Write scenarios and start-up

| #   | Scenario                              | Time                 | CPU                               | Memory    |
| --- | ------------------------------------- | -------------------- | --------------------------------- | --------- |
| L6  | Start-up to ready (first ingest)      | 2132 (2103–2408, 5%) | 153% (node 43%, hledger/git 108%) | 236 / 296 |
| L5  | Save a journal file                   | 786 (667–884, 10%)   | 217% (node 13%, hledger/git 49%)  | 513 / 532 |
| L5  | Open the dashboard right after a save | 122 (56–244, 45%)    |                                   |           |
| L6  | Sync now after a push                 | 994 (782–1306, 19%)  | 211% (node 13%, hledger/git 23%)  | 460 / 480 |
|     | Ingest alone (server log)             | 674 (422–1401, 37%)  |                                   |           |

## Where an ingest spends its time (server log, every ingest of the last server)

| Stage                                                           | Time               |
| --------------------------------------------------------------- | ------------------ |
| Read the journal (hledger print, accounts, commodities, prices) | 455 (145–721, 34%) |
| Daily rates (hledger bal -D --value, one run per currency)      | 3 (2–1178, 269%)   |
| Write the cache (DuckDB appenders and swap)                     | 116 (69–202, 36%)  |

| hledger run                                                                                                  | Runs | p50  | p95  |
| ------------------------------------------------------------------------------------------------------------ | ---- | ---- | ---- |
| `-f - bal ^probe: -D -H --value=end,EUR -b 2024-01-01 -e 2026-12-16 -N -O csv -c 1.000000000000000000 "EUR"` | 1    | 1174 | 1174 |
| `-f - bal ^probe: -D -H --value=end,USD -b 2024-01-01 -e 2026-12-16 -N -O csv -c 1.000000000000000000 "USD"` | 1    | 922  | 922  |
| `-f print -O json`                                                                                           | 11   | 333  | 498  |
| `-f - bal ^probe: -D -H --value=end,UAH -b 2024-01-01 -e 2026-12-16 -N -O csv -c 1.000000000000000000 "UAH"` | 1    | 150  | 150  |
| `-f accounts --types`                                                                                        | 11   | 115  | 198  |
| `-f prices`                                                                                                  | 11   | 109  | 204  |
| `-f print acct:^probe: -O json`                                                                              | 11   | 108  | 154  |
| `-f bal acct:^probe: -O json`                                                                                | 11   | 108  | 152  |
| `-f commodities`                                                                                             | 11   | 101  | 242  |
| `-f files`                                                                                                   | 10   | 35   | 64   |
| `-f check`                                                                                                   | 5    | 34   | 39   |

## Per request, L1 at one user (k6, median of the runs' percentiles)

| Request            | p50 | p95 | p99 | DuckDB query p50 (server log) |
| ------------------ | --- | --- | --- | ----------------------------- |
| Net worth          | 29  | 45  | 51  | 41                            |
| Invested           | 29  | 39  | 47  | 40                            |
| Cash flow          | 27  | 41  | 47  | 34                            |
| Savings rate       | 26  | 35  | 47  | 39                            |
| Journal            | 25  | 34  | 44  | 10                            |
| Spending           | 15  | 24  | 32  | 10                            |
| GET /api/dashboard | 9   | 12  | 19  | –                             |
