> 🤖 Drafted by AI from [tasks/task2/ai/12-stage-b-prices-and-webhooks-answers.md](/tasks/task2/ai/12-stage-b-prices-and-webhooks-answers.md); reviewed by the author.

# 0017. Price sources set in the dashboard, fetched from the last known price

- Status: proposed
- Date: 2026-12-08
- Assignment: task2

## Context

[ADR 0008](/adr/0008-price-fetching.md) fetches prices daily over a trailing window
for pairs that come from commodity tags plus "the source configured per commodity",
and commits them with the next edit. It left open where that configuration lives.

Before this project, the author kept a separate settings file that maps each
commodity to a `pricehist` source and that source's ticker. The prices journal was
parsed for the latest `P` record of each commodity, and only the days after it were
requested. After new records were appended, the file was reformatted: the records of
each day sorted, and each day separated by a blank line on both sides.

The author wants that behaviour, but set up in the dashboard instead of a file, so
that a new commodity in the journal is priced with as little effort as possible.

## Decision Drivers

- A new commodity in the journal is noticed and priced with a few clicks, without
  editing a file or restarting the server.
- No day is fetched twice, and no gap is left when a source publishes late.
- The prices journal stays readable and gives small, ordered diffs.
- Price sources are checked before they are saved.

## Considered Options

### Where the source of each commodity is configured

#### Option A1: a settings file in the server (the author's previous setup)

- Pro: simple, and can be reviewed in git.
- Con: a new commodity needs a file edit and a restart; the dashboard cannot help.

#### Option A2: tags on the journal's `commodity` directives

For example `commodity VOO ; pricehist: yahoo VOO`.

- Pro: travels with the journal; editable from any text editor.
- Con: every change through the dashboard becomes a commit in the author's repo.
- Con: the tag value needs its own small parser, and a typo is found only at fetch time.

#### Option A3: a `price_source` table in `state.duckdb`, edited in the dashboard

- Pro: the dashboard can list commodities without a source, suggest one, test it and
  save it in one place.
- Pro: a row version protects it like the other settings.
- Con: the sources are not in the journal repo; losing `state.duckdb` loses them.

### Which days are fetched

#### Option B1: a trailing window, as ADR 0008 says

- Pro: no state to look up.
- Con: a source that is late by more than the window leaves a gap; a new commodity
  gets no history.

#### Option B2: from the day after the latest known price of the pair

- Pro: nothing is fetched twice, and a late source is caught up on the next run.
- Pro: a new commodity is fetched from its first posting, so its history fills in.
- Con: a wrong price for a day already known is never corrected automatically.

## Decision

Chosen: **A3 and B2**.

**Price sources.** A `price_source` row maps a commodity to a `quote` commodity, a
`pricehist` source and the ticker for it, or marks the commodity as `manual` (never
fetched and no longer suggested). The **Prices** panel in the dashboard:

- lists every commodity used in the journal, except the main currency, with its source
  and the date of its latest price;
- suggests a source for each commodity without one:
  - the quote is the commodity of its latest `P` record, else the commodity it is
    bought with, else the main currency;
  - the source is Yahoo, whose tickers are `<BASE><QUOTE>=X` for a currency pair and the
    symbol itself for an asset;
- offers **Test**, which runs `pricehist` for the last 7 days and shows the rows,
  before **Save**. Saving a source fetches its prices right away.

**Fetching.** For each source, `pricehist` runs from the day after the latest known
price of the pair to today. A price is known if it is in any journal file or among
the pending prices. The cache gets a `price` table, filled from `hledger prices`
plus the pending prices, so the latest date is a query. A pair with no price yet
starts at the commodity's first posting.

**Writing the prices journal.** Which file in the repo holds the prices is a setting
(default `prices.journal`). When pending prices are committed (ADR 0008), the file is
rewritten:

- the lines before the first `P` record are kept as they are;
- `P` records are grouped by date, in date order, and sorted by commodity within a
  day;
- each day is separated from the next by one blank line;
- any other line after the first `P` record stops the commit with an error naming
  the line, so nothing the author wrote is lost.

The first such commit reformats the whole file once.

**What this changes in ADR 0008:** the trailing-window bullet and the follow-up on
where the pairs come from. The rest stands: a daily fetch into pending prices, the
pending store outside the working copy, and price commits only alongside an edit or
after an ingested push.

## Consequences

- Positive: adding a commodity to the journal is enough to see it in the Prices panel
  with a working suggestion for common currencies and tickers.
- Positive: the prices journal is ordered and readable, and each commit adds whole
  days at the end of it.
- Negative: price sources are server state, not part of the journal repo.
- Negative: a source that is wrong for a few days is not re-fetched; the author fixes
  those records by hand.
- Follow-up: on acceptance, ADR 0008 becomes `accepted, amended by 0017`, and the
  domain spec describes the `price_source` and `price` tables.
