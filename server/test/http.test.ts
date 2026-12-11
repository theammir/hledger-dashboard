import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createSyncRunner } from "../src/jobs/sync-runner.ts";
import type { Deps } from "../src/ports/deps.ts";
import { createTestApp } from "./support/app.ts";
import { createTestDeps, testUseCases } from "./support/deps.ts";
import { captureLogs } from "./support/logs.ts";

let deps: Deps;
let app: ReturnType<typeof createTestApp>;
let sync: ReturnType<typeof createSyncRunner>;
before(async () => {
  deps = await createTestDeps();
  const useCases = testUseCases(deps);
  sync = createSyncRunner({
    clock: deps.clock,
    run: () => useCases.sync.once(),
    record: (run) => deps.state.recordSyncRun(run),
  });
  app = createTestApp(deps, { sync });
});
const json = (body: unknown, headers: Record<string, string> = {}) => ({
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});

test("UC1: dashboard lists presets and a widget returns rows", async () => {
  const dash = await (await app.request("/api/dashboard")).json();
  assert.equal(dash.widgets.length, 8);
  assert.deepEqual(dash.currencies, ["EUR", "UAH", "USD"]);
  assert.match(dash.span.from, /^2024-01-\d\d$/);
  assert.match(dash.span.to, /^2025-12-\d\d$/);
  const id = dash.widgets[0].id;
  const res = await app.request(`/api/widgets/${id}/data`, {
    method: "POST",
    ...json({ from: "2025-01-01", to: "2025-12-31" }),
  });
  assert.equal(res.status, 200);
  assert.ok((await res.json()).rows.length > 0);
});

test("UC1: a bad request body is a 400", async () => {
  const dash = await (await app.request("/api/dashboard")).json();
  const res = await app.request(`/api/widgets/${dash.widgets[0].id}/data`, {
    method: "POST",
    ...json({ from: "yesterday", to: "2025-12-31", bucket: "fortnight" }),
  });
  assert.equal(res.status, 400);
  assert.deepEqual((await res.json()).errors.map((e: { path: string }) => e.path).sort(), [
    "bucket",
    "from",
  ]);
});

test("UC2: drill-down parameter is passed through", async () => {
  const dash = await (await app.request("/api/dashboard")).json();
  const spending = dash.widgets.find(
    (w: { definition: { title: string } }) => w.definition.title === "Spending",
  );
  const res = await app.request(`/api/widgets/${spending.id}/data`, {
    method: "POST",
    ...json({
      from: "2025-01-01",
      to: "2025-12-31",
      params: { prefix: "Expenses:Food" },
    }),
  });
  assert.equal((await res.json()).rows.length, 2);
});

test("UC3: switching to an asset is 422, to a currency is 200, a stale version is 409", async () => {
  const { settings } = await (await app.request("/api/dashboard")).json();
  const put = (body: unknown) =>
    app.request("/api/settings/main-currency", { method: "PUT", ...json(body) });
  assert.equal((await put({ currency: "VOO", version: settings.version })).status, 422);
  assert.equal((await put({ currency: "EUR", version: settings.version })).status, 200);
  assert.equal((await put({ currency: "UAH", version: settings.version })).status, 409);
  assert.equal((await put({ currency: "UAH", version: settings.version + 1 })).status, 200);
});

