> 🤖 Drafted by AI from [tasks/task5/ai/01-task5-input.md](/tasks/task5/ai/01-task5-input.md) (the assignment) and [tasks/task5/ai/02-scope-answers.md](/tasks/task5/ai/02-scope-answers.md); reviewed by the author.
>
> ✍️ The acceptance criteria are written by the author
> ([`fa9ef7e`](https://github.com/theammir/hledger-dashboard/commit/fa9ef7e)); the AI
> checked them against the assignment and reworded them so that each can be verified,
> at the author's request ([tasks/task5/ai/09-author-acceptance-criteria.md](/tasks/task5/ai/09-author-acceptance-criteria.md)).

# Task 5: Specification

## Intent

Find where the dashboard spends its time and memory, with numbers from the running
image on a journal far larger than the test one, and then move the weakest module
into a library of its own with its dependencies injected. Every run is reproducible
from one `make` target and names the commit it measured (`/version`).

## Scope

- **Large journal:** a deterministic generator writes years of transactions in real
  commodities (stocks, ETFs, crypto, fiat). Their prices are fetched once through
  pricehist, once per commodity, and cached outside git; the generator then works
  offline. No pause between requests for now; each request's time is logged, so a
  rate limit would show.
- **`Makefile`** with the usual scenarios: generate the journal, run the image on it,
  load test, profile, query plans, Lighthouse. Tools come from a separate dev shell
  (`nix develop .#perf`). Nothing here runs in CI or in the git hooks.
- **Measurements:** baseline, p50/p95/p99, repeats with spread, CPU against waiting,
  RAM; `EXPLAIN ANALYZE`, indexes and row counts in DuckDB; Lighthouse and web-vitals
  for the web app.
- **Library:** chosen from the numbers, then discussed with the author before any
  code moves (module scope, DI design, ADR 0035).
- **Out of scope:** staging under load (Cloudflare in front; one confirmation run
  only), the assistant, optimizing modules other than the one chosen.

## Components / modules

![Measurement setup](/tasks/task5/diagrams/perf.svg)

- `perf/journal/`: the commodity list, the price fetcher with its cache, and the
  generator of the large journal.
- `perf/`: k6 replay of the page's own requests (recorded in Chromium), profiling,
  query plans and Lighthouse; results as JSON and Markdown in `perf/results/`, named
  by commit and journal.
- The server runs from the same Docker image as staging; pricehist is faked during
  runs, so no request leaves the machine.

## Data

No new entities. Measured: `posting`, `rate`, `price`, `txn`, `account` in
`cache.duckdb`, and `state.duckdb`. The journal stays the source of truth; the cache
is rebuilt from it. Generated journals and price caches are not committed.

## Key scenarios

| #   | Trigger                                  | Measured                                                                                             |
| --- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| L1  | Open the dashboard                       | `/api/dashboard` and every widget's data, cold and warm                                              |
| L2  | Switch the main currency                 | Revaluation of all widgets in another currency                                                       |
| L3  | Heavy widgets over a whole year and more | Aggregates over all postings and daily rates (e.g. net worth by day, spending by category per month) |
| L4  | Drill into a widget                      | One widget over a narrow range                                                                       |
| L5  | Save in the journal editor               | Commit, ingest, cache rebuild; the dashboard right after                                             |
| L6  | Sync now and start-up                    | Full ingest time and peak RAM                                                                        |
| L7  | The page in a browser                    | Lighthouse scores, LCP, INP, CLS, bundle size                                                        |

Each runs at two journal sizes (test and large), several times, with concurrency of
1 and a few parallel users.

## Acceptance criteria

- [ ] AC1: `make journal` generates a large journal from a fixed seed (about 50k
      transactions, about 30 commodities, 10 years); the same seed and price cache
      give the same journal.
- [ ] AC2: `make load` and `make profile` run L1–L6 at both journal sizes and record a
      baseline with p50/p95/p99, spread over repeats, CPU vs waiting and peak RAM,
      each tagged with the `/version` SHA; `make lighthouse` reports L7. The numbers
      are in `bottlenecks.md`.
- [ ] AC3: The heaviest queries have `EXPLAIN ANALYZE` plans, row counts and an index
      review; the audit names the top 3 bottlenecks, each backed by the measured
      numbers, with suggested fixes.
- [ ] AC4: The weakest module, chosen from the audit, is a separate library with a
      typed public contract; its dependencies (hledger, concurrency) are injected,
      and it imports no implementation; `pnpm verify` and `pnpm test:all` pass.
- [ ] AC5: The optimized version reaches staging through the task 4 CI/CD (`/version`
      shows its merge commit). It is measured with the same tools, journals and
      scenarios as the baseline, and `bottlenecks.md` compares the two.
