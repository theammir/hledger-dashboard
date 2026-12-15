# Profile: 10y journal, commit bc1da0d

Measured by `perf/profile.ts` against the Docker image, limited to 2 CPUs and 4g.
One run of each scenario. Times in ms. CPU columns are CPU time; their sum can exceed the wall time
when work runs in parallel (hledger runs per currency at once; DuckDB uses threads).

## CPU against waiting

| #   | Scenario                           | Wall  | node CPU | hledger/git CPU | Container CPU | Waiting | Heap used (MB) | Container peak (MB) |
| --- | ---------------------------------- | ----- | -------- | --------------- | ------------- | ------- | -------------- | ------------------- |
| L6  | Start-up to ready (first ingest)   | 93033 | 13810    | 152160          | 166002        | 10033   | 244            | 1686                |
| L1  | Open the dashboard (all time) ×10  | 1804  | 2460     | 0               | 2616          | 496     | 313            | 1185                |
| L3  | Open the dashboard (last year) ×10 | 1144  | 1420     | 0               | 1591          | 348     | 287            | 1184                |
| L3  | Unfold Exchange rates ×10          | 3006  | 3030     | 0               | 3636          | 1188    | 128            | 1322                |
| L4  | Drill into Spending ×10            | 667   | 240      | 0               | 451           | 441     | 129            | 1139                |
| L2  | Switch the main currency ×10       | 1869  | 2500     | 0               | 3070          | 334     | 100            | 1218                |
| L5  | Save a journal file                | 34936 | 6550     | 40860           | 57834         | 6019    | 663            | 2746                |
| L6  | Sync now after a push              | 27084 | 8130     | 32120           | 48919         | 2625    | 635            | 2740                |

## L6 Start-up to ready (first ingest): node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 85422     | 92%   |
| server adapters/hledger                                 | 1865      | 2%    |
| package @duckdb/node-api                                | 1660      | 2%    |
| garbage collection                                      | 1332      | 1%    |
| node built-ins                                          | 908       | 1%    |
| V8 and native code                                      | 682       | 1%    |
| native code                                             | 392       | 0%    |
| package @hledger-dashboard/rates                        | 288       | 0%    |

| Function              | Where                                                       | Self time | Share |
| --------------------- | ----------------------------------------------------------- | --------- | ----- |
| `parseHledgerJson`    | `server/dist/adapters/hledger/json.js:2`                    | 1764      | 2%    |
| `(garbage collector)` | ``                                                          | 1332      | 1%    |
| `(program)`           | ``                                                          | 682       | 1%    |
| `appendVarchar`       | `node_modules/@duckdb/node-api/lib/DuckDBAppender.js:114`   | 405       | 0%    |
| `createValue`         | `node_modules/@duckdb/node-api/lib/createValue.js:11`       | 280       | 0%    |
| `closeSync`           | `node_modules/@duckdb/node-api/lib/DuckDBAppender.js:20`    | 242       | 0%    |
| `createStruct`        | `node_modules/@duckdb/node-api/lib/DuckDBLogicalType.js:46` | 191       | 0%    |
| `endRow`              | `node_modules/@duckdb/node-api/lib/DuckDBAppender.js:35`    | 147       | 0%    |
| `writeUtf8String`     | ``                                                          | 121       | 0%    |
| `(anonymous)`         | `node_modules/@hledger-dashboard/rates/dist/probe.js:69`    | 112       | 0%    |

## L1 Open the dashboard (all time) ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 1589      | 80%   |
| native code                                             | 107       | 5%    |
| server adapters/duckdb                                  | 69        | 4%    |
| garbage collection                                      | 59        | 3%    |
| V8 and native code                                      | 59        | 3%    |
| package @duckdb/node-api                                | 35        | 2%    |
| node built-ins                                          | 24        | 1%    |
| package hono                                            | 22        | 1%    |

| Function              | Where                                                                 | Self time | Share |
| --------------------- | --------------------------------------------------------------------- | --------- | ----- |
| `(anonymous)`         | ``                                                                    | 89        | 5%    |
| `plain`               | `server/dist/adapters/duckdb/cache.js:23`                             | 64        | 3%    |
| `(garbage collector)` | ``                                                                    | 59        | 3%    |
| `(program)`           | ``                                                                    | 59        | 3%    |
| `json`                | `node_modules/hono/dist/context.js:336`                               | 19        | 1%    |
| `writeUtf8String`     | ``                                                                    | 10        | 1%    |
| `decodeUTF8`          | ``                                                                    | 5         | 0%    |
| `(anonymous)`         | `node_modules/@duckdb/node-api/lib/convertRowObjectsFromChunks.js:10` | 3         | 0%    |
| `nextTick`            | `node:internal/process/task_queues:113`                               | 3         | 0%    |
| `numberFromValue`     | `node_modules/@duckdb/node-api/lib/DuckDBValueConverters.js:66`       | 3         | 0%    |

