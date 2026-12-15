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
  rates: {
    keep: null,
    rows: [{ date: "2025-01-03", commodity: "USD", currency: "UAH", rate: 40 }],
    basis: null,
  },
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

function txn(
  id: number,
  date: string,
  commodity: string,
  amount: string,
): CacheSnapshot["txns"][number] {
  const leg = (account: string, value: string) => ({
    account,
    date,
    status: "pending" as const,
    commodity,
    amount: value,
    costCommodity: null,
    costAmount: null,
    tags: [],
  });
  return {
    id,
    date,
    date2: null,
    status: "pending",
    code: "",
    description: "Probe",
    comment: "",
    sourceFile: "2025.journal",
    sourceLine: id,
    postings: [leg("Assets:Bank:Checking", amount), leg("Income:Salary", `-${amount}`)],
  };
}

test("valued_postings multiplies by the rate of the posting's own date and drops postings without one", async () => {
  const cache = await createDuckDbCache();
  await cache.replace({
    ...snapshot,
    txns: [
      ...snapshot.txns,
      txn(2, "2025-01-03", "EUR", "2"),
      // USD has a rate only on 2025-01-03, so this posting has no value and is left out.
      txn(3, "2025-01-04", "USD", "7"),
    ],
    rates: {
      ...snapshot.rates,
      rows: [
        ...snapshot.rates.rows,
        { date: "2025-01-03", commodity: "EUR", currency: "UAH", rate: 45 },
      ],
    },
  });
  const { rows } = await cache.query(
    "SELECT account, commodity, value, roles FROM valued_postings($currency) ORDER BY account, commodity",
    { currency: "UAH" },
  );
  assert.deepEqual(rows, [
    { account: "Assets:Bank:Checking", commodity: "EUR", value: 90, roles: ["asset", "cash"] },
    { account: "Assets:Bank:Checking", commodity: "USD", value: 4020, roles: ["asset", "cash"] },
    { account: "Income:Salary", commodity: "EUR", value: -90, roles: ["income"] },
    { account: "Income:Salary", commodity: "USD", value: -4020, roles: ["income"] },
  ]);
  const none = await cache.query("SELECT count(*) AS n FROM valued_postings('EUR')", {});
  assert.deepEqual(none.rows, [{ n: 0 }]);
});

test("a second replace swaps the data atomically", async () => {
  const cache = await createDuckDbCache();
  await cache.replace(snapshot);
  await cache.replace({ ...snapshot, key: { revision: "r2", inputs: "i1" }, txns: [] });
  assert.equal(await cache.revision(), "r2");
  assert.deepEqual((await cache.query("SELECT count(*) AS n FROM posting", {})).rows, [{ n: 0 }]);
});

test("a replace keeps the rates `keep` names, adds the new ones and stores the basis", async () => {
  const cache = await createDuckDbCache();
  const rate = (date: string, commodity: string, currency: string, value: number) => ({
    date,
    commodity,
    currency,
    rate: value,
  });
  const basis = { from: "2025-01-01", to: "2025-01-03", commodities: [], currencies: [], days: {} };
  await cache.replace({
    ...snapshot,
    rates: {
      keep: null,
      rows: [
        rate("2025-01-01", "USD", "UAH", 40),
        rate("2025-01-02", "USD", "UAH", 41),
        rate("2025-01-01", "EUR", "UAH", 44),
        rate("2025-01-01", "USD", "EUR", 0.9),
      ],
      basis,
    },
  });
  assert.deepEqual(await cache.rateBasis(), basis);
  const next = { ...basis, to: "2025-01-04" };
  await cache.replace({
    ...snapshot,
    key: { revision: "r2", inputs: "i1" },
    rates: {
      keep: { before: "2025-01-02", commodities: ["USD"], currencies: ["UAH"] },
      rows: [rate("2025-01-02", "USD", "UAH", 42), rate("2025-01-03", "USD", "UAH", 43)],
      basis: next,
    },
  });
  const { rows } = await cache.query(
    "SELECT date, commodity, currency, rate FROM rate ORDER BY date, commodity, currency",
    {},
  );
  // EUR and the EUR currency are not kept; USD in UAH is kept before 2025-01-02 only.
  assert.deepEqual(rows, [
    rate("2025-01-01", "USD", "UAH", 40),
    rate("2025-01-02", "USD", "UAH", 42),
    rate("2025-01-03", "USD", "UAH", 43),
  ]);
  assert.deepEqual(await cache.rateBasis(), next);
  assert.deepEqual(await cache.valuedPairs(), [{ commodity: "USD", currency: "UAH" }]);
  assert.deepEqual(
    (await cache.columns()).map((t) => t.table).filter((t) => t.includes("basis")),
    [],
    "widgets do not see the basis",
  );
});

for (const [name, sql, message] of [
  ["two statements", "SELECT 1; SELECT 2", /exactly one statement/],
  [
    "a write",
    "INSERT INTO store.rate VALUES (DATE '2025-01-01', 'USD', 'UAH', 1)",
    /must be a SELECT/,
  ],
  ["a DDL statement", "CREATE TABLE x (y INT)", /must be a SELECT/],
  ["a file read", "SELECT * FROM read_text('/etc/hosts')", /file system operations are disabled/],
  ["a syntax error", "SELEC 1", /syntax error/i],
  ["a missing parameter", "SELECT $nope AS x", /nope/],
] as const) {
  test(`${name} is rejected with QueryFailed`, async () => {
    const cache = await createDuckDbCache();
    await cache.replace(snapshot);
    await assert.rejects(
      cache.query(sql, {}),
      (error: unknown) => error instanceof QueryFailedError && message.test(error.message),
    );
    const described = await cache.describe(sql, {});
    assert.match("error" in described ? described.error : "", message);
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

test("a check runs the query in full, so errors raised while computing rows are caught", async () => {
  const cache = await createDuckDbCache();
  await cache.replace(snapshot);
  // Binds fine and passes with LIMIT 0; fails only once a row is cast.
  const badCast = `SELECT CAST(d AS DATE) AS d
    FROM (SELECT generate_series(DATE '2025-01-01', DATE '2025-01-03', INTERVAL 1 DAY) AS d)`;
  const failed = await cache.describe(badCast, {});
  assert.match("error" in failed ? failed.error : "", /Conversion Error/);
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
