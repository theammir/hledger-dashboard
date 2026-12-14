# Task 3 · 06 · PLN valuation before its first price; older test findings

The agent had reported that with PLN as the main currency the 2025 tiles show 0,
since PLN's price history starts a few days back.

## 🧑 Human (author), 2026-12-11 17:07 UTC

> For the PLN issue: do you mean that postings are not converted to PLN for dates before the first PLN P-record? I thought the price would be assumed to be the first available record in the future for the entire period. Kill the old test run.

## 🤖 AI (summary)

hledger values an amount with the latest price on or before the date and leaves it
unconverted before the first one (checked with a one-posting journal). The rates
table has no row for those days, and `valued_postings` joins each posting to the
rate of its own date, so those postings drop out and the sums are 0. The stale
`node --test` process was killed.

## 🧑 Human (author), 2026-12-11 17:37 UTC

> so you're saying that the intended hledger behaviour is to avoid conversion altogether? i mean fine, i don't mind

## 🧑 Human (author), 2026-12-11 17:39 UTC

> let's fix up older test findings

The agent fixes the findings in the tests older than task 3 that
[tasks/task3/ai/05-test-audit.md](/tasks/task3/ai/05-test-audit.md) left out.
