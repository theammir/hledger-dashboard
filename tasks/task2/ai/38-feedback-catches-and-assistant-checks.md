# Task 2 · 38 · Audit: deliberate catches, and one place for the assistant's checks

The author's messages, verbatim (2026-12-09 and 2026-12-10, a separate jcode session
that audited the task 2 traces and the server's layers).

## 🧑 Human (author), 2026-12-09 10:07 UTC

> Audit the task2 implementation logs for potential top-3 cut corners when implementing adrs, or caught edge cases that the adrs didn't cover and had to be addressed. Or alternatively, decisions that I had to push back on and suggest alternatives.

## 🧑 Human (author), 2026-12-09 10:11 UTC

> Audit the codebase for layer separation clarity. Did the agent take shortcuts somewhere?

The agent listed five shortcuts. Two of them are answered below:

- **2.** The rule of [ADR 0012](/adr/0012-error-handling.md) ("try/catch only in
  adapters and the job runner") is checked by a test that searches for `try {` only.
  Errors are also caught with `.catch(…)` and two-argument `.then(…)` in
  `server/src/app/assist.ts`, `server/src/app/ingest.ts` and
  `server/src/http/routes/sync.ts`.
- **4.** The checks of a widget definition are split between
  `server/src/domain/widget.ts`, `server/src/app/widgets.ts` (twice: `checked` throws,
  `definitionProblems` returns) and `server/src/app/assist.ts`, which also holds the
  draft-level checks (overlap, no-op replaces, dropped keys).

## 🧑 Human (author), 2026-12-10 12:24 UTC

> 2. The goal is to have a global error handler. Locally catching errors and rethrowing them is fine. Though this should always be deliberate. 4. We need to unify verifying and checking the assistant's output across different conditions in one place. This is the part that will be extended upon, because I see that cheaper models (and the goal is to use cheaper models) are very unpredictable.

The agent drafted [ADR 0026](/adr/0026-deliberate-local-catches.md) from item 2 and
[ADR 0027](/adr/0027-one-check-pipeline-for-widgets-and-drafts.md) from item 4.

## 🧑 Human (author), 2026-12-10 13:47 UTC

Reply to the draft of ADR 0027 and its open choice on counting failed checks per model:

> Let's meter check fails for visibility per model, yes. I see that the check pipeline revolves around the issues that we have explicitly caught on widgets that I have personally defined. There will be more issues and there are capabilities of ECharts that I haven't tried, I'm sure. I don't know if the current flow describes our approach correctly.

The agent proposed three layers: a check that draws each widget on the server and
rejects what fails to draw, named checks kept as explanations with a fix, and a fixed
set of requests run against candidate models to find failures early.

## 🧑 Human (author), 2026-12-10 13:53 UTC

> Yes, let's include server-side draw as part of the decision. For 3. - do you propose using a free model to try all the different echarts widgets and see what kind of errors they make?

The agent answered that a free model is not needed: any model finds gaps in the format
and the guide, but counts per model need the candidate models, and a run of the
request set costs cents. It proposed a script that runs the requests on a scratch
instance with the test journal, recorded as a follow-up of ADR 0027.

## 🧑 Human (author), 2026-12-10 13:59 UTC

> ok, fine. at this point let's use haiku subagents from my anthropic seat. make the script a part of 0027

The agent added the request set and the script that runs it to ADR 0027: Claude
Haiku through the author's seat by default, the dashboard's own assistant for
candidate models.

## 🧑 Human (author), 2026-12-10 14:03 UTC

> ok, i accept both.

ADRs 0026 and 0027 are accepted. ADR 0012 becomes `accepted, amended by 0026`, and
ADR 0022 `accepted, amended by 0027`.

## 🧑 Human (author), 2026-12-10 16:52 UTC

> You can commit and push. 1. SQL outside the adapters, against ADR 0015. ADR 0015 says all SQL lives in adapters/duckdb/. app/assist.ts has two SQL strings: an information_schema query (line 146) and SELECT name FROM account (line 204). Both go through cache.query, the port meant for running widget SQL. Fix: add cache.columns() and cache.accounts() to the port. 3. The architecture test checks only 3 of 8 layers (domain, ports, app). Nothing would fail if:
>
>   • http/ or jobs/ imported adapters/;
>   • adapters/ imported app/ or http/;
>   • platform/ imported anything (the spec makes it the bottom layer).
> None of these happens today, but nothing enforces it. presets/ also appears in neither ADR 0010 nor the spec. 5. A false type at the http → app boundary. http/routes/widgets.ts accepts definition as record<string, unknown> and passes it with as never (3 casts). The use cases declare WidgetDefinitionInput but actually receive unchecked JSON. The intent is documented (the use case returns 422), so the use cases should simply take unknown.
