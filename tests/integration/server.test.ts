// Integration tests (ADR 0030): the started server, over HTTP, with its real
// dependencies — DuckDB files and their migrations, a git remote, hledger. Only
// pricehist is faked. Scenarios I1 and I2 of tasks/task3/spec.md, and I3 for the
// start-up of ADR 0034 and the /version of ADR 0033.
import assert from "node:assert/strict";
import { randomUUIDv7 } from "node:crypto";
import { after, before, test } from "node:test";
import { type RunningServer, startServer } from "../support/server.ts";

let server: RunningServer;
before(async () => {
  server = await startServer("integration");
});
after(async () => {
  await server?.stop();
});

async function api<T>(
  path: string,
  init: RequestInit & { processId?: string } = {},
): Promise<{ status: number; body: T; headers: Headers }> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("content-type", "application/json");
  if (init.processId) headers.set("x-process-id", init.processId);
  const response = await fetch(`${server.baseUrl}/api${path}`, { ...init, headers });
  const text = await response.text();
  return {
    status: response.status,
    body: (text ? JSON.parse(text) : null) as T,
    headers: response.headers,
  };
}

interface Dashboard {
  revision: string;
  settings: { mainCurrency: string; version: number };
  widgets: Array<{ id: string; version: number }>;
}
interface SyncRun {
  processId: string;
  causedBy: string[];
  startedAt: string;
  finishedAt: string;
  outcome: "ok" | "skipped" | "failed";
  revision: string | null;
}

const TRANSACTION = (date: string, payee: string, amount: number) =>
  `\n${date} * ${payee}\n    Expenses:Food  ${amount} UAH\n    Assets:Bank:Checking\n`;

