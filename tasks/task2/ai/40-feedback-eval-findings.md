# Task 2 · 40 · Audit: the eval's findings, and ADR 0027's text about the eval

The author's messages, verbatim (2026-12-10, the audit session of
[tasks/task2/ai/38-feedback-catches-and-assistant-checks.md](/tasks/task2/ai/38-feedback-catches-and-assistant-checks.md)).

## 🧑 Human (author), 2026-12-10 19:16 UTC

> what needs to be fixed in the eval? and its adr

The agent read the last full run through Haiku (12 of 14 requests gave a widget)
and listed two failures. Sankey: the model declined, saying a sankey cannot be fed
from a query, while the view already builds nodes and links from
`encode {source, target, value}`; the assistant's guide never says so. Calendar: the
first proposal had no `calendar.range`, and the model got only ECharts' own error,
"Cannot read properties of undefined (reading 'toString')". It then listed where
[ADR 0027](/adr/0027-one-check-pipeline-for-widgets-and-drafts.md) describes the eval
differently from the code: the seat route is an `Inference` adapter under the
assistant's own loop, with `get_widget`, not a loop of the script's own; and
`--via assistant` runs in the same process on the test journal, not against the
running server. It suggested a new ADR changing that part of 0027, or editing 0027.

## 🧑 Human (author), 2026-12-10 21:06 UTC

> let's edit 0027 and make both fixes

## 🧑 Human (author), 2026-12-10 21:06 UTC

> .
