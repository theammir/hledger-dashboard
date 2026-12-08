> 🤖 Drafted by AI from [tasks/task2/ai/07-orm-adr-input.md](/tasks/task2/ai/07-orm-adr-input.md); reviewed by the author.

# 0015. No ORM or query builder: SQL in the DuckDB adapters, rows checked with zod

- Status: accepted
- Date: 2026-12-08
- Assignment: task2

## Context

Stage B of task 2 adds two DuckDB files ([tasks/task2/spec.md](/tasks/task2/spec.md)):
`cache.duckdb`, which is rebuilt from the journal
([ADR 0006](/adr/0006-duckdb-derived-cache.md)), and `state.duckdb`. The state file
holds what is not in the journal: `setting`, `widget`, `pending_price` and `sync_run`
([tasks/task2/domain.md](/tasks/task2/domain.md)). Writes to `widget` and `setting`
carry a row version, and the spec asks for schema migrations.

Most of the SQL in this project is not a fit for an ORM by design. Widget queries are
SQL text written by the author or an LLM ([ADR 0013](/adr/0013-widget-definition-sql-echarts.md)).
Ingest fills the cache with DuckDB's appender and builds views and a table macro. That
leaves about a dozen queries over four small state tables. The use cases already reach
them through the `StateStore` port ([ADR 0010](/adr/0010-layers-and-dependency-injection.md)),
so no library would be visible outside one adapter.

Checked on 2026-12-08 with the versions this project uses (`@duckdb/node-api`
2.0.1-r.1, Node 24 type stripping). Throwaway spikes were run outside the repository:

- Raw SQL with `$name` parameters, zod-parsed rows and a numbered-file migration
  runner. Both migrations applied once and were not reapplied after reopening the
  file. A versioned `UPDATE … WHERE version = $v RETURNING *` returned the new row,
  and a stale one returned no rows.
- Kysely 0.29 with its Postgres query compiler and a 30-line DuckDB driver. Insert,
  versioned update with `returningAll`, and a transaction all worked.

## Decision Drivers

- Avoid overengineering: a dependency must pay for itself in this small app.
- Works with DuckDB 2.0 through `@duckdb/node-api`, and with Node's type stripping
  (no decorators, no code generation step).
- Row types are checked against what the database really returns, as the widget
  layer checks hledger's JSON.
- Versioned, repeatable schema migrations for `state.duckdb`.
- DuckDB features stay usable: JSON and list columns, `RETURNING`, the appender,
  views and macros.

## Considered Options

### Option A: No library. SQL strings in the adapters, rows parsed with zod, SQL migration files

Each query is a named-parameter SQL string inside `adapters/duckdb/`. Each result row
goes through a zod schema that also converts types (JSON text to objects, DuckDB
`TIMESTAMP` to `Date`). Migrations are numbered `.sql` files. A small runner applies
each file in a transaction and records it in a `schema_migration` table.

- Pro: no new dependency. zod is already used for request bodies and widget
  definitions.
- Pro: the same SQL dialect as the widget queries and the cache schema; every
  DuckDB feature is available without escape hatches.
- Pro: the zod schema checks the row at run time, so a renamed or retyped column
  fails loudly in the adapter tests, not as `undefined` in the UI.
- Con: no compile-time check that a query's columns match its TypeScript type. The
  adapter tests against a real DuckDB file have to catch this.
- Con: the migration runner (about 30 lines) and its tests are ours to maintain.

### Option B: Kysely with a DuckDB dialect

Kysely compiles typed query-builder calls to SQL and runs them through a dialect.

- Pro: typed queries; a wrong column name fails the typecheck.
- Pro: Kysely itself is mature and has a migrator.
- Con: no official DuckDB dialect. `kysely4duckdb` is compatible but little used (16
  downloads in the week checked). `@oorabona/kysely-duckdb` pins `@duckdb/node-api`
  1.4 and was last published in October 2025. Writing our own driver worked in the
  spike, but a correct one must also queue transactions on a shared connection.
- Con: the `Database` interface type is written by hand, because `kysely-codegen`
  does not read DuckDB. It can drift from the real schema just as a zod schema can.
- Con: JSON, list and struct columns, the appender, views and macros still need raw
  `sql` or the plain driver. The builder would cover only the simple state queries.

### Option C: Drizzle ORM with `@duckdbfan/drizzle-duckdb`

- Pro: schema as code, generated migrations, a popular core.
- Con: the driver's current release (2.6.0) requires `@duckdb/node-api` below 1.6, so
  it does not run on DuckDB 2.0. Its next major needs the drizzle-orm 1.0 release
  candidate.
- Con: tables are declared with Drizzle's Postgres builders, so DuckDB-only types
  and functions sit outside the schema.
- Con: the heaviest option for four tables.

### Option D: A full ORM (Prisma, TypeORM, MikroORM, Sequelize)

- Pro: entities, relations and migrations in one tool.
- Con: no DuckDB support. Prisma closed its DuckDB request as not planned, and
  TypeORM's entities need decorators, which type stripping cannot run (ADR 0010).
- Con: unit-of-work and relation loading solve problems this app does not have.

### Option E: Move `state.duckdb` to SQLite to use a mature ORM

`node:sqlite` is built into Node 24, and Drizzle and Kysely support SQLite well.

- Pro: mature typed tooling and migrations for the state store.
- Con: two database engines, two SQL dialects and two sets of tests for one small
  app. The cache stays on DuckDB either way (ADR 0006).
- Con: changes the stage B scope already accepted in the spec.

## Decision

Chosen: **Option A**. The state store is four tables behind one port. None of the
libraries supports DuckDB 2.0 well enough to pay for itself. Kysely needs a hand-written
driver, and Drizzle's driver does not run on DuckDB 2.0 at all. zod parsing gives the
runtime type check that a hand-maintained Kysely `Database` type would only claim.
Moving to SQLite only to get an ORM would add a second engine for no gain in function.

## Consequences

- Positive: one SQL dialect everywhere; the adapters can use every DuckDB feature;
  no new dependency.
- Positive: all SQL text lives in `server/src/adapters/duckdb/`, next to the zod
  schema of its rows. The rest of the code sees only the ports.
- Negative / trade-off: a renamed column is found by the adapter tests and by
  searching the SQL, not by the typecheck. Every query needs a test that runs it
  against a real DuckDB file.
- Negative / trade-off: the migration runner is our code. Migrations only go
  forward; a mistake is fixed by a new migration, not by a rollback.
- Follow-up: the stage B plan adds the migration runner and the SQL files for
  `state.duckdb`. `cache.duckdb` is not migrated: when its schema version differs,
  it is deleted and rebuilt, as ADR 0006 allows.
- Follow-up: a versioned write is
  `UPDATE … WHERE id = $id AND version = $version RETURNING *`. If no row comes back,
  a follow-up `SELECT` decides between `NotFound` and `Conflict`
  ([ADR 0012](/adr/0012-error-handling.md)).
- Revisit when the state store grows to joins across many tables, or when a
  maintained Kysely or Drizzle dialect supports `@duckdb/node-api` 2.x. A switch
  would be a new ADR that supersedes this one.
