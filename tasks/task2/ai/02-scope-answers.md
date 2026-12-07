# Task 2 · 02 · Author's answers on scope and widgets

The author's reply to the agent's first questions (use-case list, meaning of
"static data"), verbatim (2026-12-07 02:24 UTC, jcode session).

## 🧑 Human (author)

1. Correction: we start with static data, then in the sae, task we define db schemas and make it with with the real db - transactions, validation, idempotency etc. For the scope, I more or less agree, i want to define a couple of widgets that get data from hledger via some established interface. For example, the grid could contain: a unit widget with general number stats of the journal on the left (total transaction count, unresolved transactions ("!"), first and last transaction date(, a wide net worth timeline (graph with multiple lines in the same space, one for the net worth itself, another (strictly under it) with invested money, and another in the positive half, but in red, for liabilities. unit big-number widgets (net worth, money invested, savings rate (ever invested/ever earned), a grafana-like big-number with a graph behind it (all these graphs follow the current aggregation window, and/or have a custom scale relative to the end of the aggregation period), histograms (one column containing spending, investments and unspent, with a graph of expense rates in the same space; a pie-chart with spending breakdowns, with drill-down on click, and a back button; exchange rate graphs (should be the same component as earlier, but maybe interactively explorable in time without changing the aggregation window). Choose some or all of these for the PoC dashboard. I still want the widget system to be very flexible. The backend will have to interface with hledger (static data before the db integration means a test journal, though i'm not sure if it makes sense to ever process those without a database integration) and define types based on real hledger output schemas. Routing through hledger will bring support for journal file split with no extra cost.

## 🧑 Human (author), 2026-12-07 02:29 UTC

Reply to the agent's question on the widget data contract (fixed datasets /
generic primitives / hledger passthrough):

I want the ability to define new widgets that aggregate or index data in a new way, ideally with a visually custom widget.
