# Profile: test journal, commit bc1da0d

Measured by `perf/profile.ts` against the Docker image, limited to 2 CPUs and 4g.
One run of each scenario. Times in ms. CPU columns are CPU time; their sum can exceed the wall time
when work runs in parallel (hledger runs per currency at once; DuckDB uses threads).

## CPU against waiting

| #   | Scenario                           | Wall | node CPU | hledger/git CPU | Container CPU | Waiting | Heap used (MB) | Container peak (MB) |
| --- | ---------------------------------- | ---- | -------- | --------------- | ------------- | ------- | -------------- | ------------------- |
| L6  | Start-up to ready (first ingest)   | 2341 | 1170     | 2340            | 3545          | 568     | 57             | 238                 |
| L1  | Open the dashboard (all time) ×10  | 1053 | 1010     | 0               | 1128          | 489     | 66             | 363                 |
| L3  | Open the dashboard (last year) ×10 | 812  | 740      | 0               | 886           | 369     | 43             | 409                 |
| L3  | Unfold Exchange rates ×10          | 595  | 150      | 0               | 297           | 446     | 79             | 407                 |
| L4  | Drill into Spending ×10            | 576  | 130      | 0               | 322           | 415     | 80             | 398                 |
| L2  | Switch the main currency ×10       | 954  | 890      | 0               | 1201          | 354     | 63             | 392                 |
| L5  | Save a journal file                | 342  | 110      | 310             | 571           | 57      | 75             | 408                 |
| L6  | Sync now after a push              | 500  | 120      | 260             | 608           | 196     | 86             | 406                 |

## L6 Start-up to ready (first ingest): node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 1461      | 67%   |
| node built-ins                                          | 358       | 16%   |
| native code                                             | 164       | 8%    |
| package @duckdb/node-api                                | 50        | 2%    |
| garbage collection                                      | 39        | 2%    |
| package zod                                             | 19        | 1%    |
| server adapters/hledger                                 | 16        | 1%    |
| package echarts                                         | 15        | 1%    |

| Function                   | Where                                                    | Self time | Share |
| -------------------------- | -------------------------------------------------------- | --------- | ----- |
| `compileSourceTextModule`  | `node:internal/modules/esm/utils:317`                    | 94        | 4%    |
| `internalModuleStat`       | ``                                                       | 71        | 3%    |
| `(garbage collector)`      | ``                                                       | 39        | 2%    |
| `get`                      | `node:internal/modules/package_json_reader:80`           | 31        | 1%    |
| `getPackageScopeConfig`    | `node:internal/modules/package_json_reader:222`          | 25        | 1%    |
| `getPackageScopeConfig`    | ``                                                       | 18        | 1%    |
| `wrapSafe`                 | `node:internal/modules/cjs/loader:1819`                  | 17        | 1%    |
| `closeSync`                | `node_modules/@duckdb/node-api/lib/DuckDBAppender.js:20` | 17        | 1%    |
| `compileForInternalLoader` | `node:internal/bootstrap/realm:383`                      | 12        | 1%    |
| `(anonymous)`              | `server/dist/view/format.js:1`                           | 12        | 1%    |

## L1 Open the dashboard (all time) ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 915       | 77%   |
| native code                                             | 105       | 9%    |
| package @duckdb/node-api                                | 38        | 3%    |
| node built-ins                                          | 27        | 2%    |
| V8 and native code                                      | 22        | 2%    |
| server adapters/duckdb                                  | 20        | 2%    |
| garbage collection                                      | 19        | 2%    |
| package hono                                            | 13        | 1%    |

| Function              | Where                                                                 | Self time | Share |
| --------------------- | --------------------------------------------------------------------- | --------- | ----- |
| `(anonymous)`         | ``                                                                    | 92        | 8%    |
| `(program)`           | ``                                                                    | 22        | 2%    |
| `(garbage collector)` | ``                                                                    | 19        | 2%    |
| `plain`               | `server/dist/adapters/duckdb/cache.js:23`                             | 11        | 1%    |
| `json`                | `node_modules/hono/dist/context.js:336`                               | 8         | 1%    |
| `writeUtf8String`     | ``                                                                    | 7         | 1%    |
| `unenroll`            | `node:timers:73`                                                      | 6         | 1%    |
| `convertRowObjects`   | `node_modules/@duckdb/node-api/lib/DuckDBResultReader.js:200`         | 5         | 0%    |
| `(anonymous)`         | `node_modules/@duckdb/node-api/lib/convertRowObjectsFromChunks.js:10` | 4         | 0%    |
| `columnNames`         | `node_modules/@duckdb/node-api/lib/DuckDBResultReader.js:46`          | 4         | 0%    |

