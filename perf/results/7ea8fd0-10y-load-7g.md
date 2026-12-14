# Load: 10y journal, commit 7ea8fd0

Measured 2026-12-14T23:48:45.763Z by `perf/load.ts` against the Docker image, limited to 2 CPUs and 7g.
Each cell: median over 3 runs (min–max, coefficient of variation). Times in ms.
CPU is the container's CPU time over wall time; 100% is one core busy. The rest of the wall time is waiting.
Memory: container peak / node resident peak, MB.

## Read scenarios (k6 replays of the page's requests)

| #   | Scenario                                | Users | Requests | p50                | p95                   | p99                   | CPU                              | Memory      | Failed |
| --- | --------------------------------------- | ----- | -------- | ------------------ | --------------------- | --------------------- | -------------------------------- | ----------- | ------ |
| L1  | Open the dashboard (all time)           | 1     | 8        | 121 (120–143, 8%)  | 184 (175–281, 22%)    | 184 (181–295, 24%)    | 181% (node 172%, hledger/git 0%) | 1723 / 1632 | 0      |
| L1  | Open the dashboard (all time)           | 4     | 8        | 719 (718–722, 0%)  | 922 (781–1127, 15%)   | 973 (811–1132, 13%)   | 185% (node 164%, hledger/git 0%) | 1770 / 1658 | 0      |
| L3  | Open the dashboard (last year)          | 1     | 7        | 114 (110–118, 3%)  | 184 (175–195, 4%)     | 195 (177–208, 6%)     | 183% (node 150%, hledger/git 0%) | 1774 / 1677 | 0      |
| L3  | Open the dashboard (last year)          | 4     | 7        | 421 (397–462, 6%)  | 565 (505–734, 16%)    | 569 (517–736, 15%)    | 181% (node 140%, hledger/git 0%) | 1790 / 1692 | 0      |
| L3  | Unfold Exchange rates (daily, all time) | 1     | 1        | 268 (267–279, 2%)  | 328 (316–347, 4%)     | 356 (326–358, 4%)     | 152% (node 105%, hledger/git 0%) | 1900 / 1797 | 0      |
| L3  | Unfold Exchange rates (daily, all time) | 4     | 1        | 997 (933–1128, 8%) | 1122 (1119–1607, 18%) | 1164 (1135–1647, 18%) | 180% (node 119%, hledger/git 0%) | 1836 / 1734 | 0      |
| L4  | Drill into Spending                     | 1     | 1        | 23 (21–28, 13%)    | 27 (25–30, 8%)        | 29 (26–32, 8%)        | 133% (node 59%, hledger/git 0%)  | 1748 / 1649 | 0      |
| L4  | Drill into Spending                     | 4     | 1        | 91 (91–91, 0%)     | 98 (95–106, 5%)       | 100 (97–108, 5%)      | 155% (node 76%, hledger/git 0%)  | 1819 / 1717 | 0      |
| L2  | Switch the main currency                | 1     | 8        | 271 (242–277, 6%)  | 366 (362–651, 29%)    | 571 (380–682, 23%)    | 196% (node 110%, hledger/git 0%) | 1915 / 1814 | 0      |

## Write scenarios and start-up

| #   | Scenario                              | Time                        | CPU                               | Memory      |
| --- | ------------------------------------- | --------------------------- | --------------------------------- | ----------- |
| L6  | Start-up to ready (first ingest)      | 137098 (136631–137659, 0%)  | 191% (node 14%, hledger/git 176%) | 3413 / 2035 |
| L5  | Save a journal file                   | 351190 (329093–365344, 4%)  | 200% (node 7%, hledger/git 101%)  | 4690 / 2358 |
| L5  | Open the dashboard right after a save | 403 (377–413, 4%)           |                                   |             |
| L6  | Sync now after a push                 | 418036 (402391–427021, 2%)  | 200% (node 12%, hledger/git 85%)  | 4676 / 2170 |
|     | Ingest alone (server log)             | 356651 (136193–426893, 27%) |                                   |             |

## Where an ingest spends its time (server log, every ingest of the last server)

| Stage                                                           | Time                        |
| --------------------------------------------------------------- | --------------------------- |
| Read the journal (hledger print, accounts, commodities, prices) | 53324 (21694–67772, 28%)    |
| Daily rates (hledger bal -D --value, one run per currency)      | 299020 (111229–351837, 27%) |
| Write the cache (DuckDB appenders and swap)                     | 5998 (3227–7667, 22%)       |

| hledger run                                                                | Runs | p50    | p95    |
| -------------------------------------------------------------------------- | ---- | ------ | ------ |
| `-f bal ^probe: -D -H --value=end,GBP -b 2016-01-01 -e 2026-12-15 -O json` | 7    | 297531 | 345438 |
| `-f bal ^probe: -D -H --value=end,PLN -b 2016-01-01 -e 2026-12-15 -O json` | 7    | 294991 | 347267 |
| `-f bal ^probe: -D -H --value=end,EUR -b 2016-01-01 -e 2026-12-15 -O json` | 7    | 290713 | 340528 |
| `-f bal ^probe: -D -H --value=end,USD -b 2016-01-01 -e 2026-12-15 -O json` | 7    | 201797 | 230384 |
| `-f bal ^probe: -D -H --value=end,UAH -b 2016-01-01 -e 2026-12-15 -O json` | 7    | 190175 | 225352 |
| `-f print -O json`                                                         | 7    | 38921  | 49124  |
| `-f commodities`                                                           | 7    | 29902  | 35758  |
| `-f prices`                                                                | 7    | 25883  | 29986  |
| `-f accounts --types`                                                      | 7    | 25498  | 30293  |
| `-f print acct:^probe: -O json`                                            | 7    | 11479  | 14894  |
| `-f bal acct:^probe: -O json`                                              | 7    | 11305  | 15053  |
| `-f check`                                                                 | 3    | 4347   | 4612   |
| `-f files`                                                                 | 6    | 4177   | 5491   |

## Per request, L1 at one user (k6, median of the runs' percentiles)

| Request            | p50 | p95 | p99 | DuckDB query p50 (server log) |
| ------------------ | --- | --- | --- | ----------------------------- |
| Cash flow          | 98  | 170 | 175 | 149                           |
| Net worth          | 93  | 169 | 174 | 127                           |
| Invested           | 75  | 156 | 157 | 98                            |
| Savings rate       | 71  | 89  | 103 | 90                            |
| Journal            | 69  | 79  | 80  | 42                            |
| Spending           | 55  | 102 | 105 | 69                            |
| GET /api/dashboard | 8   | 14  | 31  | –                             |
