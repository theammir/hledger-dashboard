import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadAccountsConfig } from "../src/adapters/config/accounts.ts";
import { ValidationError } from "../src/domain/errors.ts";

function file(content: string): string {
  const path = join(mkdtempSync(join(tmpdir(), "accounts-")), "accounts.json");
  writeFileSync(path, content);
  return path;
}

test("the committed config loads", () => {
  assert.equal(loadAccountsConfig().defaultCurrency, "UAH");
});

test("an invalid pattern names its role and pattern", () => {
  const config = loadAccountsConfig();
  const path = file(JSON.stringify({ ...config, roles: { ...config.roles, cash: ["(["] } }));
  assert.throws(
    () => loadAccountsConfig(path),
    (error: unknown) =>
      error instanceof ValidationError && /cash/.test(error.message) && /\(\[/.test(error.message),
  );
});

test("broken JSON is a validation error", () => {
  assert.throws(() => loadAccountsConfig(file("{")), ValidationError);
});
