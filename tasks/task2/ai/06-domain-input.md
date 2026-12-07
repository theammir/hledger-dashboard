# Task 2 · 06 · Author's input for the domain spec

The author's message that opened the domain spec, verbatim (2026-12-07 03:25 UTC,
jcode session).

## 🧑 Human (author)

Okay, for the domain spec: this project is for my personal finance tracking, so i want it to work with my setup: i use Assets, Assets:Cash, Assets:Bank:*, Assets:Invest, Assets:*:Savings, Expenses, Expenses:Taxes:*, Income, Liabilities. If changing my account structure, i want to be able to amend the assumptions in the repo as well. The net worth should be self-explanatory now, savings rate is the percentage 1;11Dof money saved/invested compared to money earned, and expense rate is percentage of money spent on expenses compared to money earned. Don't try to refine these too much for this task. In some kind of an account value breakdown, liabilities would be negative. In a net worth coordinate space, I proposed it to be positive, so that in general case, the highest line plus the lowest red line stacked on top is the actual balance more or less. Commodity tag name is fine, though i also considered currency: true/false, with a default value (probably false) if not specified, but i guess representing an enum is richer than representing a boolean. For the rate explorer, I thought defining it with either its own set of aggregation periods (day, week, month, year, ytd, n years), or it could be following the dashboards aggregation period by default.

## 🧑 Human (author), 2026-12-07 03:30 UTC

Reply to the agent's draft of [tasks/task2/domain.md](/tasks/task2/domain.md) and its open assumptions (taxes in spending, roles in the repo or in journal tags, rate indexing, layout entry):

Tags on account declarations is something to explore later. Commit the draft, yes.

## 🧑 Human (author), 2026-12-07 03:31 UTC

Reply to the agent's open assumptions (taxes in spending, indexing several commodities in the rate explorer, `domain.md` in the AGENTS.md layout) and the proposed ADRs 0010–0014:

I am fine with your assumptions. Let's accept the ADRs