## L3 Open the dashboard (last year) ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 1075      | 85%   |
| native code                                             | 89        | 7%    |
| node built-ins                                          | 42        | 3%    |
| package @duckdb/node-api                                | 18        | 1%    |
| V8 and native code                                      | 15        | 1%    |
| package hono                                            | 8         | 1%    |
| server adapters/duckdb                                  | 7         | 1%    |
| garbage collection                                      | 5         | 0%    |

| Function              | Where                                                          | Self time | Share |
| --------------------- | -------------------------------------------------------------- | --------- | ----- |
| `(anonymous)`         | ``                                                             | 79        | 6%    |
| `resetSocketTimeout`  | `node:_http_server:1299`                                       | 30        | 2%    |
| `(program)`           | ``                                                             | 15        | 1%    |
| `writeUtf8String`     | ``                                                             | 6         | 0%    |
| `json`                | `node_modules/hono/dist/context.js:336`                        | 6         | 0%    |
| `(garbage collector)` | ``                                                             | 5         | 0%    |
| `plain`               | `server/dist/adapters/duckdb/cache.js:23`                      | 3         | 0%    |
| `runAndRead`          | `node_modules/@duckdb/node-api/lib/DuckDBConnection.js:65`     | 3         | 0%    |
| `referencedParams`    | `server/dist/adapters/duckdb/cache.js:37`                      | 2         | 0%    |
| `createVector`        | `node_modules/@duckdb/node-api/lib/vectors/createVector.js:56` | 2         | 0%    |

## L3 Unfold Exchange rates ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 1006      | 32%   |
| package @duckdb/node-api                                | 586       | 19%   |
| server adapters/duckdb                                  | 456       | 15%   |
| native code                                             | 376       | 12%   |
| garbage collection                                      | 287       | 9%    |
| package hono                                            | 282       | 9%    |
| node built-ins                                          | 86        | 3%    |
| V8 and native code                                      | 41        | 1%    |

| Function                      | Where                                                                | Self time | Share |
| ----------------------------- | -------------------------------------------------------------------- | --------- | ----- |
| `plain`                       | `server/dist/adapters/duckdb/cache.js:23`                            | 403       | 13%   |
| `(garbage collector)`         | ``                                                                   | 287       | 9%    |
| `json`                        | `node_modules/hono/dist/context.js:336`                              | 281       | 9%    |
| `decodeUTF8`                  | ``                                                                   | 214       | 7%    |
| `(anonymous)`                 | ``                                                                   | 107       | 3%    |
| `visitRowValues`              | `node_modules/@duckdb/node-api/lib/DuckDBDataChunk.js:205`           | 80        | 3%    |
| `decode`                      | `node:internal/encoding:482`                                         | 78        | 3%    |
| `getStringBytes`              | `node_modules/@duckdb/node-api/lib/vectors/dataAccessors.js:89`      | 68        | 2%    |
| `convertRowObjects`           | `node_modules/@duckdb/node-api/lib/DuckDBResultReader.js:200`        | 68        | 2%    |
| `convertRowObjectsFromChunks` | `node_modules/@duckdb/node-api/lib/convertRowObjectsFromChunks.js:4` | 62        | 2%    |

## L4 Drill into Spending ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 769       | 98%   |
| native code                                             | 6         | 1%    |
| node built-ins                                          | 5         | 1%    |
| package @duckdb/node-api                                | 2         | 0%    |
| V8 and native code                                      | 2         | 0%    |
| package zod                                             | 1         | 0%    |
| package @hono/node-server                               | 1         | 0%    |
| package pino                                            | 1         | 0%    |

| Function            | Where                                                                 | Self time | Share |
| ------------------- | --------------------------------------------------------------------- | --------- | ----- |
| `(anonymous)`       | ``                                                                    | 4         | 1%    |
| `(program)`         | ``                                                                    | 2         | 0%    |
| `writeUtf8String`   | ``                                                                    | 1         | 0%    |
| `getBufferedUUIDv7` | `node:internal/crypto/random:459`                                     | 1         | 0%    |
| `insert`            | `node:internal/timers:426`                                            | 1         | 0%    |
| `runUntilLast`      | `node_modules/@duckdb/node-api/lib/DuckDBConnection.js:173`           | 1         | 0%    |
| `fromRawVector`     | `node_modules/@duckdb/node-api/lib/vectors/DuckDBVarCharVector.js:30` | 1         | 0%    |
| `toggleTimerRef`    | ``                                                                    | 1         | 0%    |
| `readBodyDirect`    | `node_modules/@hono/node-server/dist/index.mjs:406`                   | 1         | 0%    |
| `clearTimeout`      | `node:timers:144`                                                     | 1         | 0%    |

