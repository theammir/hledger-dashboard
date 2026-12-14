# Profile: 10y journal, commit 7ea8fd0

Measured by `perf/profile.ts` against the Docker image, limited to 2 CPUs and 4g.
One run of each scenario. Times in ms. CPU columns are CPU time; their sum can exceed the wall time
when work runs in parallel (hledger runs per currency at once; DuckDB uses threads).

## CPU against waiting

Stopped early: L5 Save a journal file: the server was killed for running out of memory (limit 4g).

| #   | Scenario                           | Wall   | node CPU | hledger/git CPU | Container CPU | Waiting | Heap used (MB) | Container peak (MB) |
| --- | ---------------------------------- | ------ | -------- | --------------- | ------------- | ------- | -------------- | ------------------- |
| L6  | Start-up to ready (first ingest)   | 131248 | 23460    | 225950          | 249451        | 6522    | 141            | 3427                |
| L1  | Open the dashboard (all time) ×10  | 1988   | 2800     | 0               | 2990          | 493     | 218            | 1735                |
| L3  | Open the dashboard (last year) ×10 | 1177   | 1370     | 0               | 1546          | 404     | 192            | 1744                |
| L3  | Unfold Exchange rates ×10          | 3166   | 3040     | 0               | 3815          | 1259    | 517            | 1872                |
| L4  | Drill into Spending ×10            | 677    | 240      | 0               | 447           | 453     | 518            | 1866                |
| L2  | Switch the main currency ×10       | 1862   | 2520     | 0               | 3071          | 327     | 61             | 2021                |

## L6 Start-up to ready (first ingest): node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 111640    | 85%   |
| server adapters/hledger                                 | 8893      | 7%    |
| garbage collection                                      | 4233      | 3%    |
| package @duckdb/node-api                                | 1707      | 1%    |
| node built-ins                                          | 1601      | 1%    |
| native code                                             | 1431      | 1%    |
| V8 and native code                                      | 1058      | 1%    |
| package hono                                            | 133       | 0%    |

| Function              | Where                                                       | Self time | Share |
| --------------------- | ----------------------------------------------------------- | --------- | ----- |
| `parseHledgerJson`    | `server/dist/adapters/hledger/json.js:2`                    | 8439      | 6%    |
| `(garbage collector)` | ``                                                          | 4233      | 3%    |
| `(program)`           | ``                                                          | 1058      | 1%    |
| `writeUtf8String`     | ``                                                          | 894       | 1%    |
| `appendVarchar`       | `node_modules/@duckdb/node-api/lib/DuckDBAppender.js:114`   | 452       | 0%    |
| `createValue`         | `node_modules/@duckdb/node-api/lib/createValue.js:11`       | 258       | 0%    |
| `closeSync`           | `node_modules/@duckdb/node-api/lib/DuckDBAppender.js:20`    | 235       | 0%    |
| `exithandler`         | `node:child_process:378`                                    | 232       | 0%    |
| `createStruct`        | `node_modules/@duckdb/node-api/lib/DuckDBLogicalType.js:46` | 209       | 0%    |
| `(anonymous)`         | `server/dist/adapters/hledger/json.js:3`                    | 199       | 0%    |

## L1 Open the dashboard (all time) ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 1827      | 84%   |
| native code                                             | 151       | 7%    |
| package @duckdb/node-api                                | 49        | 2%    |
| V8 and native code                                      | 40        | 2%    |
| server adapters/duckdb                                  | 33        | 2%    |
| package hono                                            | 32        | 1%    |
| node built-ins                                          | 24        | 1%    |
| package zod                                             | 9         | 0%    |

| Function                      | Where                                                                 | Self time | Share |
| ----------------------------- | --------------------------------------------------------------------- | --------- | ----- |
| `(anonymous)`                 | ``                                                                    | 136       | 6%    |
| `(program)`                   | ``                                                                    | 40        | 2%    |
| `json`                        | `node_modules/hono/dist/context.js:336`                               | 25        | 1%    |
| `plain`                       | `server/dist/adapters/duckdb/cache.js:23`                             | 23        | 1%    |
| `writeUtf8String`             | ``                                                                    | 9         | 0%    |
| `(garbage collector)`         | ``                                                                    | 7         | 0%    |
| `convertRowObjectsFromChunks` | `node_modules/@duckdb/node-api/lib/convertRowObjectsFromChunks.js:4`  | 5         | 0%    |
| `(anonymous)`                 | `node_modules/@duckdb/node-api/lib/convertRowObjectsFromChunks.js:10` | 5         | 0%    |
| `convertRowObjects`           | `node_modules/@duckdb/node-api/lib/DuckDBResultReader.js:200`         | 5         | 0%    |
| `(anonymous)`                 | `server/dist/adapters/duckdb/state.js:16`                             | 4         | 0%    |

## L3 Open the dashboard (last year) ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 1015      | 78%   |
| native code                                             | 151       | 12%   |
| package @duckdb/node-api                                | 73        | 6%    |
| V8 and native code                                      | 14        | 1%    |
| node built-ins                                          | 14        | 1%    |
| server adapters/duckdb                                  | 12        | 1%    |
| package hono                                            | 7         | 1%    |
| garbage collection                                      | 4         | 0%    |

