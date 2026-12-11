// ADR 0029: writes the snapshot of ECharts' option reference that the assistant's
// `get_example` and `echarts_docs` tools read. Run by hand (`pnpm echarts-docs`)
// when ECharts is upgraded; server/test/option-docs.test.ts fails until it is.
//
// The reference is the JSON that the ECharts website builds from apache/echarts-doc:
// `option-outline.json` (the tree of keys, with types and defaults) and one
// `option.<part>.json` per component or series (each key's description, as HTML).
// A series' part repeats the label and style sections under every key that has
// them, so the snapshot stores each distinct text once and points to it by index.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";

/** A commit of apache/echarts-website, branch asf-site, which holds the built site. */
const WEBSITE_COMMIT = "566f0e7d964f169b9e5fcd508daaf360fe5c188f";
/** A commit of apache/echarts-doc, for its license. */
const DOC_COMMIT = "2e15d7c7321dce0c62fda00b8d2426c171bd8b0a";
const PARTS_URL = `https://raw.githubusercontent.com/apache/echarts-website/${WEBSITE_COMMIT}/en/documents/option-parts`;
const OUT = new URL("../vendor/echarts-docs/", import.meta.url);

interface OutlineNode {
  prop?: string | null;
  arrayItemType?: string;
  type?: string | string[];
  default?: unknown;
  children?: OutlineNode[];
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return (await response.json()) as T;
}

/** HTML of a description to plain text: tags dropped, entities decoded, blank runs shortened. */
function plain(html: string): string {
  return html
    .replace(/<br\s*\/?>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The part a top-level node of the outline is documented in, e.g. `series-heatmap`. */
function partsOf(node: OutlineNode): { part: string; node: OutlineNode }[] {
  const variants = (node.children ?? []).filter((c) => c.arrayItemType);
  if (variants.length > 0) {
    return variants.map((v) => ({ part: `${node.prop}-${v.arrayItemType}`, node: v }));
  }
  return [{ part: String(node.prop), node }];
}

/** Types and defaults by path inside a part, e.g. `range` or `label.show`. */
function outlineFacts(node: OutlineNode, prefix = "", into = new Map<string, OutlineNode>()) {
  for (const child of node.children ?? []) {
    if (!child.prop) continue;
    const path = prefix ? `${prefix}.${child.prop}` : child.prop;
    into.set(path, child);
    outlineFacts(child, path, into);
  }
  return into;
}

const outline = await fetchJson<OutlineNode>(`${PARTS_URL}/option-outline.json`);
const texts: string[] = [];
const textIndex = new Map<string, number>();
/** path → [text index, type, default]; type and default are omitted when unknown. */
const paths: Record<string, [number, string?, string?]> = {};

for (const top of outline.children ?? []) {
  if (!top.prop) continue;
  for (const { part, node } of partsOf(top)) {
    const facts = outlineFacts(node);
    let described: Record<string, { desc?: string }>;
    try {
      described = await fetchJson(`${PARTS_URL}/option.${part}.json`);
    } catch (error) {
      // Caught: recovers — top-level keys such as `color` or `animation` have no part
      // of their own; they are listed in the outline only.
      console.warn(`no part for ${part}: ${(error as Error).message}`);
      continue;
    }
    for (const [key, value] of Object.entries(described)) {
      const text = plain(value.desc ?? "");
      let index = textIndex.get(text);
      if (index === undefined) {
        index = texts.push(text) - 1;
        textIndex.set(text, index);
      }
      const fact = facts.get(key);
      const type = fact?.type === undefined ? undefined : [fact.type].flat().join(" | ");
      const fallback = fact?.default === undefined ? undefined : String(fact.default);
      const entry: [number, string?, string?] = [index];
      if (type !== undefined || fallback !== undefined) entry.push(type ?? "");
      if (fallback !== undefined) entry.push(fallback);
      paths[`${part}.${key}`] = entry;
    }
    console.log(`${part}: ${Object.keys(described).length} keys`);
  }
}

const require = createRequire(import.meta.url);
const echarts = JSON.parse(readFileSync(require.resolve("echarts/package.json"), "utf8")) as {
  version: string;
};
const snapshot = {
  source: `apache/echarts-website@${WEBSITE_COMMIT} en/documents/option-parts`,
  echarts: echarts.version,
  texts,
  paths,
};
writeFileSync(
  new URL("option-docs.json.gz", OUT),
  gzipSync(JSON.stringify(snapshot), { level: 9 }),
);
const license = await fetch(
  `https://raw.githubusercontent.com/apache/echarts-doc/${DOC_COMMIT}/LICENSE`,
);
writeFileSync(new URL("LICENSE", OUT), await license.text());
console.log(
  `${Object.keys(paths).length} paths, ${texts.length} texts, for ECharts ${echarts.version}`,
);