## L2 Switch the main currency ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 1578      | 80%   |
| native code                                             | 230       | 12%   |
| package @duckdb/node-api                                | 41        | 2%    |
| server adapters/duckdb                                  | 37        | 2%    |
| package hono                                            | 29        | 1%    |
| node built-ins                                          | 19        | 1%    |
| V8 and native code                                      | 18        | 1%    |
| garbage collection                                      | 15        | 1%    |

| Function                      | Where                                                                | Self time | Share |
| ----------------------------- | -------------------------------------------------------------------- | --------- | ----- |
| `(anonymous)`                 | ``                                                                   | 172       | 9%    |
| `writeUtf8String`             | ``                                                                   | 48        | 2%    |
| `json`                        | `node_modules/hono/dist/context.js:336`                              | 23        | 1%    |
| `plain`                       | `server/dist/adapters/duckdb/cache.js:23`                            | 23        | 1%    |
| `(program)`                   | ``                                                                   | 18        | 1%    |
| `(garbage collector)`         | ``                                                                   | 15        | 1%    |
| `decodeUTF8`                  | ``                                                                   | 7         | 0%    |
| `convertRowObjectsFromChunks` | `node_modules/@duckdb/node-api/lib/convertRowObjectsFromChunks.js:4` | 6         | 0%    |
| `(anonymous)`                 | `server/dist/adapters/duckdb/state.js:16`                            | 5         | 0%    |
| `convertRowObjects`           | `node_modules/@duckdb/node-api/lib/DuckDBResultReader.js:200`        | 4         | 0%    |

## L5 Save a journal file: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 30875     | 88%   |
| server adapters/hledger                                 | 1890      | 5%    |
| native code                                             | 913       | 3%    |
| garbage collection                                      | 572       | 2%    |
| V8 and native code                                      | 310       | 1%    |
| node built-ins                                          | 191       | 1%    |
| package @duckdb/node-api                                | 158       | 0%    |
| server domain/prices-journal                            | 41        | 0%    |

| Function              | Where                                                       | Self time | Share |
| --------------------- | ----------------------------------------------------------- | --------- | ----- |
| `parseHledgerJson`    | `server/dist/adapters/hledger/json.js:2`                    | 1809      | 5%    |
| `(anonymous)`         | ``                                                          | 888       | 3%    |
| `(garbage collector)` | ``                                                          | 572       | 2%    |
| `(program)`           | ``                                                          | 310       | 1%    |
| `createValue`         | `node_modules/@duckdb/node-api/lib/createValue.js:11`       | 41        | 0%    |
| `createStruct`        | `node_modules/@duckdb/node-api/lib/DuckDBLogicalType.js:46` | 35        | 0%    |
| `(anonymous)`         | `server/dist/adapters/hledger/ledger.js:33`                 | 34        | 0%    |
| `exithandler`         | `node:child_process:378`                                    | 32        | 0%    |
| `appendVarchar`       | `node_modules/@duckdb/node-api/lib/DuckDBAppender.js:114`   | 28        | 0%    |
| `parsePriceLine`      | `server/dist/domain/prices-journal.js:27`                   | 26        | 0%    |

## L6 Sync now after a push: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 21891     | 80%   |
| server adapters/hledger                                 | 1785      | 7%    |
| native code                                             | 1097      | 4%    |
| garbage collection                                      | 925       | 3%    |
| V8 and native code                                      | 581       | 2%    |
| node built-ins                                          | 398       | 1%    |
| package @duckdb/node-api                                | 213       | 1%    |
| server domain/prices-journal                            | 110       | 0%    |

| Function              | Where                                                       | Self time | Share |
| --------------------- | ----------------------------------------------------------- | --------- | ----- |
| `parseHledgerJson`    | `server/dist/adapters/hledger/json.js:2`                    | 1698      | 6%    |
| `(anonymous)`         | ``                                                          | 968       | 4%    |
| `(garbage collector)` | ``                                                          | 925       | 3%    |
| `(program)`           | ``                                                          | 581       | 2%    |
| `writeUtf8String`     | ``                                                          | 99        | 0%    |
| `parsePriceLine`      | `server/dist/domain/prices-journal.js:27`                   | 98        | 0%    |
| `write`               | `node:string_decoder:76`                                    | 89        | 0%    |
| `createValue`         | `node_modules/@duckdb/node-api/lib/createValue.js:11`       | 46        | 0%    |
| `match`               | `node_modules/hono/dist/router/reg-exp-router/matcher.js:6` | 44        | 0%    |
| `Readable`            | `node:internal/streams/readable:328`                        | 43        | 0%    |
