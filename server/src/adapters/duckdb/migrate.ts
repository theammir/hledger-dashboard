// Forward-only migrations for state.duckdb (ADR 0015), in the steps of ADR 0034.
// Files are named `NNNN-<slug>.sql`; each one runs in its own transaction and is
// recorded in its step's table, so reopening the database applies only the new
// files. Each step numbers its files on its own.
import { readdir, readFile } from "node:fs/promises";
import type { DuckDBConnection } from "@duckdb/node-api";

const MIGRATIONS = new URL("../../../migrations/", import.meta.url);

export interface MigrationStep {
  /** For logs and errors. */
  name: string;
  dir: URL;
  /** Where the applied versions of this step are recorded. */
  table: string;
}

/**
 * Step 1, structure: runs before the server listens. The six files from before ADR
 * 0034 stay here, since they are recorded in `schema_migration` on every database.
 */
export const STRUCTURE: MigrationStep = {
  name: "structure",
  dir: new URL("state/", MIGRATIONS),
  table: "schema_migration",
};

/** Step 3, data updates: backfills and clean-ups, after the server listens. */
export const DATA: MigrationStep = {
  name: "data",
  dir: new URL("state-data/", MIGRATIONS),
  table: "data_migration",
};

/** Step 4, indexes: `CREATE INDEX`, after the server listens. */
export const INDEXES: MigrationStep = {
  name: "index",
  dir: new URL("state-index/", MIGRATIONS),
  table: "index_migration",
};

const FILE = /^(\d{4})-[a-z0-9-]+\.sql$/;
const TABLE = /^[a-z_]+$/;

/** Applies the step's missing migrations in order; returns the versions it applied. */
export async function migrate(
  connection: DuckDBConnection,
  step: MigrationStep,
): Promise<number[]> {
  // The table name is put into SQL text, so only a plain identifier is accepted.
  if (!TABLE.test(step.table)) throw new Error(`Bad migration table name: ${step.table}`);
  await connection.run(
    `CREATE TABLE IF NOT EXISTS ${step.table} (
       version INTEGER PRIMARY KEY, name VARCHAR NOT NULL, applied_at TIMESTAMP NOT NULL)`,
  );
  const done = await connection.runAndReadAll(`SELECT version FROM ${step.table}`);
  const applied = new Set(done.getRowObjectsJS().map((row) => Number(row.version)));

  const files = (await readdir(step.dir)).filter((name) => FILE.test(name)).sort();
  const versions = files.map((name) => Number(name.slice(0, 4)));
  if (new Set(versions).size !== versions.length) {
    throw new Error(`Two migrations in ${step.dir.pathname} share a number`);
  }
  const newest = Math.max(0, ...versions);
  const unknown = [...applied].filter((v) => v > newest);
  if (unknown.length > 0) {
    // A newer server wrote this file; running older code on it would misread it.
    throw new Error(
      `The database has ${step.name} migration ${Math.max(...unknown)}, newer than this server`,
    );
  }

  const ran: number[] = [];
  for (const [i, name] of files.entries()) {
    const version = versions[i] ?? 0;
    if (applied.has(version)) continue;
    const sql = await readFile(new URL(name, step.dir), "utf8");
    await connection.run("BEGIN TRANSACTION");
    // Caught: adds and rethrows — rolls back the migration's transaction, then fails with its name.
    try {
      await connection.run(sql);
      await connection.run(
        `INSERT INTO ${step.table} VALUES ($version, $name, current_timestamp::TIMESTAMP)`,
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
