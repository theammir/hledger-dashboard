> 🤖 Drafted by AI from [tasks/task2/ai/10-dashboard-variables-input.md](/tasks/task2/ai/10-dashboard-variables-input.md); reviewed by the author.

# 0016. Widgets own their bucket size and talk through dashboard variables

- Status: accepted, amended by [adr/0021-dashboard-variables-not-shown-as-chips.md](/adr/0021-dashboard-variables-not-shown-as-chips.md) and [adr/0022-assistant-traces-usage-and-result-feedback.md](/adr/0022-assistant-traces-usage-and-result-feedback.md)
- Date: 2026-12-08
- Assignment: task2

## Context

In stage A the dashboard has one global `interval` (`day` to `year`), bound as
`$interval` to every widget ([ADR 0013](/adr/0013-widget-definition-sql-echarts.md)).
Trying the prototype showed two problems:

- **Changing the interval changes what a widget means, not just how finely it is
  drawn.** A savings or expense rate per week is empty in most weeks, because salary
  arrives monthly. In weeks with only small income it swings to −244%. Each metric
  has a bucket size that makes sense for it: cash flow is monthly, while net worth,
  balances and the savings rate are as detailed as the data allows.
- **The dashboard is not explorable.** Seeing the expenses of one month means changing
  the global range. A click on a cash-flow bar cannot narrow the expense pie, because
  a widget has no way to tell other widgets anything.

The author wants yearly or custom-range views without a user-facing aggregation period
(except where it is the point, as in the rate explorer). Widgets must stay declarative
JSON that an LLM can write ([ADR 0013](/adr/0013-widget-definition-sql-echarts.md)), so
communication cannot be code. The author accepts a stateful dashboard if the LLM is
briefed on what a widget should and should not communicate.

## Decision Drivers

- A metric's bucket size is part of its meaning, so the widget's author chooses it.
- Yearly and custom-range views come from the range alone.
- One click on a widget can focus other widgets, and drill-down keeps working inside
  that focus.
- Widget definitions stay declarative, valid JSON, and checkable at save time.
- An LLM can generate a widget that takes part in the interactions correctly.
- The dashboard state can be seen and undone, and a view can be shared.

## Considered Options

The decision has two parts: who owns the bucket size, and how widgets communicate.

### Bucket size

#### Option A1: a global interval (stage A as built)

- Pro: one control; every widget follows it.
- Con: the meaning of ratios depends on a setting unrelated to them (the weekly
  savings rate above).
- Con: no single interval suits all widgets at once. Daily cash-flow bars are
  unreadable, and a monthly net-worth line loses detail.

#### Option A2: each widget declares its bucket, with optional local choices

- Pro: each metric is shown at the size that makes it meaningful.
- Pro: where a different size is the point (cash flow per quarter or year, the rate
  explorer), the widget offers it in its own tile, as `windowChoices` already does.
- Con: no single control to "make everything yearly". A year-over-year comparison
  is a widget of its own.

### Communication

#### Option B1: none; each widget has its own range controls

- Pro: no shared state.
- Con: exploring one month needs the same change on several tiles; the cash-flow
  click cannot narrow the pie.

#### Option B2: direct links between widgets (widget A targets widget B by id)

- Pro: explicit.
- Con: links break when a widget is deleted or regenerated; an LLM writing one
  widget must know the ids of others.

#### Option B3: named dashboard variables

A widget may **set** a named variable from the row that was clicked, and may
**follow** variables in its query. The dashboard holds the values and re-runs the
widgets that follow a changed variable. Grafana's dashboard variables and Superset's
cross-filters work this way.

- Pro: widgets know names, not each other, so they can be added, removed and
  generated independently.
- Pro: stays JSON; what a widget sets and follows is checkable at save time.
- Pro: the state is a small map that fits in the URL and can be shown as chips.
- Con: a stateful dashboard. A widget that does not follow a variable can look
  inconsistent with one that does, so the UI must show what is focused.

#### Option B4: event handlers written as code

- Pro: anything is possible.
- Con: code in widget definitions, which ADR 0013 avoided; it belongs to the
  sandboxed-iframe follow-up, not here.

## Decision

