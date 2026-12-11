import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { withWebApp } from "../src/http/web.ts";

test("the web build is served next to the API, with index.html for client routes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "web-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>app</title>");
  writeFileSync(join(dir, "assets", "app.js"), "console.log(1)");
  const api = {
    fetch: (request: Request) => Response.json({ api: new URL(request.url).pathname }),
  };
  const app = withWebApp(api, dir);

  assert.deepEqual(await (await app.request("/api/health")).json(), { api: "/api/health" });
  assert.equal(await (await app.request("/assets/app.js")).text(), "console.log(1)");
  assert.match(await (await app.request("/")).text(), /<title>app<\/title>/);
  assert.match(await (await app.request("/journal/2025.journal")).text(), /<title>app<\/title>/);
});
