# Load: 10y journal, commit 7ea8fd0

Measured 2026-12-14T22:23:35.303Z by `perf/load.ts` against the Docker image, limited to 2 CPUs and 4g.
Each cell: median over 5 runs (min–max, coefficient of variation). Times in ms.
CPU is the container's CPU time over wall time; 100% is one core busy. The rest of the wall time is waiting.
Memory: container peak / node resident peak, MB.

## Read scenarios (k6 replays of the page's requests)

| #   | Scenario                                | Users | Requests | p50               | p95                 | p99                  | CPU                              | Memory      | Failed |
| --- | --------------------------------------- | ----- | -------- | ----------------- | ------------------- | -------------------- | -------------------------------- | ----------- | ------ |
| L1  | Open the dashboard (all time)           | 1     | 8        | 110 (102–112, 3%) | 165 (152–167, 3%)   | 174 (164–182, 3%)    | 200% (node 191%, hledger/git 0%) | 1709 / 1592 | 0      |
| L1  | Open the dashboard (all time)           | 4     | 8        | 489 (484–495, 1%) | 549 (507–599, 7%)   | 562 (509–662, 9%)    | 199% (node 178%, hledger/git 0%) | 1741 / 1616 | 0      |
| L3  | Open the dashboard (last year)          | 1     | 7        | 86 (84–91, 3%)    | 99 (98–99, 0%)      | 104 (100–104, 2%)    | 204% (node 169%, hledger/git 0%) | 1760 / 1651 | 0      |
| L3  | Open the dashboard (last year)          | 4     | 7        | 313 (302–340, 4%) | 382 (360–386, 2%)   | 386 (367–401, 3%)    | 202% (node 157%, hledger/git 0%) | 1784 / 1673 | 0      |
| L3  | Unfold Exchange rates (daily, all time) | 1     | 1        | 250 (247–252, 1%) | 268 (259–273, 2%)   | 280 (270–322, 6%)    | 173% (node 108%, hledger/git 0%) | 1939 / 1831 | 0      |
| L3  | Unfold Exchange rates (daily, all time) | 4     | 1        | 899 (871–919, 2%) | 1017 (945–1085, 5%) | 1105 (1035–1133, 3%) | 197% (node 122%, hledger/git 0%) | 1699 / 1597 | 0      |
| L4  | Drill into Spending                     | 1     | 1        | 19 (19–20, 3%)    | 22 (22–23, 2%)      | 23 (22–24, 3%)       | 202% (node 95%, hledger/git 0%)  | 1632 / 1517 | 0      |
| L4  | Drill into Spending                     | 4     | 1        | 57 (33–70, 27%)   | 93 (89–101, 4%)     | 97 (93–147, 20%)     | 232% (node 118%, hledger/git 0%) | 1753 / 1630 | 0      |
| L2  | Switch the main currency                | 1     | 8        | 216 (203–252, 7%) | 272 (269–290, 3%)   | 277 (271–294, 3%)    | 202% (node 101%, hledger/git 0%) | 1849 / 1732 | 0      |

## Write scenarios and start-up

| #   | Scenario                              | Time                                                               | CPU                               | Memory      |
| --- | ------------------------------------- | ------------------------------------------------------------------ | --------------------------------- | ----------- |
| L6  | Start-up to ready (first ingest)      | 115944 (73067–116569, 19%)                                         | 190% (node 15%, hledger/git 173%) | 3429 / 1823 |
| L5  | Save a journal file                   | failed: the server was killed for running out of memory (limit 4g) | –                                 | –           |
| L5  | Open the dashboard right after a save | failed: the server was killed for running out of memory (limit 4g) |                                   |             |
| L6  | Sync now after a push                 | failed: the server was killed for running out of memory (limit 4g) | –                                 | –           |
|     | Ingest alone (server log)             | 115634 (115634–115634, 0%)                                         |                                   |             |

## Where an ingest spends its time (server log, every ingest of the last server)

| Stage                                                           | Time                    |
| --------------------------------------------------------------- | ----------------------- |
| Read the journal (hledger print, accounts, commodities, prices) | 19275 (19275–19275, 0%) |
| Daily rates (hledger bal -D --value, one run per currency)      | 93552 (93552–93552, 0%) |
| Write the cache (DuckDB appenders and swap)                     | 2753 (2753–2753, 0%)    |

| hledger run                                                                | Runs | p50   | p95   |
| -------------------------------------------------------------------------- | ---- | ----- | ----- |
| `-f bal ^probe: -D -H --value=end,GBP -b 2016-01-01 -e 2026-12-15 -O json` | 1    | 92317 | 92317 |
| `-f bal ^probe: -D -H --value=end,PLN -b 2016-01-01 -e 2026-12-15 -O json` | 1    | 89991 | 89991 |
| `-f bal ^probe: -D -H --value=end,EUR -b 2016-01-01 -e 2026-12-15 -O json` | 1    | 88314 | 88314 |
| `-f bal ^probe: -D -H --value=end,USD -b 2016-01-01 -e 2026-12-15 -O json` | 1    | 57845 | 57845 |
| `-f bal ^probe: -D -H --value=end,UAH -b 2016-01-01 -e 2026-12-15 -O json` | 1    | 53072 | 53072 |
| `-f print -O json`                                                         | 2    | 24219 | 33595 |
| `-f commodities`                                                           | 2    | 16166 | 23415 |
| `-f prices`                                                                | 2    | 14348 | 20897 |
| `-f accounts --types`                                                      | 2    | 14182 | 20682 |
| `-f print acct:^probe: -O json`                                            | 2    | 7763  | 11635 |
| `-f bal acct:^probe: -O json`                                              | 2    | 7626  | 11438 |
| `-f files`                                                                 | 2    | 4011  | 4080  |
| `-f check`                                                                 | 1    | 3882  | 3882  |

## Per request, L1 at one user (k6, median of the runs' percentiles)

| Request            | p50 | p95 | p99 | DuckDB query p50 (server log) |
| ------------------ | --- | --- | --- | ----------------------------- |
| Cash flow          | 86  | 109 | 115 | 114                           |
| Net worth          | 85  | 143 | 156 | 98                            |
| Invested           | 68  | 86  | 91  | 81                            |
| Savings rate       | 64  | 82  | 83  | 79                            |
| Journal            | 60  | 80  | 81  | 21                            |
| Spending           | 46  | 80  | 87  | 52                            |
| GET /api/dashboard | 7   | 11  | 43  | –                             |
