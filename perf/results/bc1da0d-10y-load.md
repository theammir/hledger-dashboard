# Load: 10y journal, commit bc1da0d

Measured 2026-12-15T01:16:33.988Z by `perf/load.ts` against the Docker image, limited to 2 CPUs and 4g.
Each cell: median over 5 runs (min–max, coefficient of variation). Times in ms.
CPU is the container's CPU time over wall time; 100% is one core busy. The rest of the wall time is waiting.
Memory: container peak / node resident peak, MB.

## Read scenarios (k6 replays of the page's requests)

| #   | Scenario                                | Users | Requests | p50                 | p95                  | p99                  | CPU                              | Memory      | Failed |
| --- | --------------------------------------- | ----- | -------- | ------------------- | -------------------- | -------------------- | -------------------------------- | ----------- | ------ |
| L1  | Open the dashboard (all time)           | 1     | 8        | 122 (119–130, 4%)   | 179 (178–194, 3%)    | 181 (180–201, 5%)    | 180% (node 169%, hledger/git 0%) | 1216 / 1112 | 0      |
| L1  | Open the dashboard (all time)           | 4     | 8        | 553 (512–574, 4%)   | 612 (585–694, 6%)    | 621 (606–746, 8%)    | 183% (node 159%, hledger/git 0%) | 1235 / 1126 | 0      |
| L3  | Open the dashboard (last year)          | 1     | 7        | 106 (101–109, 3%)   | 164 (118–217, 19%)   | 171 (152–362, 37%)   | 187% (node 137%, hledger/git 0%) | 1290 / 1155 | 0      |
| L3  | Open the dashboard (last year)          | 4     | 7        | 402 (397–423, 2%)   | 498 (489–518, 2%)    | 504 (495–554, 4%)    | 184% (node 131%, hledger/git 0%) | 1294 / 1176 | 0      |
| L3  | Unfold Exchange rates (daily, all time) | 1     | 1        | 266 (257–271, 2%)   | 295 (274–304, 4%)    | 314 (291–319, 3%)    | 174% (node 103%, hledger/git 0%) | 1357 / 1245 | 0      |
| L3  | Unfold Exchange rates (daily, all time) | 4     | 1        | 1028 (982–1106, 5%) | 1407 (1207–1425, 7%) | 1439 (1233–1532, 7%) | 194% (node 106%, hledger/git 0%) | 1308 / 1192 | 0      |
| L4  | Drill into Spending                     | 1     | 1        | 23 (21–29, 13%)     | 33 (25–43, 19%)      | 39 (31–45, 15%)      | 164% (node 59%, hledger/git 0%)  | 1260 / 1144 | 0      |
| L4  | Drill into Spending                     | 4     | 1        | 78 (35–90, 36%)     | 96 (91–105, 5%)      | 98 (93–153, 21%)     | 168% (node 64%, hledger/git 0%)  | 1176 / 1060 | 0      |
| L2  | Switch the main currency                | 1     | 8        | 230 (210–251, 7%)   | 276 (272–397, 16%)   | 298 (279–423, 17%)   | 196% (node 90%, hledger/git 0%)  | 1241 / 1119 | 0      |

## Write scenarios and start-up

| #   | Scenario                              | Time                      | CPU                               | Memory      |
| --- | ------------------------------------- | ------------------------- | --------------------------------- | ----------- |
| L6  | Start-up to ready (first ingest)      | 94973 (94556–97124, 1%)   | 178% (node 10%, hledger/git 167%) | 1757 / 1290 |
| L5  | Save a journal file                   | 60983 (52899–68212, 10%)  | 200% (node 8%, hledger/git 65%)   | 3387 / 1988 |
| L5  | Open the dashboard right after a save | 237 (187–274, 12%)        |                                   |             |
| L6  | Sync now after a push                 | 71568 (63703–105581, 19%) | 200% (node 11%, hledger/git 46%)  | 3547 / 2124 |
|     | Ingest alone (server log)             | 63583 (44451–105459, 28%) |                                   |             |

## Where an ingest spends its time (server log, every ingest of the last server)

| Stage                                                           | Time                     |
| --------------------------------------------------------------- | ------------------------ |
| Read the journal (hledger print, accounts, commodities, prices) | 53119 (25537–99652, 33%) |
| Daily rates (hledger bal -D --value, one run per currency)      | 159 (97–67321, 308%)     |
| Write the cache (DuckDB appenders and swap)                     | 3719 (2727–5612, 26%)    |

| hledger run                                                                                                  | Runs | p50   | p95   |
| ------------------------------------------------------------------------------------------------------------ | ---- | ----- | ----- |
| `-f print -O json`                                                                                           | 11   | 36845 | 65507 |
| `-f - bal ^probe: -D -H --value=end,GBP -b 2016-01-01 -e 2026-12-16 -N -O csv -c 1.000000000000000000 "GBP"` | 1    | 34875 | 34875 |
| `-f - bal ^probe: -D -H --value=end,PLN -b 2016-01-01 -e 2026-12-16 -N -O csv -c 1.000000000000000000 "PLN"` | 1    | 33922 | 33922 |
| `-f - bal ^probe: -D -H --value=end,EUR -b 2016-01-01 -e 2026-12-16 -N -O csv -c 1.000000000000000000 "EUR"` | 1    | 33242 | 33242 |
| `-f commodities`                                                                                             | 11   | 24922 | 38008 |
| `-f accounts --types`                                                                                        | 11   | 21746 | 32814 |
| `-f prices`                                                                                                  | 11   | 21525 | 33635 |
| `-f bal acct:^probe: -O json`                                                                                | 11   | 12070 | 16632 |
| `-f - bal ^probe: -D -H --value=end,USD -b 2016-01-01 -e 2026-12-16 -N -O csv -c 1.000000000000000000 "USD"` | 1    | 12063 | 12063 |
| `-f print acct:^probe: -O json`                                                                              | 11   | 11786 | 16591 |
| `-f - bal ^probe: -D -H --value=end,UAH -b 2016-01-01 -e 2026-12-16 -N -O csv -c 1.000000000000000000 "UAH"` | 1    | 10546 | 10546 |
| `-f files`                                                                                                   | 10   | 4885  | 5956  |
| `-f check`                                                                                                   | 5    | 4838  | 5577  |

## Per request, L1 at one user (k6, median of the runs' percentiles)

| Request            | p50 | p95 | p99 | DuckDB query p50 (server log) |
| ------------------ | --- | --- | --- | ----------------------------- |
| Cash flow          | 95  | 161 | 165 | 140                           |
| Net worth          | 88  | 164 | 172 | 111                           |
| Invested           | 71  | 92  | 100 | 88                            |
| Savings rate       | 68  | 94  | 139 | 82                            |
| Journal            | 66  | 80  | 83  | 26                            |
| Spending           | 65  | 98  | 102 | 63                            |
| GET /api/dashboard | 9   | 13  | 42  | –                             |
