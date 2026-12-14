// The same contract for both state stores: in memory (stage A, unit tests) and
// state.duckdb (stage B). DuckDB-only behaviour (restarts, migrations) follows.
import assert from "node:assert/strict";
import { copyFile, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import { DuckDBInstance } from "@duckdb/node-api";
import { migrate } from "../src/adapters/duckdb/migrate.ts";
import { createDuckDbState } from "../src/adapters/duckdb/state.ts";
import { createMemoryState } from "../src/adapters/memory/state.ts";
import { ConflictError, NotFoundError } from "../src/domain/errors.ts";
import { WidgetDefinitionSchema } from "../src/domain/widget.ts";
import type { AssistRun, StateStore, SyncRun } from "../src/ports/state.ts";
import { fixedClock } from "./support/clock.ts";

const definition = WidgetDefinitionSchema.parse({
  title: "W",
  query: { sql: "SELECT 1" },
  view: { echarts: {} },
});
const grid = { x: 0, y: 0, w: 4, h: 2 };
/** The first section of a store, created if there is none: widgets need one (ADR 0019). */
const sectionOf = async (s: StateStore) =>
  (await s.listSections())[0]?.id ?? (await s.insertSection({ title: "S", collapsed: false })).id;
const clock = fixedClock("2026-01-15");
const options = { clock, defaultCurrency: "UAH" };
/** A structure step over a test folder of migrations. */
const step = (dir: URL) => ({ name: "structure", dir, table: "schema_migration" });

const dir = await mkdtemp(join(tmpdir(), "state-test-"));
after(() => rm(dir, { recursive: true, force: true }));
let files = 0;
const nextFile = () => join(dir, `state-${++files}.duckdb`);

const stores: Record<string, () => Promise<StateStore>> = {
  memory: async () => createMemoryState(options),
  duckdb: () => createDuckDbState({ ...options, path: nextFile() }),
};

const run = (n: number, outcome: SyncRun["outcome"] = "ok"): SyncRun => ({
  processId: `0193a000-0000-7000-8000-00000000000${n}`,
  trigger: "poll",
  causedBy: n > 1 ? ["0193a000-0000-7000-8000-0000000000aa"] : [],
  startedAt: `2026-01-15T10:0${n}:00.000Z`,
  finishedAt: `2026-01-15T10:0${n}:01.000Z`,
  outcome,
  revision: outcome === "failed" ? null : "abc",
  errorCode: outcome === "failed" ? "unavailable" : null,
});

for (const [name, create] of Object.entries(stores)) {
  describe(`${name} state store`, () => {
    test("settings start from the default currency and need the current version", async () => {
      const s = await create();
      const prices = { pricesFile: "prices.journal" };
      assert.deepEqual(await s.getSettings(), { mainCurrency: "UAH", ...prices, version: 1 });
      const next = await s.saveSettings({ mainCurrency: "USD" }, 1);
      assert.deepEqual(next, { mainCurrency: "USD", ...prices, version: 2 });
      await assert.rejects(s.saveSettings({ mainCurrency: "EUR" }, 1), ConflictError);
      const moved = await s.saveSettings({ pricesFile: "p/rates.journal" }, 2);
      assert.deepEqual(moved, { mainCurrency: "USD", pricesFile: "p/rates.journal", version: 3 });
    });

    test("price sources: create once, versioned updates and deletes", async () => {
      const s = await create();
      const usd = { commodity: "USD", source: "yahoo", quote: "UAH", ticker: "USDUAH=X" };
      const created = await s.savePriceSource(usd, null);
      assert.deepEqual({ ...created, updatedAt: "" }, { ...usd, version: 1, updatedAt: "" });
      await assert.rejects(s.savePriceSource(usd, null), ConflictError);
      const manual = await s.savePriceSource(
        { commodity: "USD", source: "manual", quote: null, ticker: null },
        1,
      );
      assert.equal(manual.version, 2);
      await assert.rejects(s.savePriceSource(usd, 1), ConflictError);
      await assert.rejects(s.savePriceSource({ ...usd, commodity: "EUR" }, 1), NotFoundError);
      assert.deepEqual(await s.listPriceSources(), [manual]);
      await assert.rejects(s.deletePriceSource("USD", 1), ConflictError);
      await s.deletePriceSource("USD", 2);
      await assert.rejects(s.deletePriceSource("USD", 2), NotFoundError);
      assert.deepEqual(await s.listPriceSources(), []);
    });

    test("pending prices can be deleted once they are in the journal", async () => {
      const s = await create();
      const a = { date: "2026-01-14", base: "USD", quote: "UAH", rate: "41" };
      const b = { date: "2026-01-15", base: "USD", quote: "UAH", rate: "42" };
      await s.addPendingPrices([{ ...b, source: "yahoo" }, a]);
      assert.deepEqual(await s.pendingPrices(), [a, b]);
      await s.deletePendingPrices([{ ...a, rate: "anything" }]);
      assert.deepEqual(await s.pendingPrices(), [b]);
      await s.deletePendingPrices([]);
      assert.deepEqual(await s.pendingPrices(), [b]);
    });

    test("widgets: versions, stale writes and missing ids", async () => {
      const s = await create();
      const w = await s.insertWidget({
        sectionId: await sectionOf(s),
        definition,
        grid,
        origin: "user",
      });
      assert.equal(w.version, 1);
      assert.match(w.id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f-]{21}$/);
      assert.equal(w.updatedAt, clock.now().toISOString());
      assert.deepEqual(await s.getWidget(w.id), w);
      const moved = await s.updateWidget(
        w.id,
        { sectionId: w.sectionId, definition, grid: { ...grid, x: 2 } },
        1,
      );
      assert.equal(moved.version, 2);
      assert.equal(moved.grid.x, 2);
      await assert.rejects(
        s.updateWidget(w.id, { sectionId: w.sectionId, definition, grid }, 1),
        ConflictError,
      );
      await assert.rejects(s.deleteWidget(w.id, 1), ConflictError);
      await s.deleteWidget(w.id, 2);
      await assert.rejects(s.getWidget(w.id), NotFoundError);
      await assert.rejects(
        s.updateWidget(w.id, { sectionId: w.sectionId, definition, grid }, 2),
        NotFoundError,
      );
      await assert.rejects(s.deleteWidget(w.id, 2), NotFoundError);
    });

    test("sections: page order, versions, and no delete while widgets are in it", async () => {
      const s = await create();
      const a = await s.insertSection({ title: "A", collapsed: false });
      const b = await s.insertSection({ title: "B", collapsed: true });
      assert.deepEqual(
        (await s.listSections()).map((x) => [x.title, x.position, x.collapsed]),
        [
          ["A", 1, false],
          ["B", 2, true],
        ],
      );
      const moved = await s.updateSection(
        b.id,
        { title: "B2", collapsed: false, position: 0.5 },
        1,
      );
      assert.equal(moved.version, 2);
      assert.deepEqual(
        (await s.listSections()).map((x) => x.title),
        ["B2", "A"],
      );
      await assert.rejects(
        s.updateSection(b.id, { title: "x", collapsed: false, position: 1 }, 1),
        ConflictError,
      );
      const w = await s.insertWidget({ sectionId: a.id, definition, grid, origin: "user" });
      assert.equal(w.sectionId, a.id);
      await assert.rejects(s.deleteSection(a.id, 1), /still has widgets/);
      await s.deleteWidget(w.id, 1);
      await s.deleteSection(a.id, 1);
      await assert.rejects(s.deleteSection(a.id, 1), NotFoundError);
      assert.equal((await s.listSections()).length, 1);
    });

    test("widgets are listed in creation order", async () => {
      const s = await create();
      const a = await s.insertWidget({
        sectionId: await sectionOf(s),
        definition,
        grid,
        origin: "preset",
      });
      const b = await s.insertWidget({
        sectionId: await sectionOf(s),
        definition,
        grid,
        origin: "user",
      });
      assert.deepEqual(
        (await s.listWidgets()).map((w) => w.id),
        [a.id, b.id],
      );
    });

    test("pending prices are deduplicated by (date, base, quote)", async () => {
      const s = await create();
      const row = { date: "2026-01-15", base: "USD", quote: "UAH", rate: "41.5" };
      assert.equal(await s.addPendingPrices([row, row]), 1);
      assert.equal(await s.addPendingPrices([{ ...row, rate: "42" }]), 0);
      assert.equal(await s.addPendingPrices([]), 0);
      assert.deepEqual(await s.pendingPrices(), [row]);
    });

    test("sync runs come back newest first", async () => {
      const s = await create();
      await s.recordSyncRun(run(1));
      await s.recordSyncRun(run(2, "failed"));
      const runs = await s.syncRuns(10);
      assert.deepEqual(runs, [run(2, "failed"), run(1)]);
      assert.deepEqual(await s.syncRuns(1), [run(2, "failed")]);
    });

    test("assist runs come back newest first, with a missing cost as null", async () => {
      const s = await create();
      const first: AssistRun = {
        processId: "0193a000-0000-7000-8000-000000000001",
        startedAt: "2026-01-15T10:01:00.000Z",
        durationMs: 4200,
        model: "openai/gpt-oss-120b",
        sectionId: "s1",
        outcome: "proposed",
        rounds: 3,
        failedProposals: 1,
        rejectedChecks: { "draw.series-drew-nothing": 1 },
        promptTokens: 12000,
        completionTokens: 900,
        cost: 0.00123,
        errorCode: null,
      };
      const second: AssistRun = {
        ...first,
        processId: "0193a000-0000-7000-8000-000000000002",
        startedAt: "2026-01-15T10:02:00.000Z",
        outcome: "failed",
        cost: null,
        errorCode: "unavailable",
      };
      await s.recordAssistRun(first);
      await s.recordAssistRun(second);
      assert.deepEqual(await s.assistRuns(10), [second, first]);
      assert.deepEqual(await s.assistRuns(1), [second]);
    });
  });
}

