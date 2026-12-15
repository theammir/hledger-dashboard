> 🤖 Drafted by AI from [tasks/task1/ai/02-task1-input.md](/tasks/task1/ai/02-task1-input.md) and [tasks/task1/ai/03-stack-answers.md](/tasks/task1/ai/03-stack-answers.md); reviewed by the author.

# 0006. DuckDB as a rebuildable cache, with valuation done by hledger

- Status: accepted, amended by [adr/0036-rates-from-first-changed-price.md](/adr/0036-rates-from-first-changed-price.md)
- Date: 2026-12-06
- Assignment: task1

## Context

The journals in git are the only source of truth. Widgets need cheap queries over
arbitrary date ranges: net worth over time, spending per category, exchange rates,
all shown in a display currency the user can switch. The author's earlier Grafana
setup showed that time-bucketed data is easy to query across ranges. Journals are
edited retroactively (fixing old transactions, backfilling prices).

Tested with hledger 1.52.4: hledger's `-X` valuation already finds reverse and
chained prices (UAH → EUR through USD; AAPL → UAH through USD).

## Decision Drivers

- Arbitrary date ranges must be cheap.
- Numbers must match what `hledger -X` prints, so the dashboard and the CLI agree.
- Retroactive edits must not need special handling.
- No extra server process to run.

## Considered Options

### Option A: DuckDB, rebuilt from the journal on every new revision

- Pro: embedded and columnar; fast aggregations, `date_trunc`/`time_bucket`,
  window functions for running balances, `ASOF JOIN` for "latest price on or before".
- Pro: a full rebuild makes retroactive edits a non-issue.
- Pro: SQL over a fixed schema is a safe target for LLM-generated widget queries.
- Con: a second representation of the data that must stay consistent with hledger.

### Option B: Time-series database (TimescaleDB, InfluxDB, VictoriaMetrics)

- Pro: built for range queries and downsampling; integrates with Grafana.
- Con: optimised for appending; retroactive edits mean deleting and re-writing series.
- Con: a separate server; double-entry postings fit a metrics model poorly.

### Option C: SQLite

- Pro: embedded, ubiquitous, tiny.
- Con: row-oriented and slower for analytical scans; no `ASOF JOIN`.

### Option D: No database; call `hledger` per widget request

- Pro: zero duplication; always exact.
- Con: every widget and every range change spawns hledger and re-parses the journal;
  drill-downs and many widgets multiply the cost.

## Decision

Chosen: **Option A**. Postings are stored in their own commodity. Conversion uses a
daily rate table that hledger itself computes. A probe journal holds one unit of
every commodity and is run through
`hledger bal -D -H --value=end,<CUR> -O csv`. Ten years × 4 commodities took 146 ms
per display currency. Net worth on day D is then the running sum of postings up to D
times D's rate, and spending in a range is a plain `WHERE date BETWEEN`.

## Consequences

- Positive: valuation semantics stay hledger's, so inverse and cross rates need no
  code of our own.
- Positive: the cache file can be deleted at any time and rebuilt.
- Negative: the probe needs an explicit display precision (`-c 'UAH 1.00000000'`);
  otherwise hledger rounds rates to the commodity's display style.
- Negative: app state that is not in the journal (widgets, layout, main currency)
  cannot live in the disposable cache. It goes into a separate persistent store.
- Follow-up: a consistency test compares cached net worth with
  `hledger bal -X <CUR> -e <date>` on a fixture journal.
