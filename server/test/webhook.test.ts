// Push webhooks from Forgejo and GitHub, signed as each forge signs them.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { before, beforeEach, test } from "node:test";
import type { Deps } from "../src/ports/deps.ts";
import type { SyncTriggerKind } from "../src/ports/state.ts";
import { createTestApp } from "./support/app.ts";
import { createTestDeps } from "./support/deps.ts";

const SECRET = "s3cret";
const hex = (body: string, secret = SECRET) =>
  createHmac("sha256", secret).update(body).digest("hex");
const push = (branch: string) =>
  JSON.stringify({ ref: `refs/heads/${branch}`, after: "abc", commits: [] });

let deps: Deps;
let triggers: SyncTriggerKind[] = [];
const sync = {
  trigger: (kind: SyncTriggerKind) => {
    triggers.push(kind);
    return { running: false };
  },
};
before(async () => {
  deps = await createTestDeps();
});
beforeEach(() => {
  triggers = [];
});

const post = (
  headers: Record<string, string>,
  body: string,
  webhook: { secret: string; branch: string } | null = { secret: SECRET, branch: "main" },
) =>
  createTestApp(deps, { sync, webhook }).request("/api/sync/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });

/** Forgejo sends its own headers plus GitHub- and Gitea-compatible ones. */
const forgejo = (body: string, signature = hex(body)) => ({
  "x-forgejo-event": "push",
  "x-forgejo-signature": signature,
  "x-gitea-event": "push",
  "x-gitea-signature": signature,
  "x-github-event": "push",
  "x-hub-signature-256": `sha256=${hex(body)}`,
});
const github = (body: string, event = "push", signature = `sha256=${hex(body)}`) => ({
  "x-github-event": event,
  "x-hub-signature-256": signature,
});

test("a signed Forgejo push to the branch triggers a sync", async () => {
  const body = push("main");
  const res = await post(forgejo(body), body);
  assert.equal(res.status, 202);
  assert.deepEqual(triggers, ["webhook"]);
});

test("a signed GitHub push to the branch triggers a sync", async () => {
  const body = push("main");
  const res = await post(github(body), body);
  assert.equal(res.status, 202);
  assert.deepEqual(triggers, ["webhook"]);
});

test("a ping and a push to another branch are acknowledged and ignored", async () => {
  const ping = JSON.stringify({ zen: "Keep it simple." });
  assert.equal((await post(github(ping, "ping"), ping)).status, 204);
  const other = push("feature");
  assert.equal((await post(forgejo(other), other)).status, 204);
  assert.equal((await post(github(other), other)).status, 204);
  assert.deepEqual(triggers, []);
});

test("wrong, missing or misformatted signatures are refused", async () => {
  const body = push("main");
  const cases: Array<[string, Record<string, string>]> = [
    ["Forgejo, wrong secret", forgejo(body, hex(body, "other"))],
    // Forgejo's own header is checked first, so a valid GitHub header beside it does not help.
    ["Forgejo, prefixed like GitHub", forgejo(body, `sha256=${hex(body)}`)],
    ["GitHub, wrong secret", github(body, "push", `sha256=${hex(body, "other")}`)],
    ["GitHub, bare hex", github(body, "push", hex(body))],
    ["no signature", { "x-github-event": "push" }],
  ];
  for (const [name, headers] of cases) {
    assert.equal((await post(headers, body)).status, 401, name);
  }
  const tampered = forgejo(body);
  assert.equal((await post(tampered, push("main").replace("abc", "abd"))).status, 401);
  assert.deepEqual(triggers, []);
});

test("without a secret the webhook route is off", async () => {
  const body = push("main");
  const res = await post(github(body), body, null);
  assert.equal(res.status, 404);
  assert.deepEqual(triggers, []);
});
