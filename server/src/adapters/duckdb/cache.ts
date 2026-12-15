import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import {
  type DuckDBAppender,
  type DuckDBConnection,
  DuckDBInstance,
  type DuckDBType,
  type DuckDBValue,
  LIST,
  listValue,
  STRUCT,
  StatementType,
  structValue,
  VARCHAR,
} from "@duckdb/node-api";
import { QueryFailedError } from "../../domain/errors.ts";
import { log } from "../../platform/log.ts";
import type {
  Cache,
  CacheKey,
  CacheSnapshot,
  CommodityUsage,
  QueryParams,
  QueryResult,
} from "../../ports/cache.ts";
import type { CommodityRow } from "../../ports/ledger.ts";
import type { RatesBasis } from "../../ports/rates.ts";
import { INTERNAL_TABLES, SCHEMA_SQL, TABLES } from "./schema.ts";

const DEFAULT_TIMEOUT_MS = 5000;

// cache.duckdb is derived data, so it is never migrated (ADR 0015): a file built
// with a different schema is deleted and ingested again from the journal.
const SCHEMA_HASH = createHash("sha256").update(SCHEMA_SQL).digest("hex").slice(0, 16);
// No file access for any query; lock_configuration (set after the schema) stops a
// query from turning it back on.
const OPTIONS = {
  enable_external_access: "false",
  autoinstall_known_extensions: "false",
  autoload_known_extensions: "false",
};

// List columns need an explicit type: an empty list has no item type to infer.
const TAGS = LIST(STRUCT({ name: VARCHAR, value: VARCHAR }));
const ROLES = LIST(VARCHAR);
type Typed = { typed: DuckDBValue; type: DuckDBType };

/** DuckDB values to JSON-safe values: dates as YYYY-MM-DD, bigints as numbers. */
function plain(value: unknown): unknown {
  if (typeof value === "bigint") return Number(value);
  if (value instanceof Date) {
    const iso = value.toISOString();
    return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
  }
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  }
  return value;
}

