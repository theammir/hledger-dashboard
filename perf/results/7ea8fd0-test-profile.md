# Profile: test journal, commit 7ea8fd0

Measured by `perf/profile.ts` against the Docker image, limited to 2 CPUs and 4g.
One run of each scenario. Times in ms. CPU columns are CPU time; their sum can exceed the wall time
when work runs in parallel (hledger runs per currency at once; DuckDB uses threads).

## CPU against waiting

| #   | Scenario                           | Wall | node CPU | hledger/git CPU | Container CPU | Waiting | Heap used (MB) | Container peak (MB) |
| --- | ---------------------------------- | ---- | -------- | --------------- | ------------- | ------- | -------------- | ------------------- |
| L6  | Start-up to ready (first ingest)   | 1527 | 680      | 1550            | 2255          | 400     | 82             | 254                 |
| L1  | Open the dashboard (all time) ×10  | 656  | 430      | 0               | 478           | 418     | 82             | 401                 |
| L3  | Open the dashboard (last year) ×10 | 598  | 410      | 0               | 468           | 364     | 59             | 403                 |
| L3  | Unfold Exchange rates ×10          | 431  | 80       | 0               | 157           | 353     | 42             | 395                 |
| L4  | Drill into Spending ×10            | 416  | 70       | 0               | 151           | 340     | 43             | 367                 |
| L2  | Switch the main currency ×10       | 619  | 450      | 0               | 585           | 326     | 79             | 419                 |
| L5  | Save a journal file                | 1148 | 240      | 1620            | 2082          | 107     | 89             | 478                 |
| L6  | Sync now after a push              | 1214 | 280      | 1570            | 2110          | 159     | 64             | 390                 |

## L6 Start-up to ready (first ingest): node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 944       | 65%   |
| node built-ins                                          | 232       | 16%   |
| server adapters/hledger                                 | 124       | 9%    |
| native code                                             | 47        | 3%    |
| package @duckdb/node-api                                | 26        | 2%    |
| garbage collection                                      | 21        | 1%    |
| package zod                                             | 11        | 1%    |
| package echarts                                         | 8         | 1%    |

| Function                  | Where                                                    | Self time | Share |
| ------------------------- | -------------------------------------------------------- | --------- | ----- |
| `parseHledgerJson`        | `server/dist/adapters/hledger/json.js:2`                 | 112       | 8%    |
| `compileSourceTextModule` | `node:internal/modules/esm/utils:317`                    | 51        | 4%    |
| `_storeHeader`            | `node:_http_outgoing:456`                                | 29        | 2%    |
| `internalModuleStat`      | ``                                                       | 23        | 2%    |
| `(garbage collector)`     | ``                                                       | 21        | 1%    |
| `get`                     | `node:internal/modules/package_json_reader:80`           | 18        | 1%    |
| `getPackageScopeConfig`   | `node:internal/modules/package_json_reader:222`          | 17        | 1%    |
| `closeSync`               | `node_modules/@duckdb/node-api/lib/DuckDBAppender.js:20` | 11        | 1%    |
| `wrapSafe`                | `node:internal/modules/cjs/loader:1819`                  | 8         | 1%    |
| `(anonymous)`             | `server/dist/adapters/hledger/json.js:3`                 | 6         | 0%    |

## L1 Open the dashboard (all time) ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 647       | 86%   |
| native code                                             | 55        | 7%    |
| package @duckdb/node-api                                | 13        | 2%    |
| node built-ins                                          | 12        | 2%    |
| server adapters/duckdb                                  | 7         | 1%    |
| package hono                                            | 6         | 1%    |
| V8 and native code                                      | 5         | 1%    |
| package zod                                             | 2         | 0%    |

| Function           | Where                                                      | Self time | Share |
| ------------------ | ---------------------------------------------------------- | --------- | ----- |
| `(anonymous)`      | ``                                                         | 44        | 6%    |
| `writeUtf8String`  | ``                                                         | 8         | 1%    |
| `plain`            | `server/dist/adapters/duckdb/cache.js:23`                  | 5         | 1%    |
| `(program)`        | ``                                                         | 5         | 1%    |
| `json`             | `node_modules/hono/dist/context.js:336`                    | 3         | 0%    |
| `decodeUTF8`       | ``                                                         | 2         | 0%    |
| `set`              | `node:internal/deps/undici/undici:11554`                   | 1         | 0%    |
| `writeString`      | ``                                                         | 1         | 0%    |
| `referencedParams` | `server/dist/adapters/duckdb/cache.js:37`                  | 1         | 0%    |
| `visitRowValues`   | `node_modules/@duckdb/node-api/lib/DuckDBDataChunk.js:205` | 1         | 0%    |