| Function              | Where                                                                 | Self time | Share |
| --------------------- | --------------------------------------------------------------------- | --------- | ----- |
| `(anonymous)`         | ``                                                                    | 138       | 11%   |
| `getItem`             | `node_modules/@duckdb/node-api/lib/vectors/DuckDBVarCharVector.js:42` | 50        | 4%    |
| `(program)`           | ``                                                                    | 14        | 1%    |
| `writeUtf8String`     | ``                                                                    | 9         | 1%    |
| `plain`               | `server/dist/adapters/duckdb/cache.js:23`                             | 5         | 0%    |
| `(garbage collector)` | ``                                                                    | 4         | 0%    |
| `json`                | `node_modules/hono/dist/context.js:336`                               | 4         | 0%    |
| `convertRowObjects`   | `node_modules/@duckdb/node-api/lib/DuckDBResultReader.js:200`         | 4         | 0%    |
| `fetchChunk`          | `node_modules/@duckdb/node-api/lib/DuckDBResult.js:186`               | 3         | 0%    |
| `(anonymous)`         | `server/dist/adapters/duckdb/state.js:16`                             | 2         | 0%    |

## L3 Unfold Exchange rates ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 1211      | 37%   |
| package @duckdb/node-api                                | 622       | 19%   |
| server adapters/duckdb                                  | 458       | 14%   |
| native code                                             | 338       | 10%   |
| garbage collection                                      | 283       | 9%    |
| package hono                                            | 264       | 8%    |
| node built-ins                                          | 91        | 3%    |
| V8 and native code                                      | 26        | 1%    |

| Function                      | Where                                                                 | Self time | Share |
| ----------------------------- | --------------------------------------------------------------------- | --------- | ----- |
| `plain`                       | `server/dist/adapters/duckdb/cache.js:23`                             | 395       | 12%   |
| `(garbage collector)`         | ``                                                                    | 283       | 9%    |
| `json`                        | `node_modules/hono/dist/context.js:336`                               | 263       | 8%    |
| `decodeUTF8`                  | ``                                                                    | 175       | 5%    |
| `(anonymous)`                 | ``                                                                    | 111       | 3%    |
| `visitRowValues`              | `node_modules/@duckdb/node-api/lib/DuckDBDataChunk.js:205`            | 88        | 3%    |
| `decode`                      | `node:internal/encoding:482`                                          | 80        | 2%    |
| `convertRowObjects`           | `node_modules/@duckdb/node-api/lib/DuckDBResultReader.js:200`         | 79        | 2%    |
| `convertRowObjectsFromChunks` | `node_modules/@duckdb/node-api/lib/convertRowObjectsFromChunks.js:4`  | 70        | 2%    |
| `get type`                    | `node_modules/@duckdb/node-api/lib/vectors/DuckDBVarCharVector.js:36` | 64        | 2%    |

## L4 Drill into Spending ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 777       | 98%   |
| node built-ins                                          | 5         | 1%    |
| native code                                             | 4         | 0%    |
| package @duckdb/node-api                                | 3         | 0%    |
| V8 and native code                                      | 3         | 0%    |
| package zod                                             | 2         | 0%    |
| package hono                                            | 1         | 0%    |
| package @hono/node-server                               | 1         | 0%    |

| Function        | Where                                                              | Self time | Share |
| --------------- | ------------------------------------------------------------------ | --------- | ----- |
| `(program)`     | ``                                                                 | 3         | 0%    |
| `(anonymous)`   | ``                                                                 | 2         | 0%    |
| `readAll`       | `node_modules/@duckdb/node-api/lib/DuckDBResultReader.js:118`      | 1         | 0%    |
| `resume`        | `node:internal/streams/readable:1282`                              | 1         | 0%    |
| `run`           | `node_modules/@duckdb/node-api/lib/DuckDBPreparedStatement.js:193` | 1         | 0%    |
| `addListener`   | `node:events:615`                                                  | 1         | 0%    |
| `json`          | `node_modules/hono/dist/context.js:336`                            | 1         | 0%    |
| `Readable.read` | `node:internal/streams/readable:657`                               | 1         | 0%    |
| `fn`            | `node_modules/zod/v4/core/parse.js:9`                              | 1         | 0%    |
| `shutdown`      | ``                                                                 | 1         | 0%    |

## L2 Switch the main currency ×10: node's main thread

| Area                                                    | Self time | Share |
| ------------------------------------------------------- | --------- | ----- |
| idle (waiting for I/O, child processes, DuckDB threads) | 1635      | 83%   |
| native code                                             | 102       | 5%    |
| V8 and native code                                      | 85        | 4%    |
| package @duckdb/node-api                                | 41        | 2%    |
| server adapters/duckdb                                  | 32        | 2%    |
| package hono                                            | 30        | 2%    |
| garbage collection                                      | 27        | 1%    |
| node built-ins                                          | 12        | 1%    |

| Function                      | Where                                                                | Self time | Share |
| ----------------------------- | -------------------------------------------------------------------- | --------- | ----- |
| `(program)`                   | ``                                                                   | 85        | 4%    |
| `(anonymous)`                 | ``                                                                   | 81        | 4%    |
| `(garbage collector)`         | ``                                                                   | 27        | 1%    |
| `plain`                       | `server/dist/adapters/duckdb/cache.js:23`                            | 23        | 1%    |
| `json`                        | `node_modules/hono/dist/context.js:336`                              | 21        | 1%    |
| `writeUtf8String`             | ``                                                                   | 11        | 1%    |
| `convertRowObjects`           | `node_modules/@duckdb/node-api/lib/DuckDBResultReader.js:200`        | 6         | 0%    |
| `convertRowObjectsFromChunks` | `node_modules/@duckdb/node-api/lib/convertRowObjectsFromChunks.js:4` | 5         | 0%    |
| `get type`                    | `node_modules/@duckdb/node-api/lib/vectors/DuckDBDoubleVector.js:28` | 5         | 0%    |
| `writeString`                 | ``                                                                   | 4         | 0%    |
