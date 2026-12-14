# Task 4 · 05 · The deploy is triggered by a webhook

The agent asked whether "explicit sync" meant the deploy (a timer on the VPS
checking for a new image) or the journal.

## 🧑 Human (author), 2026-12-14 09:12 UTC

> yes, i meant explicit sync for the deploy.

So the last CI step calls a webhook on the VPS, signed with a secret, instead of a
timer polling the registry; the journal webhook stays off on staging.
