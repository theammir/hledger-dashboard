> 🤖 Drafted by AI from the spike the author asked for in [tasks/task2/ai/04-feedback-uuidv7-and-widgets.md](/tasks/task2/ai/04-feedback-uuidv7-and-widgets.md); reviewed by the author.

# Task 2 · 05 · Spike: can the widget format express the presets, and can an LLM use it?

The author doubted what ECharts can do with the widget format from
[ADR 0013](/adr/0013-widget-definition-sql-echarts.md), and what an LLM can create
with it. The agent ran a throwaway spike to find out. The spike code was not kept;
these are its results. Screenshots are in `tasks/task2/ai/05-spike/`.

## 🧑 Human (author), 2026-12-07 03:13 UTC

Reply to the agent's report of the results below:

Ok, add the findings as a separate commit.

## Setup

- A generated two-year journal split into four files with `include`: UAH, USD, EUR
  and the asset VOO, 315 transactions, 11 of them pending (`!`).
- `hledger print -O json` and `hledger accounts --types` loaded into an in-memory
  DuckDB, and daily rates from the probe in [ADR 0006](/adr/0006-duckdb-derived-cache.md).
  Ingest including the probe for three currencies took 2.3 s.
- A minimal widget runtime: bind parameters, run the SQL, put the rows into the
  ECharts `dataset`, render in headless Chromium.

## Presets

All six presets were written in the format and rendered, including drill-down
(`expenses` → `expenses:food`) and the back state:
[presets.png](/tasks/task2/ai/05-spike/presets.png). Each query took 2–14 ms.

On the test journal, net worth at the end of 2025 was 1,383,863.68 UAH and invested
was 868,562.68 UAH. Both equal `hledger bal -H --value=end,UAH`, so the parity test
planned for stage B is feasible.

## LLM

claude-haiku-5-5 and claude-sonnet-5-5 got only the format, the schema and one
example widget, and were asked for a calendar heatmap of daily spending, a Sankey
of income into expenses, investments and unspent, and monthly spending compared
with a year earlier.

- All six queries ran on the first try, and the numbers were right (December:
  80,723 against 78,896 a year earlier).
- The heatmap and the year-over-year chart rendered correctly in both:
  [sonnet](/tasks/task2/ai/05-spike/llm-sonnet-before-adapter.png),
  [haiku](/tasks/task2/ai/05-spike/llm-haiku-before-adapter.png).
- The Sankey was blank in both. ECharts' Sankey does not read `dataset`; both
  models wrote `encode: {source, target, value}`. After the runtime converted those
  rows into nodes and links, it rendered:
  [sankey](/tasks/task2/ai/05-spike/llm-sonnet-sankey-with-adapter.png).

## Findings

1. DuckDB's named parameters are `$name`, not `:name`.
2. Some ECharts options accept only functions (for example
   `tooltip.valueFormatter`). Named formatter strings (`"$fmt:money"`) fix that.
3. ECharts cannot put a value from the data into a text element. Big numbers, the
   stats tile and the rate explorer's starting zoom need templates such as
   `{{last.net_worth|money}}` and `{{params.from}}`.
4. One series per commodity needs a `seriesFor` expansion, because the set of
   commodities is not known in advance.
5. `sankey` and `graph` (and likewise `sunburst` and `treemap`) need rows converted
   to their own data shape.
6. A category x-axis with long-format rows misaligned the series; time series must
   use `xAxis.type: "time"`.
7. For the domain spec: the commodity tag `type: currency` collides with hledger's
   account `type:` tag. Postings inherit both, for example `type:C` and
   `type:currency`, so the commodity tag needs another name, and posting tags must
   be stored as a list of pairs, not a map.
8. For the domain spec: on a log axis USD and EUR look flat next to VOO. The rate
   explorer should index each rate to 100 at `$from`, or show selected commodities.

Findings 1–6 are now part of [ADR 0013](/adr/0013-widget-definition-sql-echarts.md).
