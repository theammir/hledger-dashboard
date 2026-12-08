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
import type { Cache, CacheSnapshot, QueryParams, QueryResult } from "../../ports/cache.ts";
import type { CommodityRow } from "../../ports/ledger.ts";
import { SCHEMA_SQL, TABLES } from "./schema.ts";

const DEFAULT_TIMEOUT_MS = 5000;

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

export async function createDuckDbCache(): Promise<Cache> {
  // No file access for any query; lock_configuration stops a query from turning it back on.
  const instance = await DuckDBInstance.create(":memory:", {
    enable_external_access: "false",
    autoinstall_known_extensions: "false",
    autoload_known_extensions: "false",
  });
  const writer = await instance.connect();
  await writer.run(SCHEMA_SQL);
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

    async replace(snapshot: CacheSnapshot) {
      for (const table of TABLES) await writer.run(`DELETE FROM staging.${table}`);
      await append("revision", [[snapshot.revision, snapshot.ingestedAt]]);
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
        "rate",
        snapshot.rates.map((r) => [r.date, r.commodity, r.currency, r.rate]),
      );
      await writer.run(
        `BEGIN TRANSACTION;
         ${TABLES.map((t) => `DELETE FROM store.${t}; INSERT INTO store.${t} SELECT * FROM staging.${t};`).join("\n")}
         COMMIT;`,
      );
    },

    async commodities() {
      const reader = await writer.runAndReadAll(
        "SELECT symbol, kind, precision FROM store.commodity ORDER BY symbol",
      );
      return reader.getRowObjectsJS() as unknown as CommodityRow[];
    },

    async span() {
      const reader = await writer.runAndReadAll(
        `SELECT strftime(min(date), '%Y-%m-%d') AS "from", strftime(max(date), '%Y-%m-%d') AS "to"
         FROM store.txn`,
      );
      const row = reader.getRowObjectsJS()[0] as { from: string | null; to: string | null };
      return row.from && row.to ? { from: row.from, to: row.to } : null;
    },

    query: (sql, params, options) => run(sql, params, options?.timeoutMs ?? DEFAULT_TIMEOUT_MS),

    async validate(sql, params) {
      await readOnly((connection) => prepareSelect(connection, sql));
      const dry = await run(
        `SELECT * FROM (${sql}) AS widget_query LIMIT 0`,
        params,
        DEFAULT_TIMEOUT_MS,
      );
      return dry.columns;
    },
  };
}
