> 🤖 Drafted by AI from [tasks/task2/ai/20-feedback-assistant-in-use.md](/tasks/task2/ai/20-feedback-assistant-in-use.md); reviewed by the author.

# 0022. The assistant's turns are logged and counted, and the model sees its results

- Status: accepted, amended by [adr/0027-one-check-pipeline-for-widgets-and-drafts.md](/adr/0027-one-check-pipeline-for-widgets-and-drafts.md)
- Date: 2026-12-09
- Assignment: task2

## Context

This ADR changes three parts of
[ADR 0020](/adr/0020-ai-widget-assistant.md) (logging, what is sent to the model,
how a proposal is checked) and adds a log file to
[ADR 0011](/adr/0011-logging-and-process-tracing.md).

The author tried the assistant with a cheap model on their own journal
([tasks/task2/ai/20-feedback-assistant-in-use.md](/tasks/task2/ai/20-feedback-assistant-in-use.md)).
Several results were wrong in ways the model could have seen and could not:

- A query passed the check and failed in the preview with a cast error. Proposals
  were checked with `LIMIT 0`, and DuckDB answers that without computing rows.
- Labels read "-: -" and "{{value|percent}}", and a return chart climbed to 20000%.
  The model never sees what its query returns, only whether it runs.

Afterwards nobody could tell why. ADR 0020 logs only the tools called, the tokens
and the time of each round, and logs go to stdout only, so they are gone once the
terminal is closed. The model is also paid per token, and nothing adds up what the
assistant costs.

Fixes that need no decision are already made: the check runs the query in full,
over the journal's last year rather than the current month, and runs a drill-down
one level deep; view strings with unknown formatters or templates are rejected; the
model can read widgets of other sections; the instructions explain balances, flows
and drill-downs; and the draft bar lists every change by widget title.

## Decision Drivers

- One process id answers "what did the model see and do" for any prompt, the same
  way it does for a sync or a save (ADR 0011).
- What the assistant costs is visible over days, not only per request.
- The model can tell an empty or absurd result from a correct one before the user
  sees it.
- Logs survive a restart, without a log server or a new service.

## Considered Options

### What is logged for each prompt

#### Option A1: counts only (ADR 0020 as accepted)

- Pro: small lines; no prompts or definitions in the log.
- Con: a wrong widget cannot be explained afterwards.

#### Option A2: every turn, under the request's process id

One line for the request (prompt, section, widget, model, a hash and the length of
the system prompt), one per round (the model's text, its reasoning when the
provider returns it, the tool calls with their arguments, tokens, cost when the
provider reports it, time), one for each tool result sent back (rejections, rows),
and one for the outcome.

- Pro: the whole exchange can be read back by process id; `grep` is enough.
- Pro: the system prompt is rebuilt from the code and the cache, so its hash is
  enough to tell which one was used, and it is not repeated in every line.
- Con: the log holds account names, prompts, definitions and result rows. They stay
  on the user's machine, and ADR 0020 already sends them to the provider.

### Where logs are kept

#### Option B1: stdout only; whatever runs the server keeps them

- Pro: nothing to build; journald or `docker logs` already do this.
- Con: a server started from a terminal, as in development, keeps nothing.

#### Option B2: also a JSON-lines file per day in `DATA_DIR/logs/`, kept for 30 days

- Pro: works however the server is started; the lines are the same as on stdout.
- Con: the server writes and prunes files; about 40 lines of code.

### How usage is counted

#### Option C1: from the log lines

- Pro: no new storage.
- Con: totals need a script over log files, and disappear with old files.

#### Option C2: one row per prompt in `state.duckdb`, like `sync_run`

`assist_run`: process id, time, model, section, outcome, rounds, failed proposals,
prompt and completion tokens, cost when reported, duration.

- Pro: totals per day or per model are one SQL query, and a usage view can show
  them later.
- Con: a new table and a migration.

### What the model sees of its result

#### Option D1: only that the query runs, and its columns (ADR 0020 as accepted)

- Pro: no balances go to the provider.
- Con: the model cannot notice an empty result, a column of nulls, or a ratio in
  the thousands of percent.

#### Option D2: a sample of the result in the reply to `propose_changes`

After a proposal passes the checks, each added or replaced widget's query runs with
the dashboard's current range, and the model gets the row count and the first and
last five rows. It may then call `propose_changes` again or end the turn.

- Pro: the model can fix what it can see is wrong, within the same prompt.
- Con: balances and amounts go to the provider, which ADR 0020 ruled out.
- Con: one more round per prompt, so more tokens.

## Decision

A2, B2, C2 and D2.

- **A2:** every turn is logged under the request's `assist` process id, so the
  process id shown in the UI leads to the whole exchange. The level is `info`, as
  for other processes.
- **B2:** logs go to stdout and to `DATA_DIR/logs/YYYY-MM-DD.jsonl`, one file per
  day, kept 30 days. Development keeps `pino-pretty` on stdout.
- **C2:** each prompt writes one `assist_run` row when it ends, whatever the outcome.
  Cost is the provider's figure when it reports one (OpenRouter does, on request);
  otherwise only tokens are kept.
- **D2:** an accepted proposal is answered with a sample of each new or changed
  widget's rows (count, first and last five), and the model ends the turn by calling
  a new tool, `finish {summary}`, or by proposing again. A proposal it does not
  revise within the round limit stands. The sample is not shown to the user.

What changes in ADR 0020:

- "each round logs the tools called, token usage and time, not the prompt or the
  definitions" is replaced by A2 and C2.
- "Balances and transactions are not sent" no longer holds: a sample of each
  proposed widget's result is sent.
- The check of a proposal runs its query in full instead of with `LIMIT 0`; this
  also changes the dry run of [ADR 0016](/adr/0016-widget-buckets-and-dashboard-variables.md)
  for every widget save.

What changes in ADR 0011: logs are also written to a file per day.

## Consequences

- Positive: a wrong widget can be explained from the log by its process id, and the
  prompt can be improved from what models actually do.
- Positive: spending on the assistant is a query over `assist_run`.
- Positive: the model fixes absurd results before the user sees them.
- Negative: the log files hold private data (account names, amounts, prompts); they
  are in `DATA_DIR`, which already holds the journal.
- Negative: result samples are sent to the provider.
- Negative: an extra round per prompt costs tokens and a few seconds.
- ADR 0020 and ADR 0011 become `accepted, amended by 0022`, and ADR 0016
  `accepted, amended by 0021 and 0022`; the dry run is described in
  `tasks/task2/domain.md`.
