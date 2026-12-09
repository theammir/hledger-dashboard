import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DuckDBInstance } from "@duckdb/node-api";
import { createDuckDbCache } from "../src/adapters/duckdb/cache.ts";
import { QueryFailedError } from "../src/domain/errors.ts";
import type { CacheSnapshot } from "../src/ports/cache.ts";

const snapshot: CacheSnapshot = {
  key: { revision: "r1", inputs: "i1" },
  ingestedAt: "2026-01-15T12:00:00.000Z",
  txns: [
    {
      id: 1,
      date: "2025-01-03",
      date2: null,
      status: "pending",
      code: "",
      description: "Salary",
      comment: "",
      sourceFile: "2025.journal",
      sourceLine: 3,
      postings: [
        {
          account: "Assets:Bank:Checking",
          date: "2025-01-03",
          status: "pending",
          commodity: "USD",
          amount: "100.50",
          costCommodity: null,
          costAmount: null,
          tags: [{ name: "type", value: "C" }],
        },
        {
          account: "Income:Salary",
          date: "2025-01-03",
          status: "pending",
          commodity: "USD",
          amount: "-100.50",
          costCommodity: null,
          costAmount: null,
          tags: [],
        },
      ],
    },
  ],
  accounts: [
    {
      name: "Assets:Bank:Checking",
      parent: "Assets:Bank",
      leaf: "Checking",
      depth: 3,
      type: "C",
      roles: ["asset", "cash"],
    },
    {
      name: "Income:Salary",
      parent: "Income",
      leaf: "Salary",
      depth: 2,
      type: "R",
      roles: ["income"],
    },
  ],
  commodities: [
    { symbol: "USD", kind: "currency", precision: 2 },
    { symbol: "UAH", kind: "currency", precision: 2 },
  ],
  prices: [{ date: "2025-01-03", base: "USD", quote: "UAH", rate: "40", origin: "journal" }],
  rates: [{ date: "2025-01-03", commodity: "USD", currency: "UAH", rate: 40 }],
};

test("replace, revision and typed rows from the w1 views", async () => {
  const cache = await createDuckDbCache();
  assert.equal(await cache.revision(), null);
  await cache.replace(snapshot);
  assert.equal(await cache.revision(), "r1");
  const { rows, columns } = await cache.query(
    "SELECT date, account, amount, tags FROM posting WHERE account = $account",
    { account: "Assets:Bank:Checking", unused: 1 },
  );
  assert.deepEqual(columns, ["date", "account", "amount", "tags"]);
  assert.deepEqual(rows, [
    {
      date: "2025-01-03",
      account: "Assets:Bank:Checking",
      amount: 100.5,
      tags: [{ name: "type", value: "C" }],
    },
  ]);
});

test("valued_postings values amounts in the requested currency", async () => {
  const cache = await createDuckDbCache();
  await cache.replace(snapshot);
  const { rows } = await cache.query(
    "SELECT account, value, roles FROM valued_postings($currency) ORDER BY account",
    { currency: "UAH" },
  );
  assert.deepEqual(rows[0], {
    account: "Assets:Bank:Checking",
    value: 4020,
    roles: ["asset", "cash"],
  });
});

test("a second replace swaps the data atomically", async () => {
  const cache = await createDuckDbCache();
  await cache.replace(snapshot);
  await cache.replace({ ...snapshot, key: { revision: "r2", inputs: "i1" }, txns: [] });
  assert.equal(await cache.revision(), "r2");
  assert.deepEqual((await cache.query("SELECT count(*) AS n FROM posting", {})).rows, [{ n: 0 }]);
});

for (const [name, sql] of [
  ["two statements", "SELECT 1; SELECT 2"],
  [
    "a write",
    "INSERT INTO store.txn VALUES (9, DATE '2025-01-01', NULL, 'cleared', '', '', '', '', 1)",
  ],
  ["a DDL statement", "CREATE TABLE x (y INT)"],
  ["a file read", "SELECT * FROM read_text('/etc/hosts')"],
  ["a syntax error", "SELEC 1"],
  ["a missing parameter", "SELECT $nope AS x"],
] as const) {
  test(`${name} is rejected with QueryFailed`, async () => {
    const cache = await createDuckDbCache();
    await cache.replace(snapshot);
    await assert.rejects(cache.query(sql, {}), QueryFailedError);
    await assert.rejects(cache.validate(sql, {}), QueryFailedError);
    assert.equal(await cache.revision(), "r1");
  });
}

test("a runaway query is interrupted at the timeout", async () => {
  const cache = await createDuckDbCache();
  const started = Date.now();
  await assert.rejects(
    cache.query("SELECT count(*) FROM range(10000000000) a, range(1000) b", {}, { timeoutMs: 100 }),
    (error: unknown) => error instanceof QueryFailedError && /100 ms/.test(error.message),
  );
  assert.ok(Date.now() - started < 3000);
});

test("validate runs the query, so errors raised while computing rows are caught", async () => {
  const cache = await createDuckDbCache();
  await cache.replace(snapshot);
  await cache.validate("SELECT * FROM posting WHERE date >= $from", { from: "2025-01-01" });
  // Binds fine and passes with LIMIT 0; fails only once a row is cast.
  const badCast = `SELECT CAST(d AS DATE) AS d
    FROM (SELECT generate_series(DATE '2025-01-01', DATE '2025-01-03', INTERVAL 1 DAY) AS d)`;
  await assert.rejects(cache.validate(badCast, {}), QueryFailedError);
  const described = await cache.describe("SELECT 1 AS one", {});
  assert.deepEqual(described, { columns: ["one"], rows: [{ one: 1 }] });
});

test("a cache file keeps its data and key across a reopen", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cache-test-"));
  try {
    const path = join(dir, "cache.duckdb");
    const first = await createDuckDbCache({ path });
    await first.replace(snapshot);
    first.close();
    const second = await createDuckDbCache({ path });
    assert.deepEqual(await second.key(), snapshot.key);
    const postings = snapshot.txns.flatMap((t) => t.postings).length;
    const { rows } = await second.query("SELECT count(*) AS n FROM posting", {});
    assert.deepEqual(rows, [{ n: postings }]);
    second.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a cache file with another schema is deleted and starts empty", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cache-test-"));
  try {
    const path = join(dir, "cache.duckdb");
    const old = await DuckDBInstance.create(path);
    const connection = await old.connect();
    await connection.run("CREATE TABLE leftover (x INTEGER)");
    connection.closeSync();
    old.closeSync();

    const cache = await createDuckDbCache({ path });
    assert.equal(await cache.key(), null);
    await assert.rejects(cache.query("SELECT * FROM main.leftover", {}), QueryFailedError);
    await cache.replace(snapshot);
    assert.equal(await cache.revision(), "r1");
    cache.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
