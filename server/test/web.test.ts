import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createServerApp, versionFrom } from "../src/http/web.ts";

const api = {
  fetch: (request: Request) => Response.json({ api: new URL(request.url).pathname }),
};
const SHA = "0123456789abcdef0123456789abcdef01234567";

test("the web build is served next to the API, with index.html for client routes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "web-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>app</title>");
  writeFileSync(join(dir, "assets", "app.js"), "console.log(1)");
  const app = createServerApp({ api, version: { sha: SHA }, webDir: dir });

  assert.deepEqual(await (await app.request("/api/health")).json(), { api: "/api/health" });
  assert.equal(await (await app.request("/assets/app.js")).text(), "console.log(1)");
  assert.match(await (await app.request("/")).text(), /<title>app<\/title>/);
  assert.match(await (await app.request("/journal/2025.journal")).text(), /<title>app<\/title>/);
  assert.deepEqual(await (await app.request("/version")).json(), { sha: SHA });
});

test("without a web build, /version and the API are still served", async () => {
  const app = createServerApp({ api, version: { sha: SHA } });

  assert.deepEqual(await (await app.request("/version")).json(), { sha: SHA });
  assert.deepEqual(await (await app.request("/api/ready")).json(), { api: "/api/ready" });
  assert.equal((await app.request("/")).status, 404);
});

test("the version is the baked-in commit, or unknown when there is none", () => {
  assert.deepEqual(versionFrom(SHA), { sha: SHA });
  assert.deepEqual(versionFrom(undefined), { sha: "unknown" });
  assert.deepEqual(versionFrom(""), { sha: "unknown" });
  assert.deepEqual(versionFrom("dev"), { sha: "unknown" });
  assert.deepEqual(versionFrom(SHA.toUpperCase()), { sha: "unknown" });
  assert.deepEqual(versionFrom(`${SHA}0`), { sha: "unknown" });
});
