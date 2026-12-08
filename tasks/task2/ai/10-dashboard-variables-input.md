# Task 2 · 10 · Author's input on aggregation periods and widget communication

The author's messages, verbatim (2026-12-08, jcode session), after trying the stage A
prototype. Screenshot of the weekly savings-rate sparkline described in the first
message is not saved.

## 🧑 Human (author), 17:13 UTC

[image 1] savings rate by week looks like this. what's going on?

## 🧑 Human (author), 17:29 UTC

Reply to the agent's diagnosis (most weeks have no income, so the per-week rate is empty; options: running rate, trailing 30 days, connect the gaps):

Cash flow has the same issue where the expense rate only makes sense on rows with income. As far as the task goes, the prototype is more or less functional for the stage A. However, domain-wise I don't like how changing the aggregation period increases the precision of widgets - I want the widgets to have their default aggregation periods that make sense - for example, cash flow is monthly, net worth, balances and savings are as detailed as possible. Perhaps we should ditch the aggregation period as a user-side concept altogether (except for certain things like exchange rates), and make the dashboard more explorable - clicking on a monthly cash flow bar makes the expenses pie chart show that month, with working drilldown, though I don't see how we make declarable widgets communicate with other widgets on the grid. And how we would approach looking at yearly or custom date range expense charts without introducing the concept of an aggregation period. Thoughts?

## 🧑 Human (author), 17:33 UTC

Reply to the agent's proposal (the dashboard owns the range, each widget owns its bucket, widgets communicate through named dashboard variables):

Let's try this approach - the way I see it, a stateful dashboard is fine as long as we brief the LLM about what a good widget can communicate and what would be the reasons to avoid that. Let's draft the ADR.