## L3 Open the dashboard (last year) ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 593       | 87%   |
| native code                                             | 43        | 6%    |
| node built-ins                                          | 11        | 2%    |
| package @duckdb/node-api                                | 10        | 2%    |
| V8 and native code                                      | 9         | 1%    |
| server adapters/duckdb                                  | 6         | 1%    |
| package hono                                            | 3         | 1%    |
| garbage collection                                      | 3         | 0%    |

| Function              | Where                                                                 | Self time | Share |
| --------------------- | --------------------------------------------------------------------- | --------- | ----- |
| `(anonymous)`         | ``                                                                    | 37        | 5%    |
| `(program)`           | ``                                                                    | 9         | 1%    |
| `writeUtf8String`     | ``                                                                    | 5         | 1%    |
| `plain`               | `server/dist/adapters/duckdb/cache.js:23`                             | 4         | 1%    |
| `(garbage collector)` | ``                                                                    | 3         | 0%    |
| `json`                | `node_modules/hono/dist/context.js:336`                               | 2         | 0%    |
| `parserOnIncoming`    | `node:_http_server:1167`                                              | 2         | 0%    |
| `bindValue`           | `node_modules/@duckdb/node-api/lib/DuckDBPreparedStatement.js:176`    | 1         | 0%    |
| `(anonymous)`         | `node_modules/@duckdb/node-api/lib/convertRowObjectsFromChunks.js:10` | 1         | 0%    |
| `(anonymous)`         | `server/dist/adapters/duckdb/state.js:16`                             | 1         | 0%    |

## L3 Unfold Exchange rates ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 494       | 94%   |
| package @duckdb/node-api                                | 9         | 2%    |
| native code                                             | 7         | 1%    |
| server adapters/duckdb                                  | 5         | 1%    |
| V8 and native code                                      | 3         | 1%    |
| garbage collection                                      | 3         | 1%    |
| node built-ins                                          | 3         | 1%    |
| package hono                                            | 2         | 0%    |

| Function              | Where                                                                 | Self time | Share |
| --------------------- | --------------------------------------------------------------------- | --------- | ----- |
| `plain`               | `server/dist/adapters/duckdb/cache.js:23`                             | 5         | 1%    |
| `(program)`           | ``                                                                    | 3         | 1%    |
| `(anonymous)`         | ``                                                                    | 3         | 1%    |
| `(garbage collector)` | ``                                                                    | 3         | 1%    |
| `json`                | `node_modules/hono/dist/context.js:336`                               | 2         | 0%    |
| `decodeUTF8`          | ``                                                                    | 2         | 0%    |
| `getStringBytes`      | `node_modules/@duckdb/node-api/lib/vectors/dataAccessors.js:89`       | 2         | 0%    |
| `(anonymous)`         | `node_modules/@duckdb/node-api/lib/convertRowObjectsFromChunks.js:10` | 1         | 0%    |
| `writeUtf8String`     | ``                                                                    | 1         | 0%    |
| `visitRowValues`      | `node_modules/@duckdb/node-api/lib/DuckDBDataChunk.js:205`            | 1         | 0%    |

## L4 Drill into Spending ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 481       | 98%   |
| server adapters/duckdb                                  | 2         | 0%    |
| package zod                                             | 1         | 0%    |
| native code                                             | 1         | 0%    |
| package @duckdb/node-api                                | 1         | 0%    |
| package @hono/node-server                               | 1         | 0%    |
| V8 and native code                                      | 1         | 0%    |
| node built-ins                                          | 1         | 0%    |

| Function                   | Where                                                                             | Self time | Share |
| -------------------------- | --------------------------------------------------------------------------------- | --------- | ----- |
| `(anonymous)`              | ``                                                                                | 1         | 0%    |
| `inst._zod.parse`          | `node_modules/zod/v4/core/schemas.js:1723`                                        | 1         | 0%    |
| `shallowClone`             | `node_modules/zod/v4/core/util.js:255`                                            | 1         | 0%    |
| `add`                      | `node_modules/@duckdb/node-api/lib/DuckDBPreparedStatementWeakRefCollection.js:7` | 1         | 0%    |
| `(anonymous)`              | `server/dist/adapters/duckdb/state.js:16`                                         | 1         | 0%    |
| `validateDirectReadMethod` | `node_modules/@hono/node-server/dist/index.mjs:368`                               | 1         | 0%    |
| `(program)`                | ``                                                                                | 1         | 0%    |
| `select`                   | `server/dist/adapters/duckdb/state.js:138`                                        | 1         | 0%    |
| `revision`                 | `server/dist/adapters/duckdb/cache.js:168`                                        | 1         | 0%    |
| `resOnFinish`              | `node:_http_server:1096`                                                          | 1         | 0%    |