function referencedParams(sql: string, params: QueryParams): Record<string, string | number> {
  const names = new Set([...sql.matchAll(/\$([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1] ?? ""));
  const bound: Record<string, string | number> = {};
  for (const name of names) {
    const value = params[name];
    if (value === undefined)
      throw new QueryFailedError(`The query uses $${name}, which has no value`);
    bound[name] = value;
  }
  return bound;
}

function failure(error: unknown): QueryFailedError {
  if (error instanceof QueryFailedError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new QueryFailedError(message.split("\n")[0] ?? message);
}

async function storedSchemaHash(connection: DuckDBConnection): Promise<string | null> {
  // Caught: recovers — a cache file without meta.schema is from an older layout; null makes open()
  // rebuild it.
  try {
    const reader = await connection.runAndReadAll("SELECT hash FROM meta.schema");
    return (reader.getRowObjectsJS()[0]?.hash as string | undefined) ?? null;
  } catch {
    return null;
  }
}

/** Opens the cache file, or rebuilds it empty when its schema is not this code's. */
async function open(path: string): Promise<{ instance: DuckDBInstance; writer: DuckDBConnection }> {
  if (path !== ":memory:" && existsSync(path)) {
    const instance = await DuckDBInstance.create(path, OPTIONS);
    const writer = await instance.connect();
    const found = await storedSchemaHash(writer);
    if (found === SCHEMA_HASH) return { instance, writer };
    writer.closeSync();
    instance.closeSync();
    log.info({ event: "cache.rebuild", path, found, expected: SCHEMA_HASH });
    await rm(path, { force: true });
    await rm(`${path}.wal`, { force: true });
  }
  const instance = await DuckDBInstance.create(path, OPTIONS);
  const writer = await instance.connect();
  await writer.run(SCHEMA_SQL);
  await writer.run("CREATE SCHEMA meta; CREATE TABLE meta.schema (hash VARCHAR NOT NULL)");
  await writer.run("INSERT INTO meta.schema VALUES ($hash)", { hash: SCHEMA_HASH });
  return { instance, writer };
}

/** `path` is a file for the server and `:memory:` (the default) for tests. */
export async function createDuckDbCache(
  options: { path?: string } = {},
): Promise<Cache & { close(): void }> {
  const { instance, writer } = await open(options.path ?? ":memory:");
  await writer.run("SET lock_configuration = true");

  async function readOnly<T>(fn: (connection: DuckDBConnection) => Promise<T>): Promise<T> {
    const connection = await instance.connect();
    try {
      await connection.run("SET search_path = 'w1'");
      return await fn(connection);
    } finally {
      connection.closeSync();
    }
  }

  async function prepareSelect(connection: DuckDBConnection, sql: string) {
    // Caught: translates — DuckDB parse and prepare errors become QueryFailedError.
    try {
      const statements = await connection.extractStatements(sql);
      if (statements.count !== 1)
        throw new QueryFailedError("A widget query must be exactly one statement");
      const prepared = await statements.prepare(0);
      if (prepared.statementType !== StatementType.SELECT) {
        throw new QueryFailedError("A widget query must be a SELECT");
      }
      return prepared;
    } catch (error) {
      throw failure(error);
    }
  }

  async function run(sql: string, params: QueryParams, timeoutMs: number): Promise<QueryResult> {
    return readOnly(async (connection) => {
      const bound = referencedParams(sql, params);
      const prepared = await prepareSelect(connection, sql);
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        connection.interrupt();
      }, timeoutMs);
      // Caught: translates — a failed or interrupted query becomes QueryFailedError.
      try {
        prepared.bind(bound);
        const reader = await prepared.runAndReadAll();
        return {
          columns: reader.columnNames(),
          rows: reader.getRowObjectsJS().map((row) => plain(row) as Record<string, unknown>),
        };
      } catch (error) {
        throw timedOut
          ? new QueryFailedError(`The query ran longer than ${timeoutMs} ms`)
          : failure(error);
      } finally {
        clearTimeout(timer);
      }
    });
  }

  async function append(table: string, rows: unknown[][]): Promise<void> {
    const appender: DuckDBAppender = await writer.createAppender(table, "staging");
    for (const row of rows) {
      for (const value of row) {
        if (value === null) appender.appendNull();
        else if (typeof value === "number") {
          if (Number.isInteger(value) && table !== "rate") appender.appendInteger(value);
          else appender.appendDouble(value);
        } else if (typeof value === "string") appender.appendVarchar(value);
        else {
          const { typed, type } = value as Typed;
          appender.appendValue(typed, type);
        }
      }
      appender.endRow();
    }
    appender.closeSync();
  }

  return {
    async revision() {
      const reader = await writer.runAndReadAll("SELECT sha FROM store.revision");
      return (reader.getRowObjectsJS()[0]?.sha as string | undefined) ?? null;
    },

    async key() {
      const reader = await writer.runAndReadAll("SELECT sha, inputs FROM store.revision");
      const row = reader.getRowObjectsJS()[0] as { sha: string; inputs: string } | undefined;
      return row ? ({ revision: row.sha, inputs: row.inputs } satisfies CacheKey) : null;
    },

    async replace(snapshot: CacheSnapshot) {
      for (const table of [...TABLES, ...INTERNAL_TABLES]) {
        await writer.run(`DELETE FROM staging.${table}`);
      }
      await append("revision", [[snapshot.key.revision, snapshot.ingestedAt, snapshot.key.inputs]]);
      await append(
        "txn",
        snapshot.txns.map((t) => [
          t.id,
          t.date,
          t.date2,
          t.status,
          t.code,
          t.description,
          t.comment,
          t.sourceFile,
          t.sourceLine,
        ]),
      );
      let postingId = 0;
      await append(
        "posting",
        snapshot.txns.flatMap((t) =>
          t.postings.map((p) => [
            ++postingId,
            t.id,
            p.date,
            p.account,
            p.commodity,
            p.amount,
            p.costCommodity,
            p.costAmount,
            p.status,
            {
              typed: listValue(
                p.tags.map((tag) => structValue({ name: tag.name, value: tag.value })),
              ),
              type: TAGS,
            },
          ]),
        ),
      );
      await append(
        "account",
        snapshot.accounts.map((a) => [
          a.name,
          a.parent,
          a.leaf,
          a.depth,
          a.type,
          { typed: listValue(a.roles), type: ROLES },
        ]),
      );
      await append(
        "commodity",
        snapshot.commodities.map((c) => [c.symbol, c.kind, c.precision]),
      );
      await append(
        "price",
        snapshot.prices.map((p) => [p.date, p.base, p.quote, p.rate, p.origin]),
      );
      await append(
        "rate",
        snapshot.rates.rows.map((r) => [r.date, r.commodity, r.currency, r.rate]),
      );
      const { keep, basis } = snapshot.rates;
      if (basis) await append("rate_basis", [[JSON.stringify(basis)]]);
      // Every table is replaced but `rate`: its rows that are still valid stay where
      // they are, and only the new ones go in (ADR 0036). Copying them through
      // staging would re-insert hundreds of thousands of rows under the primary key.
      // The swap runs on a connection of its own: other calls share `writer`, and
      // while it awaits they would run inside this open transaction.
      const swap = await instance.connect();
      await swap.run("BEGIN TRANSACTION");
      // Caught: rethrows — rolls the swap back, so readers keep the cache as it was.
      try {
        for (const table of [...TABLES, ...INTERNAL_TABLES].filter((t) => t !== "rate")) {
          await swap.run(`DELETE FROM store.${table}`);
          await swap.run(`INSERT INTO store.${table} SELECT * FROM staging.${table}`);
        }
        if (keep) {
          await swap.run(
            `DELETE FROM store.rate WHERE NOT (date < $before::DATE
               AND list_contains($commodities, commodity) AND list_contains($currencies, currency))`,
            {
              before: keep.before,
              commodities: listValue(keep.commodities),
              currencies: listValue(keep.currencies),
            },
            { before: VARCHAR, commodities: LIST(VARCHAR), currencies: LIST(VARCHAR) },
          );
        } else {
          await swap.run("DELETE FROM store.rate");
        }
        await swap.run("INSERT INTO store.rate SELECT * FROM staging.rate");
        await swap.run("COMMIT");
      } catch (error) {
        await swap.run("ROLLBACK");
        throw error;
      } finally {
        swap.closeSync();
      }
    },

    async rateBasis() {
      const reader = await writer.runAndReadAll("SELECT basis FROM store.rate_basis");
      const text = reader.getRowObjectsJS()[0]?.basis as string | undefined;
      return text === undefined ? null : (JSON.parse(text) as RatesBasis);
    },

    async valuedPairs() {
      const reader = await writer.runAndReadAll(
        "SELECT DISTINCT commodity, currency FROM store.rate ORDER BY commodity, currency",
      );
      return reader.getRowObjectsJS() as Array<{ commodity: string; currency: string }>;
    },

    async commodities() {
      const reader = await writer.runAndReadAll(
        "SELECT symbol, kind, precision FROM store.commodity ORDER BY symbol",
      );
      return reader.getRowObjectsJS() as unknown as CommodityRow[];
    },

    async latestPrices() {
      const reader = await writer.runAndReadAll(
        `SELECT base, quote, strftime(max(date), '%Y-%m-%d') AS date
         FROM store.price GROUP BY base, quote ORDER BY base, quote`,
      );
      return reader.getRowObjectsJS() as Array<{ base: string; quote: string; date: string }>;
    },

    async commodityUsage() {
      const reader = await writer.runAndReadAll(
        `SELECT commodity, strftime(min(date), '%Y-%m-%d') AS "firstDate",
           mode(cost_commodity) AS "boughtWith"
         FROM store.posting GROUP BY commodity ORDER BY commodity`,
      );
      return reader.getRowObjectsJS() as unknown as CommodityUsage[];
    },

    async span() {
      const reader = await writer.runAndReadAll(
        `SELECT strftime(min(date), '%Y-%m-%d') AS "from", strftime(max(date), '%Y-%m-%d') AS "to"
         FROM store.txn`,
      );
      const row = reader.getRowObjectsJS()[0] as { from: string | null; to: string | null };
      return row.from && row.to ? { from: row.from, to: row.to } : null;
    },

    async columns() {
      const reader = await writer.runAndReadAll(
        `SELECT table_name AS "table", column_name AS name, data_type AS type
         FROM information_schema.columns WHERE table_schema = 'w1'
         ORDER BY table_name, ordinal_position`,
      );
      const rows = reader.getRowObjectsJS() as Array<{ table: string; name: string; type: string }>;
      const tables = new Map<string, Array<{ name: string; type: string }>>();
      for (const { table, name, type } of rows) {
        const columns = tables.get(table) ?? [];
        columns.push({ name, type });
        tables.set(table, columns);
      }
      return [...tables].map(([table, columns]) => ({ table, columns }));
    },

    async accounts() {
      const reader = await writer.runAndReadAll("SELECT name FROM w1.account ORDER BY name");
      return reader.getRowObjectsJS().map((row) => String(row.name));
    },

    query: (sql, params, options) => run(sql, params, options?.timeoutMs ?? DEFAULT_TIMEOUT_MS),

    async describe(sql, params) {
      // Caught: recovers — describe() reports a query that does not run instead of throwing (see
      // the port).
      try {
        return await run(sql, params, DEFAULT_TIMEOUT_MS);
      } catch (error) {
        return { error: failure(error).message };
      }
    },

    close() {
      writer.closeSync();
      instance.closeSync();
    },
  };
}
