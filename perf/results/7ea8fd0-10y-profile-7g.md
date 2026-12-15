# Profile: 10y journal, commit 7ea8fd0

Measured by `perf/profile.ts` against the Docker image, limited to 2 CPUs and 7g.
One run of each scenario. Times in ms. CPU columns are CPU time; their sum can exceed the wall time
when work runs in parallel (hledger runs per currency at once; DuckDB uses threads).

## CPU against waiting

| #   | Scenario                           | Wall   | node CPU | hledger/git CPU | Container CPU | Waiting | Heap used (MB) | Container peak (MB) |
| --- | ---------------------------------- | ------ | -------- | --------------- | ------------- | ------- | -------------- | ------------------- |
| L6  | Start-up to ready (first ingest)   | 156153 | 26640    | 271050          | 297723        | 7291    | 141            | 3558                |
| L1  | Open the dashboard (all time) ×10  | 1743   | 2450     | 0               | 2613          | 437     | 217            | 1738                |
| L3  | Open the dashboard (last year) ×10 | 1105   | 1360     | 0               | 1524          | 343     | 191            | 1728                |
| L3  | Unfold Exchange rates ×10          | 2886   | 2760     | 0               | 3341          | 1216    | 517            | 1881                |
| L4  | Drill into Spending ×10            | 664    | 240      | 0               | 443           | 443     | 518            | 1863                |
| L2  | Switch the main currency ×10       | 1900   | 2560     | 0               | 3134          | 332     | 61             | 2021                |
| L5  | Save a journal file                | 165166 | 22750    | 244460          | 316097        | 7117    | 143            | 4416                |
| L6  | Sync now after a push              | 173503 | 31980    | 249760          | 338846        | 4080    | 144            | 4535                |

## L6 Start-up to ready (first ingest): node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 134815    | 87%   |
| server adapters/hledger                                 | 8218      | 5%    |
| garbage collection                                      | 4720      | 3%    |
| native code                                             | 2372      | 2%    |
| node built-ins                                          | 2174      | 1%    |
| package @duckdb/node-api                                | 1512      | 1%    |
| V8 and native code                                      | 1073      | 1%    |
| package hono                                            | 201       | 0%    |

| Function              | Where                                                       | Self time | Share |
| --------------------- | ----------------------------------------------------------- | --------- | ----- |
| `parseHledgerJson`    | `server/dist/adapters/hledger/json.js:2`                    | 7887      | 5%    |
| `(garbage collector)` | ``                                                          | 4720      | 3%    |
| `writeUtf8String`     | ``                                                          | 1387      | 1%    |
| `(program)`           | ``                                                          | 1073      | 1%    |
| `appendVarchar`       | `node_modules/@duckdb/node-api/lib/DuckDBAppender.js:114`   | 373       | 0%    |
| `writeString`         | ``                                                          | 362       | 0%    |
| `createValue`         | `node_modules/@duckdb/node-api/lib/createValue.js:11`       | 248       | 0%    |
| `closeSync`           | `node_modules/@duckdb/node-api/lib/DuckDBAppender.js:20`    | 226       | 0%    |
| `exithandler`         | `node:child_process:378`                                    | 185       | 0%    |
| `createStruct`        | `node_modules/@duckdb/node-api/lib/DuckDBLogicalType.js:46` | 179       | 0%    |

## L1 Open the dashboard (all time) ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 1439      | 77%   |
| native code                                             | 208       | 11%   |
| V8 and native code                                      | 54        | 3%    |
| garbage collection                                      | 43        | 2%    |
| package @duckdb/node-api                                | 43        | 2%    |
| server adapters/duckdb                                  | 29        | 2%    |
| package hono                                            | 25        | 1%    |
| node built-ins                                          | 19        | 1%    |

| Function                      | Where                                                                 | Self time | Share |
| ----------------------------- | --------------------------------------------------------------------- | --------- | ----- |
| `(anonymous)`                 | ``                                                                    | 195       | 10%   |
| `(program)`                   | ``                                                                    | 54        | 3%    |
| `(garbage collector)`         | ``                                                                    | 43        | 2%    |
| `json`                        | `node_modules/hono/dist/context.js:336`                               | 22        | 1%    |
| `plain`                       | `server/dist/adapters/duckdb/cache.js:23`                             | 21        | 1%    |
| `writeUtf8String`             | ``                                                                    | 6         | 0%    |
| `convertRowObjectsFromChunks` | `node_modules/@duckdb/node-api/lib/convertRowObjectsFromChunks.js:4`  | 5         | 0%    |
| `convertRowObjects`           | `node_modules/@duckdb/node-api/lib/DuckDBResultReader.js:200`         | 4         | 0%    |
| `(anonymous)`                 | `node_modules/@duckdb/node-api/lib/convertRowObjectsFromChunks.js:10` | 3         | 0%    |
| `(anonymous)`                 | `server/dist/adapters/duckdb/state.js:16`                             | 3         | 0%    |

