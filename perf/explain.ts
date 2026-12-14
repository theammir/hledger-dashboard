// `make explain`: the database side of tasks/task5/spec.md. Starts the image on a
// journal, lets it ingest, copies its cache.duckdb out, and on that copy:
//   - counts the rows of every table and lists its indexes and constraints;
//   - runs every widget query of the dashboard `--repeats` times with the exact
//     parameters the server bound for the page (the server returns them), for the
//     DuckDB time alone, without HTTP;
//   - keeps the EXPLAIN ANALYZE plan of each one;
//   - times the ingest's write of the cache (the swap from staging to store) with
//     and without the primary keys, which DuckDB keeps as ART indexes.
// Results: perf/results/<sha>-<journal>-explain.{json,md}.
//
// Run: node perf/explain.ts [--journal 10y] [--repeats 5]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { DuckDBInstance } from "@duckdb/node-api";
import { journalDir, resultName } from "./lib/journal.ts";
import type { Recording } from "./lib/record.ts";
import { record } from "./lib/record.ts";
import { json } from "./lib/scenarios.ts";
import { startPerfServer } from "./lib/server.ts";
import { ms, percentile, spread } from "./lib/stats.ts";
import { RESULTS_DIR } from "./paths.ts";

const { values: args } = parseArgs({
  options: {
    journal: { type: "string", default: "10y" },
    repeats: { type: "string", default: "5" },
  },
});
const repeats = Number(args.repeats);

// ---- The cache and the queries, from a running server ----

const server = await startPerfServer({
  name: `explain-${args.journal}`,
  journal: journalDir(args.journal),
});
const version = (await json<{ sha: string }>(server, "/version")).body;
const dashboard = (
  await json<{
    widgets: Array<{ id: string; definition: { title: string; query: { sql: string } } }>;
  }>(server, "/api/dashboard")
).body;
const recording: Recording = await record(server.baseUrl);
// Every data request of the page, all time and last year, with the parameters the
// server bound for it.
const queries: Array<{
  name: string;
  range: string;
  sql: string;
  params: Record<string, string | number>;
}> = [];
for (const [range, requests] of [
  ["all time", recording.open],
  ["all time", recording.rates],
  ["last year", recording.year],
] as const) {
  for (const r of requests) {
    const id = /^\/api\/widgets\/([^/]+)\/data$/.exec(r.path)?.[1];
    const widget = dashboard.widgets.find((w) => w.id === id);
    if (!widget || !r.body) continue;
    const answer = await json<{ params: Record<string, string | number> }>(server, r.path, {
      method: "POST",
      body: r.body,
    });
    queries.push({
      name: widget.definition.title,
      range,
      sql: widget.definition.query.sql,
      params: answer.body.params,
    });
  }
}
const copy = join(server.dir, "cache");
mkdirSync(copy, { recursive: true });
await server.copyOut("/data/cache.duckdb", join(copy, "cache.duckdb"));
// Caught: recovers — there is no WAL when DuckDB checkpointed already.
await server
  .copyOut("/data/cache.duckdb.wal", join(copy, "cache.duckdb.wal"))
  .catch(() => undefined);
await server.stop();

// ---- Measurements on the copy ----

const instance = await DuckDBInstance.create(join(copy, "cache.duckdb"));
const db = await instance.connect();
const rows = async (sql: string) => (await db.runAndReadAll(sql)).getRowObjectsJS();

const tables = ["txn", "posting", "account", "commodity", "price", "rate"];
const counts: Record<string, number> = {};
for (const t of tables)
  counts[t] = Number((await rows(`SELECT count(*) AS n FROM store.${t}`))[0]?.n ?? 0);
const indexes = await rows(
  "SELECT schema_name, table_name, constraint_type, constraint_text FROM duckdb_constraints() WHERE schema_name = 'store' AND constraint_type IN ('PRIMARY KEY', 'UNIQUE')",
);
const explicitIndexes = await rows(
  "SELECT schema_name, table_name, index_name, sql FROM duckdb_indexes()",
);
const fileBytes = Number(
  (await rows("SELECT sum(total_blocks * block_size) AS b FROM pragma_database_size()"))[0]?.b ?? 0,
);

