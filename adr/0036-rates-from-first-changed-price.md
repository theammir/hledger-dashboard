> 🤖 Drafted by AI from [tasks/task5/bottlenecks.md](/tasks/task5/bottlenecks.md) and the author's answers in [tasks/task5/ai/04-rates-library.md](/tasks/task5/ai/04-rates-library.md); reviewed by the author.

# 0036. Daily rates recomputed from the first changed price, from prices only, as CSV

- Status: proposed
- Date: 2026-12-15
- Assignment: task5

## Context

ADR [0006](/adr/0006-duckdb-derived-cache.md) has hledger compute a daily rate for every commodity in every currency,
and rebuilds the whole cache, rates included, on every new revision. On the 10-year
journal ([tasks/task5/bottlenecks.md](/tasks/task5/bottlenecks.md)) that is five
hledger runs of 53–92 s each at every start-up, save, sync and price fetch, 81% of a
116 s ingest. Each run parsed all 51,400 transactions, though valuation only reads
`P` records, and printed 82 MB of JSON, which Node then parsed again (8.4 s, the
busiest function in the profile). The five runs went at once on 2 CPUs, each holding
its report in memory; a save was killed at 4 GB.

Probes on the same journal (UAH, one run): the whole journal as JSON took 22.0 s and
659 MB; as CSV 13.5 s and 506 MB; prices only as CSV 11.4 s and 364 MB, with output
identical to the whole journal's. A run starting from 2025-06-01 instead of 2016 took
5.9 s instead of 34.5 s, and all 16,298 shared values matched.

## Decision Drivers

- Numbers must still match what `hledger -X` prints (ADR 0006): no valuation of our
  own.
- A save or a new day must not cost a full recomputation on a large journal.
- Peak memory of an ingest must fit the 4 GB container.
- Retroactive edits must still be handled without special cases in the app.

## Considered Options

### Option A: keep the full rebuild, only make each run cheaper

Prices-only probe, CSV, at most one run per CPU.

- Pro: no state about previous runs.
- Con: every ingest still values ten years, about 2 × 11 s per currency on 2 CPUs; a
  new day or a typo fix in a transaction pays the same.

### Option B: compute again only from the earliest changed price, on top of A

A rate on day D depends only on price records dated D or earlier. The cache stores,
next to the rates, a basis: the first and last day, the commodities, the currencies,
and a short digest of each day's price records (in the order hledger reads them,
since the last one of a day wins). The next ingest compares it with the journal's
prices plus the pending ones. Days before the first changed day are kept for the
commodities and currencies that were already there; each currency runs once from that
day, and a new commodity or currency runs from the first day. A change of the first
transaction's date starts over.

- Pro: a new day computes one day; a new price computes from its date; a transaction
  edit that touches no price computes nothing.
- Pro: still hledger's numbers: kept rows are rows hledger printed for the same
  prices.
- Con: a basis to store and keep in step with the rates; both are written in the same
  transaction.
- Con: an edit to an old price still recomputes from that day on.

### Option C: compute rates in DuckDB from the `price` table

- Pro: no hledger runs during an ingest.
- Con: reverse and chained prices, and the rule for several prices on one day, would
  be ours to write and keep equal to hledger's. Rejected by ADR 0006's driver.

## Decision

Chosen: **Option B**, which includes A's changes. It keeps hledger as the only source
of rates and makes the common ingests (a new day, a pending price, a save that does
not touch prices) nearly free of hledger runs. In detail:

- The probe journal is `decimal-mark .`, the `P` records and one posting per
  commodity, sent on standard input (`-f -`). It no longer includes the journal, so
  it no longer sees the journal's own `decimal-mark` or commodity formats. The prices
  the app fetches are already written with `.` (ADR 0008).
- Reports are read as CSV with `-c '1.000000000000000000 <CUR>'`, 18 places. With 10
  places the values equal the old JSON floats exactly on the 10-year journal; 18 keeps
  more digits for very small rates.
- At most one hledger run per CPU (`availableParallelism()`).
- Kept rows stay in `store.rate`; only the new rows are inserted. The basis is stored
  as JSON in `store.rate_basis`, which widgets do not see.

## Consequences

- Positive: rates of a new day, a pending price or a save that does not touch prices
  take seconds instead of minutes on the large journal (measured in
  [tasks/task5/bottlenecks.md](/tasks/task5/bottlenecks.md) after the change).
- Positive: no JSON rate reports in Node any more; `parseHledgerJson` is left for
  `print`.
- Negative: rates could become wrong if hledger valuation started to depend on
  anything other than `P` records, for example if the app turned on
  `--infer-market-prices`. The probe would then have to carry those inputs too.
- Negative: a journal that writes decimal commas in `P` records would be read wrongly
  by the probe; so would the prices the app appends to it (ADR 0008).
- Follow-up: on acceptance, ADR 0006 becomes `accepted, amended by 0036`. This ADR
  changes two of its parts: the rate table is no longer rebuilt in full on every
  revision, and the probe holds prices only. Its `-c` precision note still holds, now
  with 18 places.
