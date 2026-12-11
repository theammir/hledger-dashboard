# Task 2 · 27 · Feedback: the breakdown draws nothing

The author's messages, verbatim (2026-12-09). The first two are prompts to the
assistant on the dev server, read back from `server/.data/logs`; the last is to jcode.

## 🧑 Human (author), prompt to the assistant, 04:52 UTC (process `01a25925-a59c-761e-8121-6d9711ea3f3e`)

> make the spending breakdown widget follow focus, format its label values as money, i also want to see all the spendings to the right of the pie sorted in descending order. shrink the cash flow widget if needs more space

## 🧑 Human (author), prompt to the assistant, 04:53 UTC (process `01a25926-7e5f-7e40-932c-b3c79727638d`)

> spending breakdown doesn't display anything now

## 🧑 Human (author), 04:54 UTC

> check my last request on the dev server

## What the log showed

- First prompt, round 3: a correct proposal for both widgets (the pie with a bar list,
  and Cash flow shrunk to make room), rejected because of the drill-down.
- Round 4: the model fixed the drill-down but resent only the pie, so the Cash flow
  resize was lost, and it closed `view.echarts` too early: `series` ended up next to
  `echarts`, where the schema silently drops it. The checks passed; the pie had no
  series and drew nothing, on top of Cash flow.
- Second prompt: the model guessed that `follows` was the cause, removed it, was told
  it had dropped `follows`, put it back, and finished with the structure still broken.