## L3 Open the dashboard (last year) ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 1025      | 84%   |
| native code                                             | 124       | 10%   |
| package @duckdb/node-api                                | 15        | 1%    |
| node built-ins                                          | 13        | 1%    |
| server adapters/duckdb                                  | 9         | 1%    |
| V8 and native code                                      | 8         | 1%    |
| package hono                                            | 8         | 1%    |
| garbage collection                                      | 5         | 0%    |

| Function              | Where                                                            | Self time | Share |
| --------------------- | ---------------------------------------------------------------- | --------- | ----- |
| `(anonymous)`         | ``                                                               | 69        | 6%    |
| `decodeUTF8`          | ``                                                               | 48        | 4%    |
| `(program)`           | ``                                                               | 8         | 1%    |
| `writeUtf8String`     | ``                                                               | 5         | 0%    |
| `plain`               | `server/dist/adapters/duckdb/cache.js:23`                        | 5         | 0%    |
| `json`                | `node_modules/hono/dist/context.js:336`                          | 5         | 0%    |
| `(garbage collector)` | ``                                                               | 5         | 0%    |
| `vectorData`          | `node_modules/@duckdb/node-api/lib/vectors/dataAccessors.js:342` | 3         | 0%    |
| `runDefinition`       | `server/dist/app/widgets.js:54`                                  | 2         | 0%    |
| `now`                 | `node:internal/perf/performance:137`                             | 2         | 0%    |

## L3 Unfold Exchange rates ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 1017      | 34%   |
| package @duckdb/node-api                                | 569       | 19%   |
| server adapters/duckdb                                  | 451       | 15%   |
| native code                                             | 323       | 11%   |
| package hono                                            | 262       | 9%    |
| garbage collection                                      | 251       | 8%    |
| node built-ins                                          | 97        | 3%    |
| V8 and native code                                      | 30        | 1%    |

| Function                      | Where                                                                | Self time | Share |
| ----------------------------- | -------------------------------------------------------------------- | --------- | ----- |
| `plain`                       | `server/dist/adapters/duckdb/cache.js:23`                            | 405       | 13%   |
| `json`                        | `node_modules/hono/dist/context.js:336`                              | 261       | 9%    |
| `(garbage collector)`         | ``                                                                   | 251       | 8%    |
| `decodeUTF8`                  | ``                                                                   | 194       | 6%    |
| `decode`                      | `node:internal/encoding:482`                                         | 91        | 3%    |
| `(anonymous)`                 | ``                                                                   | 86        | 3%    |
| `convertRowObjectsFromChunks` | `node_modules/@duckdb/node-api/lib/convertRowObjectsFromChunks.js:4` | 79        | 3%    |
| `visitRowValues`              | `node_modules/@duckdb/node-api/lib/DuckDBDataChunk.js:205`           | 70        | 2%    |
| `getStringBytes`              | `node_modules/@duckdb/node-api/lib/vectors/dataAccessors.js:89`      | 70        | 2%    |
| `convertRowObjects`           | `node_modules/@duckdb/node-api/lib/DuckDBResultReader.js:200`        | 66        | 2%    |

## L4 Drill into Spending ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 760       | 97%   |
| native code                                             | 5         | 1%    |
| node built-ins                                          | 5         | 1%    |
| package @duckdb/node-api                                | 3         | 0%    |
| V8 and native code                                      | 3         | 0%    |
| package hono                                            | 2         | 0%    |
| package zod                                             | 1         | 0%    |
| package pino                                            | 1         | 0%    |

| Function        | Where                                                                 | Self time | Share |
| --------------- | --------------------------------------------------------------------- | --------- | ----- |
| `(anonymous)`   | ``                                                                    | 5         | 1%    |
| `(program)`     | ``                                                                    | 3         | 0%    |
| `nextTick`      | `node:internal/process/task_queues:113`                               | 1         | 0%    |
| `json`          | `node_modules/hono/dist/context.js:336`                               | 1         | 0%    |
| `fromRawVector` | `node_modules/@duckdb/node-api/lib/vectors/DuckDBVarCharVector.js:30` | 1         | 0%    |
| `isPlainObject` | `node_modules/zod/v4/core/util.js:236`                                | 1         | 0%    |
| `(anonymous)`   | `node_modules/hono/dist/request.js:105`                               | 1         | 0%    |
| `get`           | `node:_http_incoming:121`                                             | 1         | 0%    |
| `utcDate`       | `node:internal/http:24`                                               | 1         | 0%    |
| `cache`         | `node:internal/http:29`                                               | 1         | 0%    |