test("I1: widgets and settings survive a restart, and the same revision is not ingested again", async () => {
  const before = await api<Dashboard>("/dashboard");
  assert.equal(before.status, 200);
  assert.ok(before.body.widgets.length > 0, "the presets are seeded on a fresh data directory");
  const changed = await api<{ mainCurrency: string }>("/settings/main-currency", {
    method: "PUT",
    body: JSON.stringify({ currency: "USD", version: before.body.settings.version }),
  });
  assert.equal(changed.status, 200);

  await server.restart();

  const after = await api<Dashboard>("/dashboard");
  assert.equal(after.body.settings.mainCurrency, "USD");
  assert.deepEqual(
    after.body.widgets.map((w) => w.id),
    before.body.widgets.map((w) => w.id),
  );
  assert.equal(after.body.revision, before.body.revision);
  const startups = (await server.logs()).filter((line) => line.kind === "startup");
  assert.ok(
    startups.some(
      (line) => line.event === "ingest.skipped" && line.revision === before.body.revision,
    ),
    "the second start finds the revision already in the cache",
  );

  // A stale version is refused after the restart too.
  const stale = await api<{ code: string }>("/settings/main-currency", {
    method: "PUT",
    body: JSON.stringify({ currency: "EUR", version: before.body.settings.version }),
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, "conflict");
});

test("I2: a save is pushed to the remote, and syncs triggered while one runs share one more run", async () => {
  // A save from the editor: committed, pushed, ingested, all under the request's id.
  const file = await api<{ content: string; revision: string }>("/journal/files/2025.journal");
  const saveId = randomUUIDv7();
  const saved = await api<{ revision: string }>("/journal/files/2025.journal", {
    method: "PUT",
    processId: saveId,
    headers: { "if-match": file.body.revision },
    body: JSON.stringify({ content: file.body.content + TRANSACTION("2025-12-30", "Bakery", 120) }),
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.headers.get("x-process-id"), saveId);
  assert.equal(await server.remote.head(), saved.body.revision);
  assert.match(await server.remote.read("2025.journal"), /Bakery/);
  const events = (await server.logs())
    .filter((line) => line.processId === saveId)
    .map((line) => line.event);
  assert.ok(events.includes("journal.save.done"), `save logged under its id: ${events}`);
  assert.ok(events.includes("ingest.done"), `the ingest it caused logged under its id: ${events}`);

  // Another device pushes; three syncs are triggered at once. A trigger that comes
  // while a run is in progress is queued, and all queued triggers share one more run
  // (ADR 0014). Whether a trigger finds a run in progress depends on timing, so the
  // burst is repeated until one does: a server that never queues fails here.
  for (let attempt = 1; attempt <= 5; attempt++) {
    const pushed = await server.remote.push(
      "2025.journal",
      (content) => content + TRANSACTION("2025-12-31", `Phone: coffee ${attempt}`, 80),
      `Coffee ${attempt}, from the phone`,
    );
    const ids: string[] = [randomUUIDv7(), randomUUIDv7(), randomUUIDv7()];
    const answers = await Promise.all(
      ids.map((processId) =>
        api<{ running: boolean }>("/sync", { method: "POST", processId }).then((r) => ({
          processId,
          running: r.body.running,
        })),
      ),
    );
    const runs = await waitFor(async () => {
      const all = (await api<SyncRun[]>("/sync/runs")).body;
      const mine = all.filter((run) => run.causedBy.some((id) => ids.includes(id)));
      const causes = mine.flatMap((run) => run.causedBy).filter((id) => ids.includes(id));
      return causes.length >= ids.length ? mine : null;
    });

    // Checked on the runs themselves, whatever the triggers were answered:
    // every trigger is the cause of exactly one run, and no two runs overlap.
    const causes = runs.flatMap((run) => run.causedBy).filter((id) => ids.includes(id));
    assert.deepEqual([...causes].sort(), [...ids].sort(), "each trigger causes one run");
    const byStart = [...runs].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    for (const [i, run] of byStart.slice(1).entries()) {
      const before = byStart[i] as SyncRun;
      assert.ok(before.finishedAt <= run.startedAt, `runs overlap: ${JSON.stringify(byStart)}`);
    }
    assert.ok(
      runs.every((run) => run.outcome !== "failed"),
      JSON.stringify(runs),
    );
    assert.equal((await api<Dashboard>("/dashboard")).body.revision, pushed);

    const queued = answers.filter((a) => a.running).map((a) => a.processId);
    if (queued.length === 0) continue;
    const shared = runs.filter((run) => run.causedBy.some((id) => queued.includes(id)));
    assert.equal(shared.length, 1, `the queued triggers share one run: ${JSON.stringify(runs)}`);
    assert.deepEqual([...(shared[0] as SyncRun).causedBy].sort(), [...queued].sort());
    assert.equal(runs.length, ids.length - queued.length + 1, JSON.stringify(answers));
    return;
  }
  assert.fail("in 5 bursts of 3 triggers, none found a run in progress, so none was queued");
});

test("I3: the server is ready, its deferred migrations finish, and /version names the build", async () => {
  const ready = await api<{ ready: boolean; steps: Record<string, string> }>("/ready");
  assert.equal(ready.status, 200);
  assert.equal(ready.body.steps.ingest, "done");
  const steps = await waitFor(async () => {
    const { body } = await api<{ steps: Record<string, string> }>("/ready");
    return body.steps.data === "running" || body.steps.index === "running" ? null : body.steps;
  });
  assert.deepEqual(steps, { ingest: "done", data: "done", index: "done" });

  // `pnpm test:all` and CI bake GIT_SHA into the image; a build without it says so.
  const sha = process.env.GIT_SHA;
  const expected = sha && /^[0-9a-f]{40}$/.test(sha) ? sha : "unknown";
  const version = await fetch(`${server.baseUrl}/version`);
  assert.equal(version.status, 200);
  assert.deepEqual(await version.json(), { sha: expected });
});

async function waitFor<T>(check: () => Promise<T | null>, timeoutMs = 60_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value !== null) return value;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out after ${timeoutMs} ms`);
}
