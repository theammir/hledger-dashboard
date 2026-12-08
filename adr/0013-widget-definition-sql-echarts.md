> 🤖 Drafted by AI from [tasks/task2/ai/02-scope-answers.md](/tasks/task2/ai/02-scope-answers.md) and [tasks/task2/ai/05-spike-widget-format.md](/tasks/task2/ai/05-spike-widget-format.md) and [tasks/task2/ai/06-domain-input.md](/tasks/task2/ai/06-domain-input.md); reviewed by the author.

# 0013. A widget is an SQL query plus an ECharts option, also in the static stage

- Status: accepted, amended by [adr/0016-widget-buckets-and-dashboard-variables.md](/adr/0016-widget-buckets-and-dashboard-variables.md), [adr/0018-repeated-widgets.md](/adr/0018-repeated-widgets.md) and [adr/0019-dashboard-sections.md](/adr/0019-dashboard-sections.md)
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
  window: "inherit" | "ytd" | { last: "6M" },
  windowChoices?: [ "inherit", "1M", "ytd", … ],
  view:   { echarts, seriesFor? },
  interactions?: { drilldown: { param, from, when? } } }
```

- The SQL uses DuckDB's own named parameters. The dashboard binds `$from`, `$to`,
  `$interval` and `$currency`; `query.params` adds widget parameters with defaults.
  `window: {last}` counts back from the end of the selected range. `windowChoices`
  adds a selector to the tile, and the choice stays in the browser. The time rules
  are in [tasks/task2/domain.md](/tasks/task2/domain.md).
- Query rows fill the ECharts `dataset`, and series pick columns with `encode`. The
  `transform` from ADR 0005 is dropped, because the SQL does it.
- A drill-down click pushes a value from the clicked row (`from`) into the widget's
  own parameter (for example `$prefix`), if the row's `when` column is true. The
  back button pops it.

The widget runtime in `web/` adds four things that plain ECharts JSON cannot express.
The spike in [tasks/task2/ai/05-spike-widget-format.md](/tasks/task2/ai/05-spike-widget-format.md)
needed each of them:

- **Named formatters.** Options that ECharts accepts only as functions (for example
  `tooltip.valueFormatter`) take the strings `"$fmt:money"`, `"$fmt:compact"` or
  `"$fmt:percent"`, which the runtime replaces with functions.
- **Value templates.** Any string may contain `{{last.<column>}}`,
  `{{first.<column>}}` or `{{params.<name>}}`, optionally with `|money`,
  `|compact` or `|percent`. Big numbers, the journal stats tile and the starting
  zoom of the rate explorer use them.
- **`seriesFor: {column, template}`.** One series per distinct value of a column,
  for long-format rows whose set of values is not known in advance (rates per
  commodity).
- **Shape adapters.** Series types that do not read `dataset` get the rows
  converted: `sankey` and `graph` from `encode: {source, target, value}` into
  nodes and links. `sunburst` and `treemap` get a tree built from account paths
  in the same way.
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
- Negative: ECharts formatter functions are not JSON. Only string templates and
  the named formatters are allowed, so a new kind of formatting needs a runtime
  change.
- Negative: the four runtime additions are our own dialect. The LLM prompt must
  describe them, together with rules the spike found the hard way: time series use
  `xAxis.type: "time"`, and a category axis with long-format rows misaligns series.
- Follow-up: a fully custom widget (a JS module in a sandboxed iframe) is left for later.
