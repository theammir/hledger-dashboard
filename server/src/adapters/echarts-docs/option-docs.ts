// Reads the snapshot written by server/scripts/echarts-docs.ts (ADR 0029). The file
// is about 0.4 MB gzipped and 4 MB as JSON, so it is read on the first lookup, not
// at startup: a server without the assistant never reads it.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { DocEntry, OptionDocs } from "../../ports/option-docs.ts";

export const OPTION_DOCS_FILE = new URL(
  "../../../vendor/echarts-docs/option-docs.json.gz",
  import.meta.url,
);

interface Snapshot {
  echarts: string;
  texts: string[];
  /** path → [text index, type, default]. */
  paths: Record<string, [number, string?, string?]>;
}

interface Index {
  echarts: string;
  entries: Map<string, DocEntry>;
  children: Map<string, DocEntry[]>;
}

function load(file: URL): Index {
  const snapshot = JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")) as Snapshot;
  const entries = new Map<string, DocEntry>();
  const children = new Map<string, DocEntry[]>();
  for (const [path, [text, type, fallback]] of Object.entries(snapshot.paths)) {
    const entry: DocEntry = { path, text: snapshot.texts[text] ?? "" };
    if (type) entry.type = type;
    if (fallback !== undefined) entry.default = fallback;
    entries.set(path, entry);
    const parent = path.slice(0, path.lastIndexOf("."));
    const siblings = children.get(parent);
    if (siblings) siblings.push(entry);
    else children.set(parent, [entry]);
  }
  return { echarts: snapshot.echarts, entries, children };
}

export function createOptionDocs(file: URL = OPTION_DOCS_FILE): OptionDocs {
  let index: Index | null = null;
  const read = () => {
    index ??= load(file);
    return index;
  };
  return {
    get echarts() {
      return read().echarts;
    },
    parts: () => [...read().children.keys()].filter((p) => !p.includes(".")),
    get: (path) => read().entries.get(path) ?? null,
    children: (path) => read().children.get(path) ?? [],
  };
}