## L3 Open the dashboard (last year) ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 744       | 80%   |
| native code                                             | 81        | 9%    |
| V8 and native code                                      | 26        | 3%    |
| package @duckdb/node-api                                | 25        | 3%    |
| node built-ins                                          | 15        | 2%    |
| package hono                                            | 11        | 1%    |
| garbage collection                                      | 8         | 1%    |
| server adapters/duckdb                                  | 7         | 1%    |

| Function              | Where                                                           | Self time | Share |
| --------------------- | --------------------------------------------------------------- | --------- | ----- |
| `(anonymous)`         | ``                                                              | 71        | 8%    |
| `(program)`           | ``                                                              | 26        | 3%    |
| `(garbage collector)` | ``                                                              | 8         | 1%    |
| `json`                | `node_modules/hono/dist/context.js:336`                         | 6         | 1%    |
| `writeUtf8String`     | ``                                                              | 5         | 1%    |
| `plain`               | `server/dist/adapters/duckdb/cache.js:23`                       | 4         | 0%    |
| `writeString`         | ``                                                              | 3         | 0%    |
| `convertRowObjects`   | `node_modules/@duckdb/node-api/lib/DuckDBResultReader.js:200`   | 2         | 0%    |
| `getStringBytes`      | `node_modules/@duckdb/node-api/lib/vectors/dataAccessors.js:89` | 2         | 0%    |
| `Readable.read`       | `node:internal/streams/readable:657`                            | 2         | 0%    |

## L3 Unfold Exchange rates ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 654       | 91%   |
| package @duckdb/node-api                                | 16        | 2%    |
| server adapters/duckdb                                  | 16        | 2%    |
| native code                                             | 10        | 1%    |
| package hono                                            | 8         | 1%    |
| node built-ins                                          | 6         | 1%    |
| V8 and native code                                      | 5         | 1%    |
| package zod                                             | 3         | 0%    |

| Function          | Where                                                                 | Self time | Share |
| ----------------- | --------------------------------------------------------------------- | --------- | ----- |
| `plain`           | `server/dist/adapters/duckdb/cache.js:23`                             | 10        | 1%    |
| `json`            | `node_modules/hono/dist/context.js:336`                               | 7         | 1%    |
| `(anonymous)`     | ``                                                                    | 5         | 1%    |
| `(program)`       | ``                                                                    | 5         | 1%    |
| `(anonymous)`     | `server/dist/adapters/duckdb/cache.js:131`                            | 3         | 0%    |
| `getItem`         | `node_modules/@duckdb/node-api/lib/vectors/DuckDBVarCharVector.js:42` | 3         | 0%    |
| `decode`          | `node:internal/encoding:482`                                          | 3         | 0%    |
| `stringFromValue` | `node_modules/@duckdb/node-api/lib/DuckDBValueConverters.js:81`       | 2         | 0%    |
| `(anonymous)`     | `node_modules/@duckdb/node-api/lib/convertRowObjectsFromChunks.js:10` | 2         | 0%    |
| `decodeUTF8`      | ``                                                                    | 2         | 0%    |

## L4 Drill into Spending ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 668       | 97%   |
| native code                                             | 7         | 1%    |
| node built-ins                                          | 5         | 1%    |
| package @duckdb/node-api                                | 4         | 1%    |
| server adapters/duckdb                                  | 2         | 0%    |
| V8 and native code                                      | 1         | 0%    |
| server app/widgets                                      | 1         | 0%    |
| package hono                                            | 1         | 0%    |

| Function            | Where                                                       | Self time | Share |
| ------------------- | ----------------------------------------------------------- | --------- | ----- |
| `(anonymous)`       | ``                                                          | 5         | 1%    |
| `run`               | `node_modules/@duckdb/node-api/lib/DuckDBConnection.js:49`  | 1         | 0%    |
| `(program)`         | ``                                                          | 1         | 0%    |
| `utcDate`           | `node:internal/http:24`                                     | 1         | 0%    |
| `prepareSelect`     | `server/dist/adapters/duckdb/cache.js:100`                  | 1         | 0%    |
| `run`               | `server/dist/app/widgets.js:90`                             | 1         | 0%    |
| `extractStatements` | `node_modules/@duckdb/node-api/lib/DuckDBConnection.js:166` | 1         | 0%    |
| `#dispatch`         | `node_modules/hono/dist/hono-base.js:261`                   | 1         | 0%    |
| `writeString`       | ``                                                          | 1         | 0%    |
| `toSortedArray`     | `node:internal/deps/undici/undici:11421`                    | 1         | 0%    |

