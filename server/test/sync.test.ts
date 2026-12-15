// UC6 end to end against a git remote: a push from the author's laptop is
// fetched and ingested; syncing again for the same HEAD is a no-op (AC6). Pending
// prices follow a fetched push in a commit of their own (ADR 0008, ADR 0014).
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadAccountsConfig } from "../src/adapters/config/accounts.ts";
import { createDuckDbCache } from "../src/adapters/duckdb/cache.ts";
import { createGitRepo, seedBareRemote } from "../src/adapters/git/repo.ts";
import { git } from "../src/adapters/git/run.ts";
import { createMemoryEvents } from "../src/adapters/memory/events.ts";
import { createMemoryState } from "../src/adapters/memory/state.ts";
import { createStubPrices } from "../src/adapters/stub/prices.ts";
import { createFiles } from "../src/app/files.ts";
import { createIngest } from "../src/app/ingest.ts";
import { createPrices } from "../src/app/prices.ts";
import { createSync } from "../src/app/sync.ts";
import { fixedClock } from "./support/clock.ts";
import { sharedLedger, sharedRates } from "./support/ledger.ts";

/** UC6 over `deps`, with the modules it uses built the way main.ts builds them (ADR 0028). */
function syncOnce(deps: Awaited<ReturnType<typeof setup>>["deps"]) {
  const ingest = createIngest(deps);
  const prices = createPrices({ ...deps, ingest, files: createFiles(deps) });
  return createSync({ ...deps, ingest, prices }).once();
}

const SOURCE = fileURLToPath(new URL("../fixtures/journal/", import.meta.url));
const tmp = await mkdtemp(join(tmpdir(), "sync-test-"));
after(() => rm(tmp, { recursive: true, force: true }));
let n = 0;

async function setup() {
  const base = join(tmp, String(++n));
  const remote = join(base, "remote.git");
  await seedBareRemote({ source: SOURCE, bare: remote, branch: "main" });
  const clock = fixedClock("2026-01-15");
  const events = createMemoryEvents();
  const published: string[] = [];
  events.subscribe((event) => published.push(event.type));
  const deps = {
    ledger: sharedLedger,
    rates: sharedRates,
    cache: await createDuckDbCache(),
    state: createMemoryState({ clock, defaultCurrency: "UAH" }),
    repo: await createGitRepo({
      remote,
      branch: "main",
      dir: join(base, "copy"),
      main: "main.journal",
      author: { name: "dashboard", email: "dashboard@localhost" },
    }),
    clock,
    accounts: loadAccountsConfig(),
    events,
    prices: createStubPrices({}),
  };
  const laptop = join(base, "laptop");
  await git(base, ["clone", "--quiet", remote, laptop]);
  /** The author adds a transaction on another machine and pushes it. */
  async function push(description: string): Promise<string> {
    await git(laptop, ["pull", "--quiet", "--rebase"]);
    const file = join(laptop, "2025.journal");
    await writeFile(
      file,
      `${await readFile(file, "utf8")}\n2025-12-31 ${description}\n    Expenses:Food  1 UAH\n    Assets:Cash\n`,
    );
    await git(laptop, ["-c", "user.name=a", "-c", "user.email=a@b", "commit", "-qam", "laptop"]);
    await git(laptop, ["push", "--quiet"]);
    return (await git(laptop, ["rev-parse", "HEAD"])).trim();
  }
  const log = async () => (await git(remote, ["log", "--format=%s", "main"])).trim().split("\n");
  return { deps, published, push, log };
}

test("a pushed commit is synced once; the same HEAD again is skipped", async () => {
  const { deps, published, push } = await setup();
  assert.equal((await syncOnce(deps)).outcome, "ok");
  assert.equal((await syncOnce(deps)).outcome, "skipped");

  const pushed = await push("Pushed from the laptop");
  const second = await syncOnce(deps);
  assert.deepEqual(second, { outcome: "ok", revision: pushed });
  assert.equal(await deps.cache.revision(), pushed);
  const { rows } = await deps.cache.query(
    "SELECT count(*) AS n FROM txn WHERE description = 'Pushed from the laptop'",
    {},
  );
  assert.deepEqual(rows, [{ n: 1 }]);
  assert.equal((await syncOnce(deps)).outcome, "skipped");
  assert.deepEqual(published, ["revision", "revision"]);
});

test("pending prices are committed after a fetched push, never on an idle poll", async () => {
  const { deps, push, log } = await setup();
  await syncOnce(deps);
  await deps.state.addPendingPrices([
    { date: "2026-01-14", base: "USD", quote: "UAH", rate: "41.2" },
    { date: "2026-01-15", base: "USD", quote: "UAH", rate: "41.3" },
  ]);
  await syncOnce(deps);
  assert.deepEqual(await log(), ["Seed from the test journal"], "no push, no price commit");

  await push("Lunch");
  const synced = await syncOnce(deps);
  assert.deepEqual(await log(), [
    "Add prices up to 2026-01-15",
    "laptop",
    "Seed from the test journal",
  ]);
  assert.equal(synced.revision, await deps.repo.head());
  assert.deepEqual(await deps.state.pendingPrices(), []);
  assert.match(
    await deps.repo.readFile("prices.journal"),
    /\n\nP 2026-01-14 USD 41.2 UAH\n\nP 2026-01-15 USD 41.3 UAH\n$/,
  );
  const { rows } = await deps.cache.query(
    "SELECT origin FROM price WHERE date = DATE '2026-01-15'",
    {},
  );
  assert.deepEqual(rows, [{ origin: "journal" }]);
});
