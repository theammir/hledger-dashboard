// Enforces the layer rule of ADR 0010, SQL only in the adapters (ADR 0015),
// dependencies taken only by the app/ factories (ADR 0028), and the rule of ADR
// 0026 that every caught error is caught on purpose, so a violation fails
// `pnpm verify`.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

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

// ADR 0010: the layers each layer of server/src may import, besides itself. A layer
// not listed here fails the test below, so a new folder has to be given its rule.
// platform/ is the bottom layer: every layer may import it, and it imports none.
// main.ts and app.ts sit above all layers and wire them, so they are not checked.
// FEEDBACK(task2): only domain/, ports/ and app/ were checked; http/, jobs/,
// adapters/ and platform/ could import anything. See tasks/task2/ai/38-feedback-catches-and-assistant-checks.md
const ALLOWED: Record<string, string[]> = {
  platform: [],
  domain: ["platform"],
  ports: ["domain", "platform"],
  // The preset widgets seeded into a new dashboard: definitions only.
  presets: ["domain", "platform"],
  // Shared with the browser (ADR 0027): builds ECharts options, nothing else.
  view: ["domain", "platform"],
  app: ["domain", "ports", "presets", "view", "platform"],
  adapters: ["domain", "ports", "platform"],
  jobs: ["domain", "ports", "platform"],
  http: ["app", "domain", "ports", "platform"],
};

function layerViolations(files: ReadonlyMap<string, readonly string[]>): string[] {
  const violations: string[] = [];
  for (const [file, targets] of files) {
    const layer = file.split("/")[0] ?? "";
    if (!file.includes("/")) continue;
    const allowed = ALLOWED[layer];
    if (!allowed) {
      violations.push(`${file} is in ${layer}/, which has no layer rule`);
      continue;
    }
    for (const target of targets) {
      const to = target.split("/")[0] ?? "";
      if (target.includes("/") && to !== layer && !allowed.includes(to)) {
        violations.push(`${file} imports ${target}`);
      }
    }
  }
  return violations;
}

test("every layer imports only the layers its rule allows (ADR 0010)", () => {
  const files = new Map(
    tsFiles(SRC).map((file) => [relative(SRC, file), relativeImports(file)] as const),
  );
  assert.deepEqual(layerViolations(files), []);
});

test("the layer check finds a forbidden import and an unknown layer", () => {
  const files = new Map([
    ["http/routes/x.ts", ["adapters/duckdb/cache.ts", "app/widgets.ts"]],
    ["jobs/x.ts", ["app/sync.ts"]],
    ["adapters/x.ts", ["http/base.ts"]],
    ["platform/x.ts", ["domain/errors.ts"]],
    ["domain/x.ts", ["domain/errors.ts", "platform/log.ts"]],
    ["extra/x.ts", []],
    ["main.ts", ["adapters/duckdb/cache.ts"]],
  ]);
  assert.deepEqual(layerViolations(files), [
    "http/routes/x.ts imports adapters/duckdb/cache.ts",
    "jobs/x.ts imports app/sync.ts",
    "adapters/x.ts imports http/base.ts",
    "platform/x.ts imports domain/errors.ts",
    "extra/x.ts is in extra/, which has no layer rule",
  ]);
});

