// UC6 end to end against a git remote: a push from the author's laptop is
// fetched and ingested; syncing again for the same HEAD is a no-op (AC6).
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
import { syncOnce } from "../src/app/sync.ts";
import { fixedClock } from "./support/clock.ts";
import { sharedLedger } from "./support/ledger.ts";

const SOURCE = fileURLToPath(new URL("../fixtures/journal/", import.meta.url));
const tmp = await mkdtemp(join(tmpdir(), "sync-test-"));
after(() => rm(tmp, { recursive: true, force: true }));

test("a pushed commit is synced once; the same HEAD again is skipped", async () => {
  const remote = join(tmp, "remote.git");
  await seedBareRemote({ source: SOURCE, bare: remote, branch: "main" });
  const clock = fixedClock("2026-01-15");
  const events = createMemoryEvents();
  const published: string[] = [];
  events.subscribe((event) => published.push(event.type));
  const deps = {
    ledger: sharedLedger,
    cache: await createDuckDbCache(),
    state: createMemoryState({ clock, defaultCurrency: "UAH" }),
    repo: await createGitRepo({
      remote,
      branch: "main",
      dir: join(tmp, "copy"),
      main: "main.journal",
      author: { name: "dashboard", email: "dashboard@localhost" },
    }),
    clock,
    accounts: loadAccountsConfig(),
    events,
  };

  const first = await syncOnce(deps);
  assert.equal(first.outcome, "ok");
  assert.equal((await syncOnce(deps)).outcome, "skipped");

  const laptop = join(tmp, "laptop");
  await git(tmp, ["clone", "--quiet", remote, laptop]);
  const file = join(laptop, "2025.journal");
  await writeFile(
    file,
    `${await readFile(file, "utf8")}\n2025-12-31 Pushed from the laptop\n    Expenses:Food  1 UAH\n    Assets:Cash\n`,
  );
  await git(laptop, ["-c", "user.name=a", "-c", "user.email=a@b", "commit", "-qam", "laptop"]);
  await git(laptop, ["push", "--quiet"]);
  const pushed = (await git(laptop, ["rev-parse", "HEAD"])).trim();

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
