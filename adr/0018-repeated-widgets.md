> 🤖 Drafted by AI from [tasks/task2/ai/13-feedback-rate-charts.md](/tasks/task2/ai/13-feedback-rate-charts.md); reviewed by the author.

# 0018. A widget repeated per value, each copy hidden on its own

- Status: proposed
- Date: 2026-12-08
- Assignment: task2

## Context

This ADR changes the widget format and the grid of
[ADR 0013](/adr/0013-widget-definition-sql-echarts.md), already amended by
[ADR 0016](/adr/0016-widget-buckets-and-dashboard-variables.md).

The exchange rates preset draws every commodity in one chart. Because VOO costs
about 26,000 UAH and USD about 42, the agent's draft of `tasks/task2/domain.md`
indexed all of them to 100 at the window start. The author did not intend that:
the chart read as "100 UAH per USD", and the author wants one chart per commodity.

Commodities come from the journal, so the number of charts is not known when a
widget is written. A new commodity, added in the journal and given a price source
in the Prices tab ([ADR 0017](/adr/0017-price-sources-in-the-dashboard.md)), should
get its chart without further work. The author also wants every such chart shown
by default, except the main currency's, and each one hidden on its own, with the
choice saved with the dashboard layout.

## Decision Drivers

- A new commodity gets its chart with no extra step.
- Each chart shows a real rate, with a unit the reader can see.
- One definition to edit, not one copy per commodity.
- Hiding a chart survives a reload and another browser, like the rest of the layout.
- No query orchestration on top of the widget declaration: a widget stays one query.
- Few new concepts in the widget format, which an LLM also writes from.

## Considered Options

1. **Split one query's rows into tiles: `repeat: {column}`.** The widget query
   returns all values in long format; the client groups the rows by `column` and
   draws one tile per value, the way `seriesFor` draws one series per value.
   - Pro: a new commodity appears by itself; one definition and one query, checked
     by the same dry run; no new kind of query; works for any column (accounts, tags).
   - Con: tile-local controls (window, bucket, drill-down) come from the one query,
     so they apply to all copies at once; a value with no rows in the range gets no
     tile; rows of hidden copies are still fetched.
2. **Repeat by a values query: `repeat: {param, sql}`.** A second query lists the
   values, then the widget query runs once per value with `$<param>` bound
   (Grafana's repeat by variable).
   - Pro: each copy can have its own window and drill-down; a value without data
     still gets an empty tile.
   - Con: the client runs a values query and then one query per copy, a two-stage
     orchestration on top of the declaration; a second SQL to dry-run and validate.
3. **One widget per commodity, created when its price source is saved.**
   - Pro: no new widget feature; each chart can be moved and edited on its own.
   - Con: ties the prices code to widgets; a commodity without a source has no chart;
     a change to the chart has to be made in every copy.
4. **Several small charts in one tile** (ECharts grids in one option).
   - Pro: no change to the widget format or the layout.
   - Con: a single tile grows with every commodity; charts cannot be hidden one by
     one without inventing that inside the tile; the option is built in code.

Where to keep the hidden values:

- **In `grid`, with the position and size.** Pro: it is layout, and it is saved with
  the same version check. Con: `grid` is no longer only `{x, y, w, h}`.
- **In the definition.** Pro: no change to `grid`. Con: hiding a chart becomes an
  edit of what the widget is, and mixes with changes made in the editor.
- **In the browser.** Pro: no write. Con: lost in another browser, which the author
  ruled out.

## Decision

Option 1, with the hidden values kept in `grid`. A new commodity needs no step, a
widget stays one query, and the format gains one field that works like `seriesFor`.
Shared controls suit the rates charts: all copies show the same window.

- **`repeat: {column}`** in the view. The dry run checks that `column` is in the
  result, as for `seriesFor`. Each distinct value, in the order of first appearance,
  gets a tile drawn from its own rows.
- **The title** may use `{{repeat}}`, the copy's value, so a copy can be titled
  `USD in UAH`. Value templates such as `{{last.rate}}` read the copy's rows.
- **Layout:** the copies take the widget's `w` and `h` and are placed left to right
  from its `x`, wrapping to a new row inside the 12 columns. Widgets that start below
  move down by the rows the copies add. Copies cannot be moved one by one; resizing
  the widget resizes all of them. The window and bucket selectors are shown on the
  first copy and apply to all.
- **Hiding:** a copy has a hide button that adds its value to `grid.hidden` (a list)
  through the usual versioned widget update. The widget editor lists the hidden
  values and can show them again. A value not in the list is shown, so a new
  commodity appears by itself.
- **The rates preset** becomes one repeated widget: rows of the commodities other
  than the main currency, each copy showing the actual rate in the main currency.
  Indexing to 100 and the `commodity` parameter are dropped.

**Not decided here:** Grafana-like collapsible sections, which the author first
mentioned for grouping the charts. Hiding charts one by one covers the need that
came up; sections can get their own ADR if they are still wanted.

## Consequences

- Positive: a commodity added to the journal gets a chart on the next sync; the
  rates are real values in a named currency.
- Positive: one request per widget, as before; `repeat` also serves later charts per
  account or per tag.
- Negative: the dashboard needs a layout step (copies and the shift below) instead
  of placing each widget at its stored position; it gets its own tests.
- Negative: copies cannot differ in window, bucket or drill-down. A chart that needs
  that is a separate widget.
- Negative: `grid` carries a layout state besides the position, and the widget
  editor needs a way to show hidden copies again.