## L2 Switch the main currency ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 863       | 81%   |
| native code                                             | 100       | 9%    |
| V8 and native code                                      | 24        | 2%    |
| node built-ins                                          | 22        | 2%    |
| package @duckdb/node-api                                | 22        | 2%    |
| server adapters/duckdb                                  | 15        | 1%    |
| package hono                                            | 7         | 1%    |
| garbage collection                                      | 4         | 0%    |

| Function              | Where                                                                 | Self time | Share |
| --------------------- | --------------------------------------------------------------------- | --------- | ----- |
| `(anonymous)`         | ``                                                                    | 86        | 8%    |
| `(program)`           | ``                                                                    | 24        | 2%    |
| `plain`               | `server/dist/adapters/duckdb/cache.js:23`                             | 10        | 1%    |
| `writeUtf8String`     | ``                                                                    | 8         | 1%    |
| `json`                | `node_modules/hono/dist/context.js:336`                               | 5         | 0%    |
| `(garbage collector)` | ``                                                                    | 4         | 0%    |
| `writeString`         | ``                                                                    | 4         | 0%    |
| `getStringBytes`      | `node_modules/@duckdb/node-api/lib/vectors/dataAccessors.js:89`       | 3         | 0%    |
| `getItem`             | `node_modules/@duckdb/node-api/lib/vectors/DuckDBVarCharVector.js:42` | 3         | 0%    |
| `fromRawVector`       | `node_modules/@duckdb/node-api/lib/vectors/DuckDBVarCharVector.js:30` | 2         | 0%    |

## L5 Save a journal file: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 405       | 87%   |
| native code                                             | 20        | 4%    |
| server adapters/hledger                                 | 14        | 3%    |
| node built-ins                                          | 11        | 2%    |
| V8 and native code                                      | 6         | 1%    |
| package @duckdb/node-api                                | 3         | 1%    |
| package hono                                            | 2         | 0%    |
| server adapters/duckdb                                  | 2         | 0%    |

| Function           | Where                                                 | Self time | Share |
| ------------------ | ----------------------------------------------------- | --------- | ----- |
| `(anonymous)`      | ``                                                    | 13        | 3%    |
| `parseHledgerJson` | `server/dist/adapters/hledger/json.js:2`              | 13        | 3%    |
| `(program)`        | ``                                                    | 6         | 1%    |
| `spawn`            | ``                                                    | 3         | 1%    |
| `append`           | `server/dist/adapters/duckdb/cache.js:144`            | 2         | 0%    |
| `createValue`      | `node_modules/@duckdb/node-api/lib/createValue.js:11` | 2         | 0%    |
| `spawn`            | `node:child_process:805`                              | 1         | 0%    |
| `(anonymous)`      | `node_modules/hono/dist/request.js:105`               | 1         | 0%    |
| `(anonymous)`      | `server/dist/adapters/git/repo.js:98`                 | 1         | 0%    |
| `Readable.push`    | `node:internal/streams/readable:395`                  | 1         | 0%    |

## L6 Sync now after a push: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 562       | 90%   |
| native code                                             | 23        | 4%    |
| server adapters/hledger                                 | 13        | 2%    |
| node built-ins                                          | 11        | 2%    |
| package @duckdb/node-api                                | 5         | 1%    |
| V8 and native code                                      | 3         | 0%    |
| server adapters/duckdb                                  | 2         | 0%    |
| package zod                                             | 1         | 0%    |

| Function                       | Where                                      | Self time | Share |
| ------------------------------ | ------------------------------------------ | --------- | ----- |
| `(anonymous)`                  | ``                                         | 19        | 3%    |
| `parseHledgerJson`             | `server/dist/adapters/hledger/json.js:2`   | 12        | 2%    |
| `spawn`                        | ``                                         | 3         | 1%    |
| `(program)`                    | ``                                         | 3         | 0%    |
| `nextTick`                     | `node:internal/process/task_queues:113`    | 1         | 0%    |
| `addChunk`                     | `node:internal/streams/readable:558`       | 1         | 0%    |
| `writeString`                  | ``                                         | 1         | 0%    |
| `readableAddChunkPushByteMode` | `node:internal/streams/readable:471`       | 1         | 0%    |
| `select`                       | `server/dist/adapters/duckdb/state.js:138` | 1         | 0%    |
| `_addHeaderLine`               | `node:_http_incoming:453`                  | 1         | 0%    |