await db.run("SET search_path = 'w1'");
const timed: Array<{
  name: string;
  range: string;
  rows: number;
  p50: number;
  p95: number;
  plan: string;
}> = [];
for (const q of queries) {
  const names = new Set([...q.sql.matchAll(/\$([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1] ?? ""));
  const bound = Object.fromEntries([...names].map((n) => [n, q.params[n] ?? null]));
  const times: number[] = [];
  let count = 0;
  for (let r = 0; r < repeats + 1; r++) {
    const prepared = await db.prepare(q.sql);
    prepared.bind(bound);
    const started = performance.now();
    const reader = await prepared.runAndReadAll();
    // The first run warms DuckDB's caches and is left out, as on a server that runs.
    if (r > 0) times.push(performance.now() - started);
    count = reader.currentRowCount;
  }
  const explain = await db.prepare(`EXPLAIN ANALYZE ${q.sql}`);
  explain.bind(bound);
  const plan = (await explain.runAndReadAll())
    .getRowObjectsJS()
    .map((row) => String(row.explain_value))
    .join("\n");
  timed.push({
    name: q.name,
    range: q.range,
    rows: count,
    p50: percentile(times, 50),
    p95: percentile(times, 95),
    plan,
  });
}

// The ingest's swap from staging into store, as cache.replace runs it, timed with
// the primary keys of store (as shipped) and on tables without them.
await db.run("SET search_path = 'main'");
async function swapTimes(schema: string): Promise<number[]> {
  const times: number[] = [];
  for (let r = 0; r < repeats; r++) {
    const started = performance.now();
    await db.run(
      `BEGIN TRANSACTION;
       ${tables.map((t) => `DELETE FROM ${schema}.${t}; INSERT INTO ${schema}.${t} SELECT * FROM store_copy.${t};`).join("\n")}
       COMMIT;`,
    );
    times.push(performance.now() - started);
  }
  return times;
}
await db.run("CREATE SCHEMA store_copy");
for (const t of tables) await db.run(`CREATE TABLE store_copy.${t} AS SELECT * FROM store.${t}`);
const withKeys = await swapTimes("store");
await db.run("CREATE SCHEMA nokeys");
for (const t of tables)
  await db.run(`CREATE TABLE nokeys.${t} AS SELECT * FROM store.${t} LIMIT 0`);
const withoutKeys = await swapTimes("nokeys");
db.closeSync();
instance.closeSync();

// ---- Report ----

const result = {
  sha: version.sha,
  journal: args.journal,
  measuredAt: new Date().toISOString(),
  repeats,
  counts,
  fileBytes,
  indexes,
  explicitIndexes,
  queries: timed,
  swap: { withKeys, withoutKeys },
};
mkdirSync(RESULTS_DIR, { recursive: true });
const name = resultName(version.sha, args.journal, "explain");
writeFileSync(join(RESULTS_DIR, `${name}.json`), `${JSON.stringify(result, null, 1)}\n`);

const row = (cols: Array<string | number>) => `| ${cols.join(" | ")} |`;
const byTime = [...timed].sort((a, b) => b.p50 - a.p50);
const lines = [
  `# Database: ${args.journal} journal, commit ${version.sha.slice(0, 7)}`,
  "",
  `Measured by \`perf/explain.ts\` on a copy of the image's cache.duckdb, in DuckDB on this machine (not limited like the container). Times in ms; each query ran ${repeats} times after one warm-up.`,
  "",
  "## Rows and indexes",
  "",
  row(["Table", "Rows"]),
  row(["---", "---"]),
  ...tables.map((t) => row([`store.${t}`, counts[t] ?? 0])),
  "",
  `File size: ${Math.round(fileBytes / 1024 / 1024)} MB.`,
  "",
  "Primary keys (DuckDB keeps each as an ART index, checked and updated on every insert):",
  "",
  ...indexes.map((i) => `- \`${i.table_name}\`: ${i.constraint_text}`),
  "",
  `Explicit indexes (CREATE INDEX): ${explicitIndexes.length === 0 ? "none" : explicitIndexes.map((i) => i.index_name).join(", ")}.`,
  "",
  "## Widget queries, DuckDB time alone",
  "",
  row(["Widget", "Range", "Rows", "p50", "p95"]),
  row(["---", "---", "---", "---", "---"]),
  ...byTime.map((q) => row([q.name, q.range, q.rows, ms(q.p50), ms(q.p95)])),
  "",
  "## The ingest's swap from staging to store",
  "",
  row(["Tables", "p50", "min–max"]),
  row(["---", "---", "---"]),
  row([
    "With the primary keys (as shipped)",
    ms(spread(withKeys).median),
    `${ms(spread(withKeys).min)}–${ms(spread(withKeys).max)}`,
  ]),
  row([
    "Without keys",
    ms(spread(withoutKeys).median),
    `${ms(spread(withoutKeys).min)}–${ms(spread(withoutKeys).max)}`,
  ]),
  "",
  "## EXPLAIN ANALYZE of the three slowest queries",
  "",
  ...byTime
    .slice(0, 3)
    .flatMap((q) => [`### ${q.name} (${q.range})`, "", "```text", q.plan, "```", ""]),
];
writeFileSync(join(RESULTS_DIR, `${name}.md`), lines.join("\n"));
console.log(`wrote perf/results/${name}.md`);
