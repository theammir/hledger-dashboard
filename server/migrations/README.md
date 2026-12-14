# Migrations of `state.duckdb`

`state.duckdb` is migrated on every start of the server, the same way in development,
in the tests, on staging and in production
([ADR 0034](/adr/0034-state-migrations-in-steps-no-blue-green.md)). `cache.duckdb` is
rebuilt from the journal and is never migrated.

| Step            | Folder                                         | Table              | When                                    |
| --------------- | ---------------------------------------------- | ------------------ | --------------------------------------- |
| 1. Structure    | `server/migrations/state/`                     | `schema_migration` | before the server listens               |
| 2. Seed         | `seedPresets()` in `server/src/app/widgets.ts` | —                  | after step 1, before the server listens |
| 3. Data updates | `server/migrations/state-data/`                | `data_migration`   | after the server listens, in background |
| 4. Indexes      | `server/migrations/state-index/`               | `index_migration`  | after the server listens, in background |

Files are named `NNNN-<slug>.sql`, numbered per folder. Each runs once, in its own
transaction, and is recorded in its step's table.

- **Structure** holds only fast changes: `CREATE TABLE`, `ADD COLUMN … DEFAULT`. The
  server does not answer until they are done, so a slow statement here holds the
  start-up.
- **Data updates** may be slow. The code must work before they have run: read a new
  column with its default, and say in the file which code waits for it.
- **Indexes** may be slow too. Queries must be correct without them.

A change that needs all three goes expand, then contract: add the column (step 1),
fill it (step 3), and drop the old one in a later release. A failed step 3 or 4 is
logged and tried again on the next start; it does not stop the server.

`state/0003-drop-stub-prices.sql` is a data update by nature. It stays in step 1
because it was recorded there on every database before the steps were split.