// ADR 0028: a module of app/ is built once over its dependencies. Only its exported
// create* factory takes them; nothing inside it takes a `deps` parameter or a
// parameter typed with Deps, and no type alias renames a Pick of Deps.
function depsOutsideFactories(source: ts.SourceFile): string[] {
  const found: string[] = [];
  const lineOf = (node: ts.Node) =>
    source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const mentionsDeps = (node: ts.Node | undefined) =>
    node !== undefined && /\bDeps\b/.test(node.getText(source));
  const isFactory = (node: ts.Node) =>
    ts.isFunctionDeclaration(node) &&
    /^create[A-Z]/.test(node.name?.text ?? "") &&
    (node.modifiers ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  const visit = (node: ts.Node) => {
    if (ts.isFunctionLike(node) && !isFactory(node)) {
      for (const parameter of node.parameters) {
        if (parameter.name.getText(source) === "deps" || mentionsDeps(parameter.type)) {
          found.push(`line ${lineOf(parameter)}`);
        }
      }
    }
    if (ts.isTypeAliasDeclaration(node) && mentionsDeps(node.type)) {
      found.push(`line ${lineOf(node)}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

test("in app/, only the exported create* factories take dependencies (ADR 0028)", () => {
  const found = tsFiles(join(SRC, "app")).flatMap((file) => {
    const text = readFileSync(file, "utf8");
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    return depsOutsideFactories(source).map((at) => `${relative(SRC, file)} ${at}`);
  });
  assert.deepEqual(found, []);
});

test("the factory check finds deps passed below a factory", () => {
  const text = [
    "export function createThings(deps: Pick<Deps, 'state'>) {",
    "  function helper(deps: Pick<Deps, 'state'>) {}",
    "  return {};",
    "}",
    "export async function listThings(deps: Deps) {}",
    "const run = (deps: unknown) => deps;",
    "type ThingDeps = Pick<Deps, 'state'>;",
    "function createHidden(deps: Deps) {}",
  ].join("\n");
  const source = ts.createSourceFile("x.ts", text, ts.ScriptTarget.Latest, true);
  assert.deepEqual(depsOutsideFactories(source), [
    "line 2",
    "line 5",
    "line 6",
    "line 7",
    "line 8",
  ]);
});

// ADR 0015: SQL lives in the DuckDB adapters. presets/ is exempt: its SQL is the
// text of widget definitions (ADR 0013), run by the user's dashboard like any widget.
const SQL_START = /^\s*(SELECT|WITH|INSERT INTO|UPDATE|DELETE FROM|CREATE)\s/;

function sqlStrings(source: ts.SourceFile): number[] {
  const lines: number[] = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node)) &&
      SQL_START.test(node.text)
    ) {
      lines.push(source.getLineAndCharacterOfPosition(node.getStart(source)).line);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return lines;
}

test("SQL appears only in adapters/ (ADR 0015)", () => {
  const found = tsFiles(SRC)
    .filter((file) => !/^(adapters|presets)\//.test(relative(SRC, file)))
    .flatMap((file) => {
      const source = ts.createSourceFile(
        file,
        readFileSync(file, "utf8"),
        ts.ScriptTarget.Latest,
        true,
      );
      return sqlStrings(source).map((line) => `${relative(SRC, file)}:${line + 1}`);
    });
  assert.deepEqual(found, []);
});

test("the SQL check finds plain, template and multi-line SQL", () => {
  const text = [
    'q("SELECT name FROM account");',
    "q(`\n  WITH t AS (SELECT 1) SELECT * FROM t`);",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: TypeScript source for the parser.
    "q(`SELECT ${x} FROM y`);",
    'msg(`with $${p} = "v" the query fails`);',
  ].join("\n");
  const source = ts.createSourceFile("x.ts", text, ts.ScriptTarget.Latest, true);
  // The second string spans two lines, so the third starts on line 3.
  assert.deepEqual(sqlStrings(source), [0, 1, 3]);
});

// ADR 0026 (amends ADR 0012): an error may be caught in any layer, but on purpose.
// Every catch (a `catch` clause, `.catch(…)`, or `.then(…)` with a rejection
// callback) needs a comment starting `// Caught:` directly above it: above the
// `try` for a catch clause, above the line with `.catch(`/`.then(` otherwise.
// The comment may run over several lines; the marker can be on any of them.
const WEB = fileURLToPath(new URL("../../web/src/", import.meta.url));

function sourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|svelte)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

/** The script of a .svelte file, with markup lines blanked so line numbers stay. */
function scriptOf(path: string): string {
  const text = readFileSync(path, "utf8");
  if (!path.endsWith(".svelte")) return text;
  let inside = false;
  return text
    .split("\n")
    .map((line) => {
      if (/^\s*<script\b/.test(line)) {
        inside = true;
        return "";
      }
      if (/^\s*<\/script>/.test(line)) {
        inside = false;
        return "";
      }
      return inside ? line : "";
    })
    .join("\n");
}

/** 0-based lines that catch an error, found with the TypeScript parser. */
function catchLines(source: ts.SourceFile): number[] {
  const lines: number[] = [];
  const lineOf = (node: ts.Node) =>
    source.getLineAndCharacterOfPosition(node.getStart(source)).line;
  const visit = (node: ts.Node) => {
    if (ts.isTryStatement(node) && node.catchClause) lines.push(lineOf(node));
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const name = node.expression.name.text;
      if (name === "catch" || (name === "then" && node.arguments.length >= 2)) {
        lines.push(lineOf(node.expression.name));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return lines;
}

function marked(lines: readonly string[], at: number): boolean {
  for (let i = at - 1; i >= 0; i--) {
    const line = lines[i]?.trim() ?? "";
    if (!line.startsWith("//")) return false;
    if (line.startsWith("// Caught:")) return true;
  }
  return false;
}

test("every catch in server/src and web/src says why (ADR 0026)", () => {
  const unmarked = [...sourceFiles(SRC), ...sourceFiles(WEB)].flatMap((path) => {
    const text = scriptOf(path);
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const lines = text.split("\n");
    return catchLines(source)
      .filter((line) => !marked(lines, line))
      .map((line) => `${relative(join(SRC, "../.."), path)}:${line + 1}`);
  });
  assert.deepEqual(unmarked, []);
});

test("the catch check finds all three forms", () => {
  const text = [
    "try { a(); } catch { b(); }",
    "p.catch(() => 1);",
    "p.then(ok, (e) => e);",
    "p.then(ok);",
    "try { a(); } finally { b(); }",
    "// Caught: test",
    "q.catch(() => 1);",
  ].join("\n");
  const source = ts.createSourceFile("x.ts", text, ts.ScriptTarget.Latest, true);
  const lines = text.split("\n");
  assert.deepEqual(
    catchLines(source).filter((line) => !marked(lines, line)),
    [0, 1, 2],
  );
});