## L2 Switch the main currency ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 600       | 86%   |
| native code                                             | 46        | 7%    |
| node built-ins                                          | 11        | 2%    |
| package @duckdb/node-api                                | 10        | 1%    |
| V8 and native code                                      | 10        | 1%    |
| server adapters/duckdb                                  | 8         | 1%    |
| package hono                                            | 5         | 1%    |
| package zod                                             | 2         | 0%    |

| Function          | Where                                                       | Self time | Share |
| ----------------- | ----------------------------------------------------------- | --------- | ----- |
| `(anonymous)`     | ``                                                          | 43        | 6%    |
| `(program)`       | ``                                                          | 10        | 1%    |
| `plain`           | `server/dist/adapters/duckdb/cache.js:23`                   | 5         | 1%    |
| `json`            | `node_modules/hono/dist/context.js:336`                     | 4         | 1%    |
| `writeUtf8String` | ``                                                          | 4         | 1%    |
| `runDefinition`   | `server/dist/app/widgets.js:54`                             | 2         | 0%    |
| `match`           | `node_modules/hono/dist/router/reg-exp-router/matcher.js:6` | 1         | 0%    |
| `(anonymous)`     | `server/dist/adapters/duckdb/state.js:16`                   | 1         | 0%    |
| `(anonymous)`     | `server/dist/adapters/duckdb/cache.js:131`                  | 1         | 0%    |
| `create`          | `node_modules/@duckdb/node-api/lib/DuckDBLogicalType.js:15` | 1         | 0%    |

## L5 Save a journal file: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 1047      | 86%   |
| server adapters/hledger                                 | 84        | 7%    |
| garbage collection                                      | 34        | 3%    |
| native code                                             | 21        | 2%    |
| node built-ins                                          | 16        | 1%    |
| V8 and native code                                      | 10        | 1%    |
| package @duckdb/node-api                                | 2         | 0%    |
| server adapters/duckdb                                  | 2         | 0%    |

| Function              | Where                                        | Self time | Share |
| --------------------- | -------------------------------------------- | --------- | ----- |
| `parseHledgerJson`    | `server/dist/adapters/hledger/json.js:2`     | 79        | 6%    |
| `(garbage collector)` | ``                                           | 34        | 3%    |
| `(anonymous)`         | ``                                           | 15        | 1%    |
| `(program)`           | ``                                           | 10        | 1%    |
| `spawn`               | ``                                           | 4         | 0%    |
| `write`               | `node:string_decoder:76`                     | 3         | 0%    |
| `exithandler`         | `node:child_process:378`                     | 2         | 0%    |
| `(anonymous)`         | `server/dist/adapters/hledger/ledger.js:185` | 2         | 0%    |
| `nextTick`            | `node:internal/process/task_queues:113`      | 2         | 0%    |
| `append`              | `server/dist/adapters/duckdb/cache.js:144`   | 1         | 0%    |

## L6 Sync now after a push: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 1047      | 82%   |
| server adapters/hledger                                 | 119       | 9%    |
| native code                                             | 66        | 5%    |
| node built-ins                                          | 22        | 2%    |
| garbage collection                                      | 13        | 1%    |
| package @duckdb/node-api                                | 6         | 0%    |
| V8 and native code                                      | 5         | 0%    |
| package hono                                            | 2         | 0%    |

| Function              | Where                                        | Self time | Share |
| --------------------- | -------------------------------------------- | --------- | ----- |
| `parseHledgerJson`    | `server/dist/adapters/hledger/json.js:2`     | 113       | 9%    |
| `(anonymous)`         | ``                                           | 58        | 5%    |
| `(garbage collector)` | ``                                           | 13        | 1%    |
| `(program)`           | ``                                           | 5         | 0%    |
| `write`               | `node:string_decoder:76`                     | 4         | 0%    |
| `spawn`               | ``                                           | 4         | 0%    |
| `nextTick`            | `node:internal/process/task_queues:113`      | 2         | 0%    |
| `(anonymous)`         | `server/dist/adapters/hledger/json.js:3`     | 2         | 0%    |
| `(anonymous)`         | `server/dist/adapters/hledger/ledger.js:163` | 2         | 0%    |
| `exithandler`         | `node:child_process:378`                     | 2         | 0%    |
