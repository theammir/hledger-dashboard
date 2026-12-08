// Enforces the layer rule of ADR 0010 and the "no try/catch outside adapters
// and jobs" rule of ADR 0012, so a violation fails `pnpm verify`.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

function tsFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsFiles(path);
    return path.endsWith(".ts") ? [path] : [];
  });
}

function relativeImports(file: string): string[] {
  const text = readFileSync(file, "utf8");
  const specs = [...text.matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)];
  return specs.map((m) => relative(SRC, resolve(dirname(file), m[1] ?? "")));
}

const RULES: Record<string, string[]> = {
  domain: ["adapters/", "http/", "jobs/", "app/", "ports/"],
  ports: ["adapters/", "http/", "jobs/", "app/"],
  app: ["adapters/", "http/", "jobs/"],
};

test("domain/, ports/ and app/ respect the layer rule", () => {
  const violations: string[] = [];
  for (const [layer, forbidden] of Object.entries(RULES)) {
    for (const file of tsFiles(join(SRC, layer))) {
      for (const target of relativeImports(file)) {
        if (forbidden.some((prefix) => target.startsWith(prefix))) {
          violations.push(`${relative(SRC, file)} imports ${target}`);
        }
      }
    }
  }
  assert.deepEqual(violations, []);
});

test("try/catch appears only in adapters/ and jobs/", () => {
  const offenders = tsFiles(SRC)
    .map((file) => relative(SRC, file))
    .filter((file) => !file.startsWith("adapters/") && !file.startsWith("jobs/"))
    .filter((file) => /\btry\s*\{/.test(readFileSync(join(SRC, file), "utf8")));
  assert.deepEqual(offenders, []);
});
