> 🤖 Drafted by AI from [tasks/task2/ai/02-scope-answers.md](/tasks/task2/ai/02-scope-answers.md); reviewed by the author.

# 0013. A widget is an SQL query plus an ECharts option, also in the static stage

- Status: proposed
- Date: 2026-12-07
- Assignment: task2

## Context

The author wants to define new widgets that aggregate or index the data in new ways,
with custom visuals, and later to have an LLM generate them. [ADR 0005](/adr/0005-echarts-widgets.md)
stated a widget as `{query, transform, echarts option, grid position}`, and
[ADR 0006](/adr/0006-duckdb-derived-cache.md) made DuckDB the query target. Task 2
starts with a fixed test journal ("static data") before the persistent stores exist,
and the widget format should not change between the two stages.

## Decision Drivers

- A new aggregation or a new chart is data, not backend code.
- The same widget definitions work in stage A and stage B.
- Definitions are plain JSON that an LLM can produce and the server can validate.
- Numbers match what `hledger -X` prints.

## Considered Options

### Option A: SQL over a fixed read-only schema, plus an ECharts option

- Pro: any grouping, window or ratio is a new query.
- Pro: any ECharts chart, through `dataset`/`encode`, `graphic`, `dataZoom`.
- Con: needs DuckDB already in stage A.
- Con: arbitrary SQL needs guards: one `SELECT`, a read-only connection, a timeout.

### Option B: Fixed named datasets (`netWorth`, `cashflow`, …)

- Pro: fully typed, simple.
- Con: every new way of aggregating needs backend code.

### Option C: A few generic primitives (`balance`, `flow`, `tree`) plus a declarative transform

- Pro: no SQL to guard.
- Con: aggregations outside the primitives are impossible; the transform language
  grows into a weaker SQL.

### Option D: hledger arguments passed through, transforms in the browser

- Pro: hledger's query language, which the author and LLMs already know.
- Con: the client depends on hledger's report formats, and every widget request
  spawns hledger (rejected for scale in ADR 0006).

## Decision

Chosen: **Option A**. A widget definition is:

```
{ title, grid: {x, y, w, h},
  query:  { sql, params },
  window: "inherit" | { last: "6M" },
  view:   { echarts, encode },
  interactions?: { drilldown: { param, from } } }
```

- The dashboard binds `:from`, `:to`, `:interval` and `:currency`. `window: {last}`
  counts back from the end of the selected range.
- Query rows fill the ECharts `dataset`. The `transform` from ADR 0005 is dropped,
  because the SQL does it.
- A drill-down click pushes a value into the widget's own parameter (for example
  `:prefix`), and the back button pops it.
- The built-in widgets are preset definitions, not special components.
- In stage A, hledger output for the test journal is loaded at startup into an
  in-memory DuckDB with the same schema that stage B persists.

The choice of ECharts in ADR 0005 and of DuckDB in ADR 0006 stands; this ADR fixes
the widget format and the stage A store.

## Consequences

- Positive: hledger stays the parser and the valuation engine (ingest and the rate
  probe). Widgets see only the schema, and split journal files work because
  hledger resolves `include`.
- Positive: in stage B, the built-in widgets' SQL can be checked against
  `hledger bal --value` on the test journal.
- Negative: the read-only schema becomes a public interface. Changing it breaks
  saved widgets, so it needs versioned views.
- Negative: ECharts formatter functions are not JSON; only string templates are
  allowed.
- Follow-up: a fully custom widget (a JS module in a sandboxed iframe) is left for later.