Chosen: **A2 and B3**. The dashboard owns the date range and the variables; each
widget owns its bucket size and declares what it sets and follows.

**Dashboard state:**

- `range: {from, to}`, set by the user: quick choices (this month, last month, YTD,
  last year, last 12 months, all) or custom dates.
- `currency`, as before.
- Named variables, set only by widgets. A variable is either a **range**
  (`{from, to}`) or a **value** (a string or number).
- The state is kept in the URL hash, so the back button undoes a focus and a view can
  be shared. Each set variable is shown as a chip with ✕ to clear it.

**Widget definition changes** (the rest of ADR 0013 stays):

```jsonc
{
  "bucket": "month", // optional; bound as $bucket
  "bucketChoices": ["month", "quarter", "year"], // optional; tile selector, not saved
  "follows": {
    "range": "focus", // optional; else the dashboard range
    "values": ["account"] // bound to the declared query.params of the same name
  },
  "interactions": {
    "drilldown": { "param": "prefix", "from": "account", "when": "has_children" },
    "select": {
      // a click sets variables from the clicked row
      "set": {
        "focus": { "from": "start", "to": "end" }, // a range variable from two columns
        "account": "account" // a value variable from one column
      }
    }
  }
}
```

- `$interval` is no longer bound. `$bucket` is bound only for widgets that declare
  `bucket`: `day`, `week`, `month`, `quarter` or `year`.
- `$from`/`$to` come from the followed range variable when it is set, otherwise
  from the dashboard range. `window` and `windowChoices` apply to that range.
- A followed value variable is bound to the widget's parameter of the same name,
  which must be declared in `query.params` with a default; the default applies while
  the variable is unset.
- A widget does not follow a variable it sets. It highlights the selected row
  instead, and a time-series widget may shade the focused range.
- Clicking the selected row again clears the variables the widget set.
- Drill-down stays local to the widget and keeps working inside a followed range.

**Checks when a widget is saved:**

- The dry run (`LIMIT 0`) returns the query's column names, so every column named in
  `select.set` and `drilldown` must exist.
- `follows.values` names must be declared in `query.params`.
- A widget may not set and follow the same variable.
- Following a variable that no widget sets is allowed but reported as a warning, since
  the setter may be added later.

**The LLM brief** gets a section on interactions:

- **Set a variable** when a click picks a period or a category that other widgets can
  explain: a cash-flow bar sets `focus`, a slice of the expense pie sets `account`.
- **Follow a variable** when the widget is a breakdown or a detail of something that
  can be focused: the expense pie and the journal stats follow `focus`.
- **Do not follow** on overview and trend widgets whose point is the whole range: net
  worth, the big numbers, the rate explorer. Focusing them hides the context that the
  focus is being compared to.
- **Avoid chains:** a widget that follows a variable should not set another one that
  others follow, beyond one step. Chains make the state hard to read and undo.
- **Reuse names:** `focus` for a range and `account` for an account prefix, so
  widgets from different sources work together.

## Consequences

- Positive: ratios have one meaning per widget; the weekly savings-rate artefact
  cannot happen.
- Positive: yearly and custom views come from the range alone; a click on a month
  focuses the breakdowns, and drill-down works inside it.
- Positive: interactions remain JSON, checked at save time, and described to the LLM.
- Negative: the dashboard gains state, and the web runtime must track which widgets
  follow which variables and re-run them on change.
- Negative: a select reads only columns of the query result, so a widget that sets
  `focus` must output `start` and `end` columns, and the prompt must say so.
- Negative: one more piece of our own dialect on top of ECharts, described in the brief.
- Follow-up: [tasks/task2/domain.md](/tasks/task2/domain.md) "Time" changes: the
  global interval goes, quick ranges and per-widget buckets come in. The savings-rate
  sparkline becomes a running rate (Σ saved / Σ earned from the start of the range to
  each day), so its last point equals the big number. Period starts are clamped to
  `$from`, which also fixes a first bucket that began before the range.
- Follow-up: the presets, the widget schema, the HTTP request shape (`interval`
  removed) and the web dashboard change before stage B starts storing widgets, so
  saved widgets never use `$interval`.
- This ADR supersedes the `$interval` binding of ADR 0013 and adds to its widget
  format; the rest of ADR 0013 stands.
