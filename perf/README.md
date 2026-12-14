# perf/: measurements for task 5

Scripts that measure the running system, for
[tasks/task5/spec.md](/tasks/task5/spec.md). They run from the
[Makefile](/Makefile) only, never in CI or in the git hooks: they need Docker, a
browser and minutes of time. CI only installs and typechecks them.

## Running

```sh
make prices    # once: real prices from Yahoo into perf/.cache/prices/
make journal   # the 10-year journal in perf/.data/journals/10y/
make image     # the Docker image, tagged with HEAD so /version names the commit
make load      # or profile, explain, lighthouse; JOURNAL=test for the small journal
make baseline  # everything, on the test journal and the large one
```

`make` enters the `perf` dev shell (`nix develop .#perf`), which adds k6 to the
default one. Commit before `make image`: the results are named after the commit the
image reports, so measurements of uncommitted code would carry the wrong name.

## What runs

Every measurement starts the Docker image with 2 CPUs and 4 GB (`PERF_CPUS`,
`PERF_MEMORY`), a data volume, a git remote seeded from the journal, and the fake
pricehist of the tests, so nothing leaves the machine. The server logs at `debug`,
which adds the time of each ingest stage and each hledger run.

| Target       | Script                | Measures                                                                                                                                                                                                                |
| ------------ | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prices`     | `journal/prices.ts`   | Fetches each ticker once, no pause between requests; prints each request's time.                                                                                                                                        |
| `journal`    | `journal/generate.ts` | Writes the journal from a fixed seed and the cached prices.                                                                                                                                                             |
| `load`       | `load.ts`             | L1–L6: start-ups, then k6 replays of the page's own requests (recorded in Chromium by `lib/record.ts`) at 1 and 4 users, then saves and syncs. p50/p95/p99 per run, spread over runs, CPU against waiting, peak memory. |
| `profile`    | `profile.ts`          | The same scenarios once each with node's inspector: a V8 CPU profile per scenario (`.cpuprofile`, opens in Chrome DevTools) and the CPU split between node, hledger and waiting.                                        |
| `explain`    | `explain.ts`          | On a copy of the server's `cache.duckdb`: row counts, keys and indexes, each widget query's time and `EXPLAIN ANALYZE`, and the ingest's table swap with and without the keys.                                          |
| `lighthouse` | `web.ts`              | Lighthouse (desktop) and web-vitals (LCP, CLS, INP over range, drill and currency switches). `PAGESPEED_URL=<url>` adds one PageSpeed Insights run.                                                                     |

## Reading the results

`perf/results/<commit>-<journal>-<kind>.md` is the readable report and `.json` the
raw numbers. A cell `120 (110–135, 6%)` is the median over the repeated runs, the
lowest and highest run, and the coefficient of variation.

CPU is CPU time over wall time, measured from the container's cgroup and
`/proc/1` (node is PID 1): 100% is one core busy. "hledger/git" is the CPU of the
child processes node waited for. The V8 profile covers node's main thread only:
DuckDB's threads and hledger show there as idle, which is why the counters are
measured too.
