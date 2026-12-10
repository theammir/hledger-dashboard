> 🤖 Drafted by AI from [tasks/task2/ai/06-domain-input.md](/tasks/task2/ai/06-domain-input.md) and [tasks/task2/ai/05-spike-widget-format.md](/tasks/task2/ai/05-spike-widget-format.md); reviewed by the author.

# Task 2: Domain specification

The rules behind the numbers on the dashboard and the column-level schema that
widgets query. It complements [tasks/task2/spec.md](/tasks/task2/spec.md) and the
widget format in [ADR 0013](/adr/0013-widget-definition-sql-echarts.md). The
formulas are deliberately simple for this task; refining them is later work.

## Accounts and roles

The author's journals use `Assets`, `Assets:Cash`, `Assets:Bank:*`, `Assets:Invest`,
`Assets:*:Savings`, `Expenses`, `Expenses:Taxes:*`, `Income` and `Liabilities`.
hledger already infers the top-level account types from these names
(`Assets:Bank:*` and `Assets:Cash` become `C`, `Assets:Invest` becomes `A`), and
ingest stores that type. On top of the types, the dashboard assigns **roles**.

The roles come from one file in this repository, `server/config/accounts.json`.
Changing the account structure means editing that file. No code changes, and
the next ingest applies it. Each role is a list of case-insensitive regular
expressions over the full account name, and an account takes every role that
matches:

```json
{
  "roles": {
    "asset": ["^Assets(:|$)"],
    "liability": ["^Liabilities(:|$)"],
    "income": ["^Income(:|$)"],
    "expense": ["^Expenses(:|$)"],
    "cash": ["^Assets:Cash(:|$)", "^Assets:Bank(:|$)"],
    "savings": ["^Assets:[^:]+:Savings(:|$)"],
    "invested": ["^Assets:Invest(:|$)"],
    "tax": ["^Expenses:Taxes(:|$)"]
  }
}
```

The file is validated at startup; an invalid regular expression stops the server
with the role and pattern named. An account that matches no role is still
ingested and shown in account breakdowns, but no formula counts it (for example
`Equity:*`).

The alternative is tags on `account` directives in the journals. It is not used in
this task, because the author's journals do not declare most accounts and the
regular expressions cover undeclared accounts too. The author wants to explore it
later ([tasks/task2/ai/06-domain-input.md](/tasks/task2/ai/06-domain-input.md)).

## Commodities

- A `commodity` directive carries the tag `kind: currency` or `kind: asset`.
  Without the tag, the kind is `asset`.
- The tag is not called `type`, because postings inherit commodity tags and would
  then carry hledger's account `type:` and the commodity's `type:` at the same
  time (spike finding 7).
- Only a `currency` can be the main currency. The first main currency is set
  in `server/config/accounts.json` as `"defaultCurrency"`; after that it is a
  setting.
- **Precision** is the number of decimal places a commodity is displayed with.
  It comes from hledger: the `commodity` directive's format (`1,000.00 UAH` gives 2),
  or, without a directive, the most decimal places seen in the journal. It is read
  from `hledger bal -O json` (`astyle.asprecision`); `print -O json` keeps each
  amount's own style instead. It only affects display: stored amounts stay exact.

## Signs and valuation

- Amounts are stored with hledger's signs: assets and expenses positive, income,
  liabilities and equity negative.
- **Balances** (net worth, invested, liabilities) are valued at the **end** of
  each period, with that day's rate.
- **Flows** (earned, spent) are valued at the **posting date**.
- Pending (`!`) and unmarked transactions count like cleared ones, as in hledger's
  default reports.
- A commodity that has no price path to the main currency has no rate, so it drops
  out of every valued total. Ingest logs it as `ingest.rate_missing` with the
  commodity and the currency.

## Formulas

All in the main currency.

| Name             | Definition                                                         |
| ---------------- | ------------------------------------------------------------------ |
| assets(t)        | Σ value of `asset` accounts at t                                   |
| owed(t)          | −Σ value of `liability` accounts at t (a positive number)          |
| net worth(t)     | assets(t) − owed(t)                                                |
| invested(t)      | Σ value of `invested` accounts at t (market value)                 |
| earned(p)        | −Σ value of `income` postings in period p                          |
| spent(p)         | Σ value of `expense` postings in p, taxes included                 |
| saved(p)         | earned(p) − spent(p): what was saved or invested                   |
| savings rate(p)  | saved(p) / earned(p); empty if earned(p) = 0                       |
| expense rate(p)  | spent(p) / earned(p); empty if earned(p) = 0                       |
| invested flow(p) | Σ value of postings to `invested` accounts in p (net transfers in) |
| unspent(p)       | saved(p) − invested flow(p); negative when savings were drawn down |

