// Forward-only migrations for state.duckdb (ADR 0015). Files are named
// `NNNN-<slug>.sql`; each one runs in its own transaction and is recorded in
// `schema_migration`, so reopening the database applies only the new files.
import { readdir, readFile } from "node:fs/promises";
import type { DuckDBConnection } from "@duckdb/node-api";

export const STATE_MIGRATIONS = new URL("../../../migrations/state/", import.meta.url);

const FILE = /^(\d{4})-[a-z0-9-]+\.sql$/;

/** Applies the missing migrations in order; returns the versions it applied. */
export async function migrate(connection: DuckDBConnection, dir: URL): Promise<number[]> {
  await connection.run(
    `CREATE TABLE IF NOT EXISTS schema_migration (
       version INTEGER PRIMARY KEY, name VARCHAR NOT NULL, applied_at TIMESTAMP NOT NULL)`,
  );
  const done = await connection.runAndReadAll("SELECT version FROM schema_migration");
  const applied = new Set(done.getRowObjectsJS().map((row) => Number(row.version)));

  const files = (await readdir(dir)).filter((name) => FILE.test(name)).sort();
  const versions = files.map((name) => Number(name.slice(0, 4)));
  if (new Set(versions).size !== versions.length) {
    throw new Error(`Two migrations in ${dir.pathname} share a number`);
  }
  const newest = Math.max(0, ...versions);
  const unknown = [...applied].filter((v) => v > newest);
  if (unknown.length > 0) {
    // A newer server wrote this file; running older code on it would misread it.
    throw new Error(`The database has migration ${Math.max(...unknown)}, newer than this server`);
  }

  const ran: number[] = [];
  for (const [i, name] of files.entries()) {
    const version = versions[i] ?? 0;
    if (applied.has(version)) continue;
    const sql = await readFile(new URL(name, dir), "utf8");
    await connection.run("BEGIN TRANSACTION");
    // Caught: adds and rethrows — rolls back the migration's transaction, then fails with its name.
    try {
      await connection.run(sql);
      await connection.run(
        "INSERT INTO schema_migration VALUES ($version, $name, current_timestamp::TIMESTAMP)",
        { version, name },
      );
      await connection.run("COMMIT");
    } catch (error) {
      await connection.run("ROLLBACK");
      throw new Error(`Migration ${name} failed: ${(error as Error).message}`, { cause: error });
    }
    ran.push(version);
  }
  return ran;
}