## L2 Switch the main currency ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 1569      | 78%   |
| native code                                             | 159       | 8%    |
| node built-ins                                          | 80        | 4%    |
| server adapters/duckdb                                  | 70        | 3%    |
| package @duckdb/node-api                                | 43        | 2%    |
| package hono                                            | 27        | 1%    |
| garbage collection                                      | 25        | 1%    |
| V8 and native code                                      | 24        | 1%    |

| Function              | Where                                                                 | Self time | Share |
| --------------------- | --------------------------------------------------------------------- | --------- | ----- |
| `(anonymous)`         | ``                                                                    | 137       | 7%    |
| `decode`              | `node:internal/encoding:482`                                          | 58        | 3%    |
| `(anonymous)`         | `server/dist/adapters/duckdb/state.js:16`                             | 39        | 2%    |
| `plain`               | `server/dist/adapters/duckdb/cache.js:23`                             | 27        | 1%    |
| `(garbage collector)` | ``                                                                    | 25        | 1%    |
| `(program)`           | ``                                                                    | 24        | 1%    |
| `json`                | `node_modules/hono/dist/context.js:336`                               | 23        | 1%    |
| `writeUtf8String`     | ``                                                                    | 18        | 1%    |
| `(anonymous)`         | `node_modules/@duckdb/node-api/lib/convertRowObjectsFromChunks.js:10` | 6         | 0%    |
| `convertRowObjects`   | `node_modules/@duckdb/node-api/lib/DuckDBResultReader.js:200`         | 5         | 0%    |

## L5 Save a journal file: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 148121    | 90%   |
| server adapters/hledger                                 | 9596      | 6%    |
| garbage collection                                      | 3594      | 2%    |
| native code                                             | 1583      | 1%    |
| V8 and native code                                      | 1021      | 1%    |
| node built-ins                                          | 923       | 1%    |
| package @duckdb/node-api                                | 213       | 0%    |
| server adapters/duckdb                                  | 90        | 0%    |

| Function              | Where                                        | Self time | Share |
| --------------------- | -------------------------------------------- | --------- | ----- |
| `parseHledgerJson`    | `server/dist/adapters/hledger/json.js:2`     | 9085      | 5%    |
| `(garbage collector)` | ``                                           | 3594      | 2%    |
| `(anonymous)`         | ``                                           | 1462      | 1%    |
| `(program)`           | ``                                           | 1021      | 1%    |
| `exithandler`         | `node:child_process:378`                     | 289       | 0%    |
| `write`               | `node:string_decoder:76`                     | 210       | 0%    |
| `(anonymous)`         | `server/dist/adapters/hledger/ledger.js:185` | 206       | 0%    |
| `(anonymous)`         | `server/dist/adapters/hledger/json.js:3`     | 203       | 0%    |
| `decode`              | ``                                           | 92        | 0%    |
| `FastBuffer`          | `node:internal/buffer:960`                   | 72        | 0%    |

## L6 Sync now after a push: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 152507    | 88%   |
| server adapters/hledger                                 | 8096      | 5%    |
| garbage collection                                      | 4032      | 2%    |
| native code                                             | 3053      | 2%    |
| V8 and native code                                      | 2306      | 1%    |
| node built-ins                                          | 2240      | 1%    |
| package @duckdb/node-api                                | 603       | 0%    |
| package hono                                            | 242       | 0%    |

| Function              | Where                                    | Self time | Share |
| --------------------- | ---------------------------------------- | --------- | ----- |
| `parseHledgerJson`    | `server/dist/adapters/hledger/json.js:2` | 7725      | 4%    |
| `(garbage collector)` | ``                                       | 4032      | 2%    |
| `(program)`           | ``                                       | 2306      | 1%    |
| `(anonymous)`         | ``                                       | 2230      | 1%    |
| `writeUtf8String`     | ``                                       | 604       | 0%    |
| `exithandler`         | `node:child_process:378`                 | 275       | 0%    |
| `write`               | `node:string_decoder:76`                 | 241       | 0%    |
| `emit`                | `node:events:489`                        | 206       | 0%    |
| `(anonymous)`         | `server/dist/adapters/hledger/json.js:3` | 175       | 0%    |
| `onChildStdout`       | `node:child_process:466`                 | 162       | 0%    |