Consequences that are accepted for now:

- Savings rate and expense rate add up to 100% in every period.
- Unrealised gains change net worth and invested, but they are not earned.
- A ratio over a window is the sum of each part over the window, divided:
  Σ saved / Σ earned. It is not an average of the per-period ratios.
- An empty ratio is `NULL` in SQL, never a division error, and a tile shows it as `—`.
- The savings-rate tile shows a **running rate**: Σ saved / Σ earned from the start
  of the range to each day, so its last point is the rate of the whole range. A rate
  per week or month swings wildly in periods without a salary
  ([ADR 0016](/adr/0016-widget-buckets-and-dashboard-variables.md)).

**Where the signs are shown:**

- In the net-worth chart, owed is plotted as a positive red line, so that net worth
  plus owed equals assets.
- In account breakdowns (pie, tree), liabilities keep their negative sign.

## Time

- **The dashboard range** `$from`–`$to` (inclusive) is the only global time control:
  this month, last month, year to date, last year, last 12 months, all (first to
  last transaction), or custom dates. A quick choice stays relative: a shared "year
  to date" link means the year to date when it is opened.
- **Buckets belong to the widget** ([ADR 0016](/adr/0016-widget-buckets-and-dashboard-variables.md)).
  A widget that groups by time declares `bucket` (`day`, `week`, `month`, `quarter`
  or `year`), bound as `$bucket`; `bucketChoices` adds a selector to its tile. The
  presets use: net worth by day (week or month to choose), the big numbers and the
  savings rate by day, cash flow by month (quarter or year to choose).
- **Bucket bounds:** a bucket starts on its calendar boundary, or on `$from` if that
  is later, and ends on its last day, or on `$to` if that is earlier. So the first
  and last buckets never count days outside the range.
- **A widget's own window:**
  - `inherit` (the default);
  - `{ last: "<n><D|W|M|Y>" }`, counted back from `$to`;
  - `ytd`, from 1 January of `$to`'s year.
- **A local window selector:** a widget may list `windowChoices` to get one in its
  tile. The choice is local to the browser and is not saved.
- **A focus:** a click on a cash-flow bar sets the dashboard variable `focus` to
  that bucket. Widgets that follow it (the spending breakdown, the journal stats)
  use it instead of the dashboard range; see "Dashboard variables" below.

**The rate explorer** uses `windowChoices: ["inherit", "1W", "1M", "1Y", "ytd", "5Y"]`.
It follows the dashboard by default, and sits in the "Exchange rates" section,
collapsed by default. It is one chart per commodity, except the main currency, each showing the actual rate in the main currency
([ADR 0018](/adr/0018-repeated-widgets.md)). A commodity that gets rates appears by
itself; a chart hidden with its ✕ stays hidden until it is shown again in the
widget editor. The window selector on the first chart applies to all of them.

## Prices

The current behaviour of [ADR 0008](/adr/0008-price-fetching.md), amended by
[ADR 0017](/adr/0017-price-sources-in-the-dashboard.md).

- **Sources** are set per commodity in the Prices tab: a pricehist source, the
  `quote` commodity, and the source's ticker (`USDUAH=X` or `VOO` on Yahoo,
  `EUR/USD` on the ECB). A commodity can instead be `manual`: never fetched.
- **Listed:** every commodity in the journal except the main currency. A commodity
  that is the quote of another's source (UAH for USD→UAH) needs no source and is
  shown as such.
- **Suggested** for a commodity without a source: the quote is the commodity of its
  latest `P` record, else the one it is most often bought with (`@` cost), else the
  main currency; the source is Yahoo, with `<BASE><QUOTE>=X` for a currency and the
  symbol for an asset.
- **Test** runs the source for the last 7 days without saving. **Save** fetches the
  source's prices at once.
