# Task 2 · 20 · Author's feedback on the assistant in use

The author's message, verbatim (2026-12-09, jcode session), after trying the AI
assistant (ADR 0020) on their own journal with a real model.

## 🧑 Human (author), 03:00 UTC

> I tried the AI functionality and it seems mostly useful, though i've asked it to create widgets of my portfolio breakdown by asset (pie chart), and an roi graph, which should be like my portfolio's value, but not accounting for me buying more assets, essentually a graph of my portfolio's asseets changing value. The first attempt it made a pie chart without a hole in the bottom, which works, though we've previously used another one and it had no context of that. But the labels of the chart said "-: -", and the roi graph had y value labels of "{{value|percent}}" or something like that. I told the llm to refine, but it was unable. Second attempt - it produced a pie chart - this time the same kind, but it's a pie chart of accounts, Assets:Invest has 3%, and Assets:Invest:Broker has the rest. I told it i want a pie chart of commodities, not accounts, but it didn't fix anything. The ROI graph displayed "Conversion Error: Unimplemented type for cast (TIMESTAMP[] -> DATE) when casting from source column d (process 01a258b6-e188-7d4a-927d-be98eb539e4a)" the first time, which is weird - shouldn't the llm get feedback? The second time it produces a graph exactly the shape of my invested worth, in %, growing from 0% to 20000%+. So, questions: should we keep an audit of llm calls with their thought process, so that we can debug what they are missing. Does the schema just lack capabilities to display what I asked in this case? Actually, I just noticed that the second edit changed my expense drill-down to display commodities, and it is exactly how I want, except there's a negative bar for some reason. And non-currency assets is some weird other thing it added. I saved so you can take a look in the local instance

The agent looked at the saved widgets and answered: the format can express both
charts; the model lacked the formulas, never saw errors that only appear when the
query runs (proposals were checked with `LIMIT 0`), never saw its result, and could
only read widgets of its own section. It proposed five fixes that need no decision,
and asked about an audit log (A), showing the model a sample of its result (B), the
return formula (C), and restoring the Spending widget (D).

## 🧑 Human (author), 03:12 UTC

> A. first of all i think we should log AI turns so they are traceable by the same process id. then it's a matter of persisting the logs. but since it's money usage i agree that we should collect more stats on what llms do. B. yes, sounds good. C. well does it mean i explained the formula badly?

The agent made the five fixes, and drafted A and B as ADR 0022 (proposed), adding a
row per prompt in `state.duckdb` for usage and cost, and logs kept in a file per day.
