// Smoke test run by the pre-push hook: the API boots on the test journal and
// can reach hledger, which every feature of the backend depends on.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHledgerLedger } from "../src/adapters/hledger/ledger.ts";
import { createTestApp } from "./support/app.ts";
import { createTestDeps } from "./support/deps.ts";

test("GET /api/health reports the hledger version", async () => {
  const res = await createTestApp(await createTestDeps()).request("/api/health");
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.ok, true);
  assert.equal(body.hledger, await createHledgerLedger().version());
});
