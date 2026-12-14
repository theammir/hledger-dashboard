> 🤖 Drafted by AI from [tasks/task4/ai/01-task4-input.md](/tasks/task4/ai/01-task4-input.md), [tasks/task4/ai/03-scope-answers.md](/tasks/task4/ai/03-scope-answers.md) and [tasks/task4/ai/04-blue-green-and-vps.md](/tasks/task4/ai/04-blue-green-and-vps.md); reviewed by the author.

# 0034. State migrations in separate steps on start; blue-green out of scope

- Status: accepted
- Date: 2026-12-14
- Assignment: task4

## Context

`state.duckdb` holds what only the server knows: widgets, sections, settings, price
sources, pending prices, sync and assistant runs. It is migrated by numbered SQL files
in [server/migrations/state/](/server/migrations/state/), applied in one transaction
each when the server opens the file, before it listens ([ADR 0015](/adr/0015-no-orm-sql-in-adapters.md)).
`cache.duckdb` is rebuilt from the journal and needs no migrations. Task 4 asks that
migrations run on container start, the same way on staging and production; that
structure changes (blocking) and data updates (non-blocking) are separate steps; that
seeding is separate from migrations; that indexes are their own step, since on a
large database they can take an hour and a start-up timeout would then restart the
container in a loop; and for blue-green deploys.

DuckDB lets one process write a database file. The server is built for one instance
and one user.

## Decision Drivers

- The same start-up path everywhere: a migration that succeeds on staging succeeds on
  production, and CI never touches either database.
- A slow step cannot hold the server past its start-up timeout.
- A new setting or table can be added without a deploy that breaks the running data.
- No instance is called operational that cannot do its job
  ([tasks/task4/ai/04-blue-green-and-vps.md](/tasks/task4/ai/04-blue-green-and-vps.md)).

## Considered Options

### Option A: keep one list of migrations, all before the server listens

- Pro: what exists today; simple.
- Con: a data backfill or an index on a large table holds the start-up, which is the
  timeout loop the task warns about.

### Option B: four steps, the slow ones after the server listens

- Pro: only fast structure changes block the start; data updates and indexes run in
  the background and are recorded like migrations.
- Con: the code must work while a data update or an index is still running, which
  adds a rule for every change.

### Option C: migrations as a separate job before the container starts

- Pro: start-up never migrates.
- Con: a second path to keep the same on staging and production, and on staging it
  would need something with access to the volume before the container runs.

For blue-green:

- **Two instances behind a proxy**: the new one takes traffic only when ready. Con:
  with one writer to `state.duckdb`, the old instance would have to refuse writes
  while the new one starts on a copy; an instance that refuses saves is not
  operational, and edits during the switch would be lost or refused.
- **Stop, then start, with a readiness check and a rollback**: the old instance stops
  only when the new image is already pulled; a few seconds of downtime per deploy.

## Decision

Chosen: **Option B**, and **blue-green out of scope**: stop-then-start with a
readiness check and a rollback (ADR 0033).

**Steps on start**, each recorded in its own table so it runs once:

| Step            | When                                    | Folder or code                   | What may go there                                      |
| --------------- | --------------------------------------- | -------------------------------- | ------------------------------------------------------ |
| 1. Structure    | before the server listens               | `server/migrations/state/`       | `CREATE TABLE`, `ADD COLUMN … DEFAULT`, other fast DDL |
| 2. Seed         | after step 1, before the server listens | `seedPresets()`, not a migration | the preset sections and widgets of an empty dashboard  |
| 3. Data updates | after the server listens, in background | `server/migrations/state-data/`  | backfills and clean-ups the code does not wait for     |
| 4. Indexes      | after the server listens, in background | `server/migrations/state-index/` | `CREATE INDEX`                                         |

The existing six files stay in step 1: they have run on every database, and
moving them would run them again. `0003-drop-stub-prices.sql` is by nature a data
update; it stays where it is for the same reason, and is the model for step 3.
From now on a change goes **expand, then
contract**: a new setting is a column with a default (step 1) that the code reads
until data exists, a backfill if needed (step 3), and the old field is removed in a
later release.

**Health and readiness.** `GET /api/health` stays the liveness check. `GET /api/ready`
answers 200 once steps 1–2 and the first ingest are done, and 503 before; steps 3–4
do not hold it. The container's `HEALTHCHECK` and the deploy script (ADR 0033) wait
for readiness, with no timeout tied to steps 3–4. A step 3 or 4 failure is logged and
retried on the next start; it does not stop the server.

## Consequences

- Positive: an hour-long index or backfill no longer meets a start-up timeout.
- Positive: seeding is visibly not a migration; an empty dashboard gets presets the
  same way on every environment.
- Negative / trade-off: code must handle data that is not yet backfilled and queries
  without their index; each data update says so in a comment.
- Negative / trade-off: a deploy has seconds of downtime; with one user this is
  accepted, and stated rather than hidden.
- Negative / trade-off: a rollback after a structure migration needs the backup
  taken before the start (ADR 0033), since an older server refuses a newer database.
- Follow-up: running two instances would need state in a database with many
  writers; that is a new ADR if ever needed.