describe("state.duckdb across restarts", () => {
  test("widgets, settings and pending prices survive a reopen (AC6)", async () => {
    const path = nextFile();
    const first = await createDuckDbState({ ...options, path });
    const w = await first.insertWidget({
      sectionId: await sectionOf(first),
      definition,
      grid,
      origin: "user",
    });
    await first.saveSettings({ mainCurrency: "EUR" }, 1);
    const price = { date: "2026-01-15", base: "USD", quote: "UAH", rate: "41" };
    await first.addPendingPrices([price]);
    first.close();

    const second = await createDuckDbState({ ...options, path });
    assert.deepEqual(await second.getWidget(w.id), w);
    assert.deepEqual(await second.getSettings(), {
      mainCurrency: "EUR",
      pricesFile: "prices.journal",
      version: 2,
    });
    assert.deepEqual(await second.pendingPrices(), [price]);
    second.close();
  });

  test("migrations run once, in order, and a newer database is refused", async () => {
    const migrations = await mkdtemp(join(dir, "migrations-"));
    const url = pathToFileURL(`${migrations}/`);
    await writeFile(join(migrations, "0001-a.sql"), "CREATE TABLE a (x INTEGER);");
    await writeFile(join(migrations, "notes.txt"), "not a migration");
    const instance = await DuckDBInstance.create(":memory:");
    const connection = await instance.connect();

    assert.deepEqual(await migrate(connection, step(url)), [1]);
    assert.deepEqual(await migrate(connection, step(url)), []);

    await writeFile(join(migrations, "0002-b.sql"), "INSERT INTO a VALUES (1);");
    assert.deepEqual(await migrate(connection, step(url)), [2]);

    await writeFile(join(migrations, "0003-broken.sql"), "INSERT INTO a VALUES (2); SELEC;");
    await assert.rejects(migrate(connection, step(url)), /0003-broken.sql failed/);
    const rows = await connection.runAndReadAll("SELECT count(*)::INTEGER AS n FROM a");
    assert.equal(rows.getRowObjectsJS()[0]?.n, 1, "a failed migration is rolled back");

    await rm(join(migrations, "0003-broken.sql"));
    await connection.run("INSERT INTO schema_migration VALUES (9, '0009-x.sql', now())");
    await assert.rejects(migrate(connection, step(url)), /migration 9, newer than this server/);
    connection.closeSync();
    instance.closeSync();
  });

  test("0003 drops the pending prices the stage A stand-in left, keeps fetched ones", async () => {
    const real = new URL("../migrations/state/", import.meta.url);
    const migrations = await mkdtemp(join(dir, "migrations-"));
    for (const name of ["0001-initial.sql", "0002-price-sources.sql"]) {
      await copyFile(new URL(name, real), join(migrations, name));
    }
    const url = pathToFileURL(`${migrations}/`);
    const instance = await DuckDBInstance.create(":memory:");
    const connection = await instance.connect();
    await migrate(connection, step(url));
    await connection.run(
      `INSERT INTO pending_price VALUES
         ('2026-12-01', 'USD', 'UAH', '41.50', NULL, now()),
         ('2026-12-02', 'USD', 'UAH', '43.70', 'yahoo', now())`,
    );

    await copyFile(
      new URL("0003-drop-stub-prices.sql", real),
      join(migrations, "0003-drop-stub-prices.sql"),
    );
    assert.deepEqual(await migrate(connection, step(url)), [3]);
    const rows = await connection.runAndReadAll("SELECT rate FROM pending_price");
    assert.deepEqual(rows.getRowObjectsJS(), [{ rate: "43.70" }]);
    connection.closeSync();
    instance.closeSync();
  });

  test("0004 puts the widgets of a dashboard from before sections into one, in place", async () => {
    const real = new URL("../migrations/state/", import.meta.url);
    const migrations = await mkdtemp(join(dir, "migrations-"));
    const names = ["0001-initial.sql", "0002-price-sources.sql", "0003-drop-stub-prices.sql"];
    for (const name of names) await copyFile(new URL(name, real), join(migrations, name));
    const url = pathToFileURL(`${migrations}/`);
    const instance = await DuckDBInstance.create(":memory:");
    const connection = await instance.connect();
    await migrate(connection, step(url));
    await connection.run(
      `INSERT INTO widget VALUES (uuidv7(), $d, '{"x":1,"y":2,"w":3,"h":4}', 'preset', 1, now())`,
      { d: JSON.stringify(definition) },
    );

    await copyFile(new URL("0004-sections.sql", real), join(migrations, "0004-sections.sql"));
    assert.deepEqual(await migrate(connection, step(url)), [4]);
    const rows = await connection.runAndReadAll(
      `SELECT s.title, s.collapsed, w.grid FROM widget w JOIN section s ON s.id = w.section_id`,
    );
    assert.deepEqual(rows.getRowObjectsJS(), [
      { title: "Dashboard", collapsed: false, grid: '{"x":1,"y":2,"w":3,"h":4}' },
    ]);
    connection.closeSync();
    instance.closeSync();
  });

  test("0004 on a new database creates no section; the presets bring theirs", async () => {
    const path = nextFile();
    const state = await createDuckDbState({ ...options, path });
    assert.deepEqual(await state.listSections(), []);
    state.close();
  });

  test("each step records its own versions, numbered on its own", async () => {
    const structure = await mkdtemp(join(dir, "structure-"));
    const data = await mkdtemp(join(dir, "data-"));
    await writeFile(join(structure, "0001-a.sql"), "CREATE TABLE a (x INTEGER);");
    await writeFile(join(data, "0001-fill-a.sql"), "INSERT INTO a VALUES (1);");
    const instance = await DuckDBInstance.create(":memory:");
    const connection = await instance.connect();
    const dataStep = { name: "data", dir: pathToFileURL(`${data}/`), table: "data_migration" };

    assert.deepEqual(await migrate(connection, step(pathToFileURL(`${structure}/`))), [1]);
    assert.deepEqual(await migrate(connection, dataStep), [1], "data 0001 is not structure 0001");
    assert.deepEqual(await migrate(connection, dataStep), []);
    const rows = await connection.runAndReadAll("SELECT name FROM data_migration");
    assert.deepEqual(rows.getRowObjectsJS(), [{ name: "0001-fill-a.sql" }]);
    await assert.rejects(
      migrate(connection, { ...dataStep, table: "x; DROP TABLE a" }),
      /Bad migration table name/,
    );
    connection.closeSync();
    instance.closeSync();
  });

  test("the deferred steps run after opening; one failing does not stop the other", async () => {
    const structure = await mkdtemp(join(dir, "structure-"));
    const data = await mkdtemp(join(dir, "data-"));
    const index = await mkdtemp(join(dir, "index-"));
    const real = new URL("../migrations/state/", import.meta.url);
    for (const name of await readdir(real)) {
      if (name.endsWith(".sql")) await copyFile(new URL(name, real), join(structure, name));
    }
    await writeFile(join(data, "0001-broken.sql"), "UPDATE no_such_table SET x = 1;");
    await writeFile(
      join(index, "0001-widget-origin.sql"),
      "CREATE INDEX w_origin ON widget (origin);",
    );
    const state = await createDuckDbState({
      ...options,
      path: nextFile(),
      steps: {
        structure: step(pathToFileURL(`${structure}/`)),
        deferred: [
          { name: "data", dir: pathToFileURL(`${data}/`), table: "data_migration" },
          { name: "index", dir: pathToFileURL(`${index}/`), table: "index_migration" },
        ],
      },
    });
    const section = await state.insertSection({ title: "S", collapsed: false });

    const [dataResult, indexResult] = await state.runDeferredMigrations();
    assert.equal(dataResult?.ok, false);
    assert.match(dataResult?.ok === false ? dataResult.error.message : "", /0001-broken.sql/);
    assert.deepEqual(indexResult, { step: "index", ok: true, applied: [1] });
    assert.deepEqual(
      (await state.listSections()).map((s) => s.id),
      [section.id],
      "the store still works after a failed deferred step",
    );
    const again = await state.runDeferredMigrations();
    assert.equal(again[0]?.ok, false, "the failed step is tried again");
    assert.deepEqual(again[1], { step: "index", ok: true, applied: [] });
    state.close();
  });

  test("the real deferred folders hold only well-named migrations", async () => {
    for (const folder of ["state-data", "state-index"]) {
      const names = await readdir(new URL(`../migrations/${folder}/`, import.meta.url));
      for (const name of names.filter((n) => n.endsWith(".sql"))) {
        assert.match(name, /^\d{4}-[a-z0-9-]+\.sql$/, `${folder}/${name}`);
      }
    }
  });
});