test("UC4: create, update, stale update, delete", async () => {
  const definition = {
    title: "Count",
    query: { sql: "SELECT count(*) AS n FROM txn" },
    view: { echarts: { graphic: [{ type: "text", style: { text: "n" } }] } },
  };
  const grid = { x: 0, y: 30, w: 4, h: 2 };
  const sectionId = (await (await app.request("/api/dashboard")).json()).sections[0].id;
  const created = await app.request("/api/widgets", {
    method: "POST",
    ...json({ sectionId, definition, grid }),
  });
  assert.equal(created.status, 201);
  const w = await created.json();
  const bad = await app.request("/api/widgets", {
    method: "POST",
    ...json({ sectionId, definition: { ...definition, query: { sql: "DROP TABLE txn" } }, grid }),
  });
  assert.equal(bad.status, 422);
  const problem = await bad.json();
  assert.equal(problem.code, "validation");
  assert.equal(problem.errors[0].check, "rows.query-failed");
  const updated = await app.request(`/api/widgets/${w.id}`, {
    method: "PUT",
    ...json({ sectionId, definition, grid: { ...grid, x: 4 }, version: 1 }),
  });
  assert.equal(updated.status, 200);
  assert.equal(
    (
      await app.request(`/api/widgets/${w.id}`, {
        method: "PUT",
        ...json({ sectionId, definition, grid, version: 1 }),
      })
    ).status,
    409,
  );
  assert.equal(
    (await app.request(`/api/widgets/${w.id}?version=2`, { method: "DELETE" })).status,
    204,
  );
  assert.equal(
    (
      await app.request(`/api/widgets/${w.id}/data`, {
        method: "POST",
        ...json({ from: "2025-01-01", to: "2025-12-31" }),
      })
    ).status,
    404,
  );
});

test("UC5 + AC4: a save is one traced process from request to ingest", async () => {
  const processId = "01a24e71-611d-7e1f-ac94-163827fb42b1";
  const file = await (await app.request("/api/journal/files/2025.journal")).json();
  const logs = captureLogs();
  let res: Response;
  try {
    res = await app.request("/api/journal/files/2025.journal", {
      method: "PUT",
      ...json(
        {
          content: `${file.content}\n2025-12-31 * Tea\n    Expenses:Food:Restaurants  50 UAH\n    Assets:Cash\n`,
        },
        { "If-Match": file.revision, "X-Process-Id": processId },
      ),
    });
  } finally {
    logs.restore();
  }
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-process-id"), processId);
  const events = logs.lines.map((l) => l.event);
  assert.ok(
    events.includes("journal.save.done") &&
      events.includes("ingest.done") &&
      events.includes("http.request"),
    String(events),
  );
  assert.deepEqual(
    logs.lines.filter((l) => l.processId !== processId),
    [],
  );
});

test("UC5: stale If-Match is 409, a missing If-Match is 400, a broken journal is 422, traversal is 404", async () => {
  const file = await (await app.request("/api/journal/files/2024.journal")).json();
  const put = (path: string, headers: Record<string, string>, content = file.content) =>
    app.request(`/api/journal/files/${path}`, { method: "PUT", ...json({ content }, headers) });
  assert.equal((await put("2024.journal", { "If-Match": "stale" })).status, 409);
  assert.equal((await put("2024.journal", {})).status, 400);
  const broken = await put(
    "2024.journal",
    { "If-Match": file.revision },
    "2024-01-01 x\n    A  1 UAH\n    B  2 UAH\n",
  );
  assert.equal(broken.status, 422);
  assert.equal((await broken.json()).details.file, "2024.journal");
  assert.equal((await put("..%2Fpackage.json", { "If-Match": file.revision })).status, 404);
  assert.equal((await app.request("/api/journal/files/..%2Fpackage.json")).status, 404);
});

test("UC6: sync is accepted and recorded", async () => {
  const res = await app.request("/api/sync", { method: "POST" });
  assert.equal(res.status, 202);
  await sync.idle();
  const runs = await (await app.request("/api/sync/runs")).json();
  assert.equal(runs[0].outcome, "skipped");
});

test("UC7: saving a price source fetches its prices and notifies SSE subscribers", async () => {
  const stream = await app.request("/api/events");
  const reader = stream.body?.getReader();
  const saved = await app.request("/api/prices/sources/EUR", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ source: "yahoo", quote: "UAH", ticker: "EURUAH=X", version: null }),
  });
  assert.equal(saved.status, 200);
  assert.ok(((await saved.json()) as { added: number }).added > 0);
  const chunk = new TextDecoder().decode((await reader?.read())?.value);
  assert.match(chunk, /event: rates/);
  await reader?.cancel();
});