- **Fetching** (daily, at startup, and on Save): each source runs from the day after
  the latest known price of its pair (journal or pending) to today. A pair with no
  price starts at the commodity's first posting, so its history fills in. A source
  that fails is logged and reported; the others still run. A range without data
  (a weekend) is not an error.
- **Pending prices** are valued at once and written to the prices file with the next
  web save (same commit), or after a fetched push (a commit of its own, "Add prices
  up to <date>"). A poll that finds nothing new commits nothing.
- **The prices file** must be read by the main journal; otherwise prices stay
  pending, since writing them there would drop them from every valuation.
- **Its format:** the lines before the first `P` record stay as they are; then one
  block per day in date order, records sorted by commodity and quote, one blank
  line between days. Rates are written as the source returned them. Any other line
  after the first `P` record stops the merge: a web save then goes through without
  the prices, and a sync run fails with a validation error naming the line.

## Schema

**Widgets read the cache only.** It goes through read-only views in a schema
`w1`, so a future incompatible change can ship as `w2` while saved widgets
keep working. Amounts are exact decimals; rates are floating point, as hledger
computes them.

The cache lives in `DATA_DIR/cache.duckdb` and survives restarts. It is rebuilt
when its key changes: the journal revision, or a digest of its other inputs
(today's date, because rates run to today; the pending prices; the account-role
config). It is never migrated: a file built with a different schema is deleted and
ingested again (ADR 0015).

| Table       | Columns                                                                                                                                                                                              |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `revision`  | `sha` PK, `ingested_at`, `inputs` (digest of the other inputs, see above)                                                                                                                            |
| `txn`       | `id` PK (hledger index), `date`, `date2`, `status` (`unmarked`, `pending`, `cleared`), `code`, `description`, `comment`, `source_file`, `source_line`                                                |
| `posting`   | `id` PK, `txn_id` FK, `date` (posting date or the transaction's), `account` FK, `commodity` FK, `amount` DECIMAL(38,10), `cost_commodity`, `cost_amount`, `status`, `tags` (list of `{name, value}`) |
| `account`   | `name` PK, `parent`, `leaf`, `depth`, `type` (hledger: `A L E R X C V`), `roles` (list, from the config)                                                                                             |
| `commodity` | `symbol` PK, `kind` (`currency`, `asset`), `precision`                                                                                                                                               |
| `price`     | `date`, `base`, `quote`, `rate` (text, as written), `origin` (`journal`, `pending`)                                                                                                                  |
| `rate`      | `date`, `commodity`, `currency`, `rate`; PK (`date`, `commodity`, `currency`); one row per day from the first posting to today                                                                       |

`price` holds the `P` records of the journal (read with `hledger prices`, which has
no JSON output, so its lines are parsed) and the pending prices. Widgets value
amounts with `rate`; `price` is what the price fetcher asks for the latest known
date of a pair.

A table macro saves every widget the same join:
`valued_postings(currency)` returns each posting with `value` (amount × the rate on
the posting date) and the account's `type` and `roles`.

**State is the app's own data.** It lives in memory in stage A and in
`state.duckdb` in stage B:

| Table           | Columns                                                                                                                                                                                                                                                                |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setting`       | `key` PK, `value` JSON, `version`, `updated_at`                                                                                                                                                                                                                        |
| `section`       | `id` PK (UUIDv7), `title`, `position` (order on the page), `collapsed` (opens collapsed), `version`, `updated_at`                                                                                                                                                      |
| `widget`        | `id` PK (UUIDv7), `section_id`, `definition` JSON (ADR 0013), `grid` JSON (inside its section), `origin` (`preset`, `user`, `llm`), `version`, `updated_at`                                                                                                            |
| `pending_price` | `date`, `base`, `quote`, `rate`, `source`, `fetched_at`; PK (`date`, `base`, `quote`)                                                                                                                                                                                  |
| `price_source`  | `commodity` PK, `source` (a pricehist source, or `manual`), `quote`, `ticker`, `version`, `updated_at`                                                                                                                                                                 |
| `sync_run`      | `process_id` PK (UUIDv7), `trigger` (`webhook`, `poll`, `manual`, `save`), `caused_by` (list), `started_at`, `finished_at`, `outcome` (`ok`, `skipped`, `failed`), `revision`, `error_code`                                                                            |
| `assist_run`    | `process_id` PK (UUIDv7), `started_at`, `duration_ms`, `model`, `section_id`, `outcome` (`proposed`, `answered`, `rejected`, `failed`), `rounds`, `failed_proposals`, `prompt_tokens`, `completion_tokens`, `cost` (null when the provider reports none), `error_code` |

- The schema is created by numbered files in `server/migrations/state/`, applied in
  order at startup and recorded in `schema_migration` (ADR 0015). A file is never
  edited after it ships; a change is a new file.
- The settings are one `setting` row with the key `general`, so they share one
  version: `mainCurrency`, and `pricesFile`, the journal file pending prices are
  written to (default `prices.journal`).
- `pending_price.rate` is text: the value is written to the prices journal exactly
  as the source returned it.
- Only the newest 500 `sync_run` rows are kept. `assist_run` rows are all kept: one
  per prompt, small, and what the assistant costs is a sum over months.
- `state.duckdb` lives in `DATA_DIR` (default `server/.data/`).

## Dashboard sections

The page is a list of sections ([ADR 0019](/adr/0019-dashboard-sections.md)), one
under another in `position` order. Each has a title and its own 12-column grid;
a widget belongs to one section and its `grid` is inside it, so `y = 0` is the
section's first row.

- **The header** has the title (click to fold or unfold), the widget count,
  "+ Widget" (the new widget goes under the last one in that section), ↑ and ↓ to
  move the section, and ✎ for its title, "collapsed when the dashboard opens", and
  delete.
- **Folding** on the page is not saved; a reload opens each section as its
  `collapsed` flag says. A folded section renders no tiles and runs no queries.
- **Deleting** is refused while the section has widgets (`Conflict`). A widget moves
  to another section in the widget editor; it keeps `x`, `w` and `h` and goes under
  the last tile there.
- **A new dashboard** starts with "Overview" (journal, net worth, big numbers),
  "Cash flow" (cash flow, spending) and "Exchange rates" (collapsed). A dashboard
  from before sections had its widgets moved into one section, "Dashboard", in place.

## The assistant

With `AI_API_KEY` and `AI_MODEL` set, each section and each widget has a ✨ button
that opens a prompt ([ADR 0020](/adr/0020-ai-widget-assistant.md), amended by
[ADR 0022](/adr/0022-assistant-traces-usage-and-result-feedback.md),
[ADR 0023](/adr/0023-refinement-builds-on-the-draft.md),
[ADR 0024](/adr/0024-assistant-moves-widgets-and-checks-overlap.md) and
[ADR 0025](/adr/0025-short-widget-ids-for-the-model.md)). The model
changes widgets of that one section only.

- **What the model gets:** the widget format, its JSON schema, the columns of the
  `w1` tables, the account roles, account names and commodities, the main currency
  and today's date; then one line per widget of the section (short id, title, grid,
  chart types, the columns its query returns) and, for a prompt on a widget, that
  widget's definition. It reads other definitions with the `get_widget` tool, including widgets
  of other sections, which are listed by title as examples to copy from; it changes
  only widgets of its own section. Balances and transactions are not sent, except
  the sample of a proposal's rows below.
- **What it can read about ECharts**
  ([ADR 0029](/adr/0029-assistant-reads-examples-and-echarts-docs.md)): the guide
  lists the chart kinds of `server/src/presets/examples.ts`, one line each.
  `get_example(kind)` returns that kind's example, a definition that passes every
  check on any journal, with the top-level keys of the parts of ECharts' option
  reference it uses (`series-heatmap`, `calendar`, …), one line per key.
  `echarts_docs(path)` returns the full description of one key (`calendar.range`)
  and the keys under it. The reference is a snapshot of the one the ECharts website
  builds, in `server/vendor/echarts-docs/`, written by `pnpm echarts-docs` for the
  installed ECharts version; a test fails when the two differ.
- **The answer** is a call to `propose_changes`: add, replace, move or remove. A
  replace sends the whole definition; a move sends only a grid and keeps the
  definition, so a resize does not copy a query back
  ([ADR 0024](/adr/0024-assistant-moves-widgets-and-checks-overlap.md)). In the draft
  a move is a replace with the current definition. Every added or replaced
  definition goes through the same checks as the widget editor's, including the
  draw (see "Checks" below). Then a tile the proposal added,
  replaced or moved must not overlap another tile the draft keeps (a repeated widget
  counts as one tile at its stored grid); overlaps saved earlier between untouched
  tiles are let through. Failures go back to the model, three times at most, all of
  a stage's problems in one reply, with the warnings under "Also check". The ids of
  the checks that rejected a proposal are counted in the prompt's `assist_run` row. A text
  answer instead (a question, or why it cannot) is shown in the prompt.
- **The model sees its result** ([ADR 0022](/adr/0022-assistant-traces-usage-and-result-feedback.md)):
  a proposal that passes is answered with each new or changed widget's rows over the
  range the dashboard shows: the row count, the first five and the last five rows.
  The warnings of the checks come with it: for a replace, the parts of the old
  definition the new one leaves out (`follows`, `interactions`, …), since a rewrite
  for one request tends to drop them, and a followed variable no widget sets.
  The model then calls `finish {summary}`, or proposes fixes, which refine the
  proposal like a further prompt refines a draft. A proposal it does not revise
  stands: when it answers in text, runs out of rounds, fails the checks again, or
  the provider fails or times out. A proposal that only removes or moves widgets
  has no new rows to look at and ends the prompt at once. The user never sees the sample.
- **Logs:** every prompt runs as its own `assist` process, so the process id shown
  with an error leads to the whole exchange: `assist.request` (the prompt, the
  section and widget, the model, the first message, the short ids with the real ids
  they stand for, and a hash and the length of the
  system prompt, which is rebuilt from the code and the cache rather than logged),
  one `assist.round` per round (the model's text, its reasoning when the provider
  returns it, the tool calls with their arguments, tokens, cost, time), one
  `assist.tool_result` per reply sent back (rejections, rows), and `assist.outcome`.
  Log lines go to stdout and to `DATA_DIR/logs/YYYY-MM-DD.jsonl`, one file per UTC
  day, kept 30 days; `grep <processId> DATA_DIR/logs/*.jsonl` reads a prompt back.
- **Usage:** each prompt writes one `assist_run` row when it ends, whatever the
  outcome: rounds, failed proposals, tokens, and the cost when the provider reports
  it (OpenRouter does, in its credits). Spending per day is one query:
  `SELECT started_at::DATE, sum(cost), sum(prompt_tokens) FROM assist_run GROUP BY 1`.
- **The draft:** the accepted changes are not saved. The section shows them in
  place: new widgets marked "new", replaced ones "changed", removed ones dimmed.
  They work like saved ones; new and changed ones read their rows through
  `POST /api/widgets/preview/data`. A bar lists the summary of each turn that
  changed something and each change
  by widget title ("changed: Spending → Commodities"), with Refine,
  Save and Discard. The draft lives in the page; a reload drops it.
- **Refining** ([ADR 0023](/adr/0023-refinement-builds-on-the-draft.md)): a further
  prompt, on the section or on any of its widgets, builds on the draft. The page
  keeps the draft's turns (each prompt, the model's summary or text answer, and the
  widgets it added, changed, removed or put back) and sends them with the draft; the
  model gets them as the earlier chat, without their tool calls, before the section
  as the preview shows it. The section summary marks widgets new, changed or removed
  in this draft, and `get_widget` on a changed one also returns `saved`, its
  definition and grid before the draft, so "put it back" is a replace with the saved
  version. A replace equal to the saved widget leaves the draft; when nothing is left
  the draft and its turns are dropped. A change to a drafted widget updates its entry
  in the draft. A text answer in the prompt dialog joins the turns once a proposal
  follows; closing the dialog drops it. At most the last 30 turns are sent.
- **Saving** checks the whole draft again and writes it with `origin = 'llm'`. A
  widget edited since the draft was based on it fails the save with `Conflict`, and
  nothing is written.

## Widget format

This section is the current widget format, kept up to date as decisions change. The
reasons are in [ADR 0013](/adr/0013-widget-definition-sql-echarts.md), amended by
[ADR 0016](/adr/0016-widget-buckets-and-dashboard-variables.md) and
[ADR 0018](/adr/0018-repeated-widgets.md); the zod schema in
`server/src/domain/widget.ts` and the checks in `server/src/domain/checks/` enforce
it. The view is built by `server/src/view/build-option.ts`, which the browser
imports and the draw check runs on the server. The assistant's guide in
`server/src/app/assist-prompt.ts` repeats parts of it for the model and must follow
its changes.

A widget is stored as a definition plus its section and its place on that section's grid:

| Field                    | Meaning                                                                                                                |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `title`                  | 1–80 characters, shown in the tile header; value templates and `{{repeat}}` are filled                                 |
| `grid`                   | `{x, y, w, h}` on its section's 12-column grid; `x + w ≤ 12`; one row is 70 px; `hidden`: copies of a repeat not shown |
| `query.sql`              | one DuckDB `SELECT` (or `WITH … SELECT`) over the `w1` views and `valued_postings(currency)`                           |
| `query.params`           | the widget's own parameters with defaults: `{name: string \| number}`                                                  |
| `window`                 | `inherit` (default), `ytd` or `{last: "<n><D\|W\|M\|Y>"}`; see Time                                                    |
| `windowChoices`          | optional list of windows for a selector in the tile; the choice is not saved                                           |
| `bucket`                 | optional `day`, `week`, `month`, `quarter` or `year`, bound as `$bucket`; see Time                                     |
| `bucketChoices`          | optional list of buckets for a selector in the tile, including `bucket`; the choice is not saved                       |
| `follows`                | optional `{range?, values?}`: dashboard variables the query uses; see Dashboard variables                              |
| `view.echarts`           | an ECharts option as JSON, plus the runtime additions below                                                            |
| `view.seriesFor`         | optional `{column, template}`: one series per distinct value of `column`                                               |
| `view.repeat`            | optional `{column}`: one tile per distinct value of `column`, each drawn from that value's rows                        |
| `interactions.drilldown` | optional `{param, from, when?}`: a click sets `param` from column `from` of the clicked row, if column `when` is true  |
| `interactions.select`    | optional `{set: {variable: column \| {from, to}}}`: a click sets dashboard variables from the clicked row              |

**The query:**

- Parameters use DuckDB's named form, `$name`. The dashboard binds `$from` and `$to`
  (inclusive ISO dates: the followed range variable or the dashboard range, then the
  widget's window), `$currency` (the main currency) and, for widgets that declare
  `bucket`, `$bucket`. These names are reserved; `query.params` cannot declare them.
  A parameter the SQL uses must have a value, or the query fails, so only a widget
  with `bucket` may use `$bucket`.
- It runs on a read-only connection with no file or network access, and is stopped
  after 5 seconds.
- Result values arrive as JSON: dates as `YYYY-MM-DD` strings, decimals and counts as
  numbers, lists and structs as arrays and objects, `NULL` as `null`.
- Ratios that can divide by zero return `NULL`, not an error (see Formulas).

**The view:**

- The rows become `dataset[0]`; series pick columns by name with `encode`, for example
  `{x: "date", y: "net_worth"}`.
- Rows in long format (one row per date and commodity) use `seriesFor` instead of
  listing series, because the values are not known in advance; or `repeat`, for one
  chart per value instead of one series.
- **A repeated widget** takes its `grid` size for every copy. The copies run left to
  right from its `x` and wrap back to that `x`; then every tile, from the top and
  from the left, moves down until it overlaps no tile placed before it. Copies are
  not moved one by one. Selectors (window, bucket) and the drill-down back button
  are on the first copy and apply to all. With every copy hidden, or no rows, one
  tile stays so the widget can still be edited.
- Time series use `xAxis.type: "time"`. A category axis with long-format rows
  misaligns series that have gaps.
- The background is transparent and the theme is dark.

**Runtime additions** (the parts plain ECharts JSON cannot express):

| Addition        | Syntax                                                                                                                 | Result                                                                                                                                                                                                                                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Named formatter | the string `"$fmt:money"`, `"$fmt:compact"` or `"$fmt:percent"` anywhere                                               | replaced by a function; use where ECharts expects a formatter function. In a series `label.formatter` it formats the row's encoded number (`value`, else `x`, else `y`)                                                                                                                                 |
| Value template  | `{{last.<column>}}`, `{{first.<column>}}`, `{{params.<name>}}`, with an optional `\|money`, `\|compact` or `\|percent` | replaced by the value from the last or first row, or a bound parameter; a missing value is `—`                                                                                                                                                                                                          |
| Label format    | ECharts' `{@<column>}` with `\|money`, `\|compact` or `\|percent`, e.g. `"{b}: {@amount\|money} ({d}%)"`               | the string becomes a formatter function that fills `{a}`, `{b}`, `{c}`, `{d}` and `{@column}` as ECharts does, and formats the marked columns; without a format the string is left to ECharts. In a legend (`"{name}: {@amount\|money}"`) the row is the first one with a cell equal to the item's name |
| `seriesFor`     | `{column, template}`                                                                                                   | one series per value, each reading a filtered dataset                                                                                                                                                                                                                                                   |
| `repeat`        | `{column}`; `{{repeat}}` in the title or the option                                                                    | one tile per value, from that value's rows; `{{repeat}}` is the value                                                                                                                                                                                                                                   |
| Shape adapters  | `sankey`/`graph` with `encode: {source, target, value}`; `sunburst`/`treemap` with `encode: {path, value}`             | rows turned into nodes and links, or into a tree split on `:` in `path`                                                                                                                                                                                                                                 |

Formats: `money` is whole units with the currency code (`1,234 UAH`); `compact` is
`1.2M`; `percent` multiplies by 100 with one decimal (`43.7%`).

**Drill-down:** a click pushes the value into the widget's own parameter, and the
tile shows the path with a back button. The parameter must be declared in
`query.params` with a default, which is the top level. Drill-down is local to the
tile and keeps working inside a followed range.

**Dashboard variables** let one click narrow other widgets. Widgets know variable
names, not each other.

- A variable is a **range** (`{from, to}`, set from two columns) or a **value** (a
  string or number, set from one column). Only widgets set them, through
  `interactions.select`; the dashboard keeps them
  in the URL hash after the tab (`#dashboard?range=ytd&v.focus=2025-03-01..2025-03-31`),
  so the back button undoes a click and a view can be shared. For now the page does
  not list the set variables, and no tile shows a followed range
  ([ADR 0021](/adr/0021-dashboard-variables-not-shown-as-chips.md)).
- `follows.range` names a range variable that replaces the dashboard range while it
  is set. `follows.values` names value variables, each bound to the widget's
  parameter of the same name, which must be declared in `query.params`; its default
  applies while the variable is unset. A following tile shows the value in its
  header.
- A widget does not follow a variable it sets. It shades the selected row on its x
  axis (or selects the slice, for a pie) instead. Clicking the selected row again
  clears the variables it set. Changing the dashboard range clears range variables.
- A widget that sets `focus` must return the bucket bounds as columns, e.g. `start`
  and `end`.

**When to set and follow** (the brief for whoever writes a widget, person or LLM):

- **Set a variable** when a click picks a period or a category that other widgets can
  explain: a cash-flow bar sets `focus`, a slice of an expense pie can set `account`.
- **Follow a variable** when the widget is a breakdown or a detail of something that
  can be focused: the expense pie and the journal stats follow `focus`.
- **Do not follow** on overview and trend widgets whose point is the whole range:
  net worth, the big numbers, the rate explorer. Focusing them hides the context the
  focus is compared to.
- **Avoid chains:** a widget that follows a variable should not set another one that
  others follow.
- **Reuse names:** `focus` for a range and `account` for an account prefix.

**Checks** ([ADR 0027](/adr/0027-one-check-pipeline-for-widgets-and-drafts.md)): one
pipeline, `server/src/app/checks.ts`, runs named checks from `server/src/domain/checks/`
in stages: input → definition → rows → drill → draw, and for the assistant's drafts
→ draft. Each check has an id (`rows.missing-column`, `draw.nothing-drawn`, …) and,
per condition (the widget editor's save, an assistant proposal, saving a draft),
either rejects or warns. Every check of a stage runs, so all of its problems come
back at once; a stage that rejects stops the later stages for that widget.

**Checks when a widget is saved:** the schema; then the query runs once with sample
parameters: the journal's last year (so a journal that ends before today still gives
rows), the main currency and the widget's own defaults. It runs in full, not with
`LIMIT 0`, which DuckDB answers without computing rows, so a bad cast would pass. Its
column names must include every column the view reads:
in `interactions`, `seriesFor`, `repeat`, a series' `encode`, `{{last.col}}` and
`{{first.col}}` templates, and ECharts' `{@col}`. A drill-down runs once more with the
first clickable row's value; that level must have rows, and none of them may offer
the same value again or an empty one. A drill-down with a `when` column must have
at least one clickable row at the first level. A series with `encode.itemName` (a
pie) must not have a name in two rows (per copy of a repeated widget): each row is a
slice, so a repeated name splits one category into several slices. A bar, line or
scatter series on the grid needs `xAxis` and `yAxis` (ECharts throws without them,
and the tile stays empty), and a column of text on a value axis is rejected: the y
axis is a value axis unless told otherwise, so horizontal bars need
`yAxis {type: "category"}`. A `calendar` needs a `range` (ECharts throws without it,
with a message that does not name it); `["{{first.day}}", "{{last.day}}"]`, where
`day` is the query's date column, fills it from the rows.
Before the query runs, the raw definition is checked for keys the schema does not
know, which parsing would drop without a word (`series` placed next to
`view.echarts` instead of inside it), and for a view with no series and no graphic.
Strings in the view are checked too: a `$fmt:` string must name a known formatter,
`{{ }}` holds only the templates above (and `{{repeat}}`), a format in an
ECharts template must be one of the three (`{@amount|usd}` is rejected), and a query
parameter (`"$from"`) is rejected: the view does not fill it, `{{params.from}}` does.
The schema also rejects a followed value that is not declared in `query.params`, and
a widget that sets and follows the same variable. Following a variable that no
widget sets is saved, with a warning, since the setter may be added later.
Last, the widget is drawn on the server with ECharts' SVG renderer, at its tile's
size, from the sample rows: the draw is rejected when ECharts throws or logs an
error, or when a series or the whole chart draws no shapes (a warning that ECharts
logs is passed on as a warning). The message is ECharts' own, so a chart type the
guide never mentions is still checked. When the draw throws, the widget is drawn
again without one key of `view.echarts` at a time, two levels deep; the first key
without which every series draws is named as the one to fix. Otherwise the message
names the part whose ECharts code threw (read from the error's stack), with what the
reference says about the keys the option sets there and the ones it marks as
required. An `encode` key that the series' coordinate system does not have (`x` on
a calendar, which has `time` and `value`) is rejected, naming the ones it has; the
dimensions come from ECharts.

## Validation

| Rule                                                                                                | Error                     |
| --------------------------------------------------------------------------------------------------- | ------------------------- |
| Main currency is a known commodity with `kind = currency`                                           | `Validation`              |
| A widget definition matches the widget format above                                                 | `Validation`              |
| Widget SQL is one statement, a `SELECT` or `WITH … SELECT`, and runs on `w1` with sample parameters | `QueryFailed`             |
| Columns the view reads (interactions, `seriesFor`, `repeat`, `encode`, templates) are in its result | `Validation`              |
| View strings use only known formatters and templates                                                | `Validation`              |
| A drill-down's next level has rows, and none repeats the clicked value or is empty                  | `Validation`              |
| A widget's grid fits the 12-column grid                                                             | `Validation`              |
| A write to `widget`, `section` or `setting` carries the current `version`                           | `Conflict`                |
| A journal save carries the current revision in `If-Match`, and `hledger check` passes               | `Conflict` / `Validation` |
| A widget names a section that exists; a section is deleted only when it has no widgets              | `Validation` / `Conflict` |
| A draft names only widgets of its section, and replaces or removes the version it was based on      | `Validation` / `Conflict` |
| The assistant is configured (`AI_API_KEY`, `AI_MODEL`) and the provider answers                     | `Unavailable`             |
| A price source names a pricehist source, a quote from the journal other than itself, a ticker       | `Validation`              |
| The prices file is one the main journal reads                                                       | `Validation`              |
| After the first `P` record, the prices file has only `P` records and blank lines                    | `Validation`              |

## Test journal

`server/fixtures/journal/` follows the author's structure, with generated
amounts and no real data:

- `Assets:Bank:Checking`, `Assets:Bank:Savings`, `Assets:Cash`,
  `Assets:Invest:Broker`;
- `Liabilities:Card`;
- `Income:Salary`;
- `Expenses:*`, including `Expenses:Taxes:Income`;
- commodities UAH, USD and EUR (`kind: currency`) and one asset;
- some pending transactions;
- split into several files with `include`.
