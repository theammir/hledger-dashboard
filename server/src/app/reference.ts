// ADR 0029: what the assistant can read about ECharts besides its own knowledge:
// a tested example per chart kind (presets/examples.ts) and ECharts' option
// reference (the OptionDocs port). Both answer as text for the model.

import type { Deps } from "../ports/deps.ts";
import type { DocEntry } from "../ports/option-docs.ts";
import { EXAMPLES } from "../presets/examples.ts";

/** Said with every answer: the reference is written for JavaScript, a definition is JSON. */
const JSON_ONLY =
  'Note: a widget definition is JSON, so where the reference allows a function (a formatter, a callback), use the dashboard\'s "$fmt:…" formatters, label templates or {{…}} templates instead.';

/**
 * Keys that every component or series has and that rarely matter for a widget:
 * listed by name only, so a part's list stays short. Their docs are one
 * echarts_docs call away.
 */
const PLAIN_KEYS =
  /^(id|name|zlevel|z|silent|cursor|animation\w*|universalTransition|progressive\w*|hoverLayerThreshold|seriesLayoutBy|dimensions|dataGroupId|datasetId|datasetIndex|\w+Id|markPoint|markLine|markArea|blur|select|selectedMode|coordinateSystemUsage|coord|clip|large\w*)$/;

/** The first sentence of a description, for lists of keys; "Since v6.0.0" notes skipped. */
function firstSentence(text: string): string {
  const line = text.split("\n").find((l) => l.trim() && !/^Since v[\d.]+$/.test(l.trim())) ?? "";
  const end = line.search(/[.!?](\s|$)/);
  const sentence = end >= 0 ? line.slice(0, end + 1) : line;
  return sentence.length > 160 ? `${sentence.slice(0, 157)}...` : sentence;
}

function keyLine(entry: DocEntry, prefix: string): string {
  const key = entry.path.slice(prefix.length + 1);
  const facts = [entry.type, entry.default === undefined ? undefined : `default ${entry.default}`]
    .filter(Boolean)
    .join(", ");
  return `- ${key}${facts ? ` (${facts})` : ""}: ${firstSentence(entry.text)}`;
}

/**
 * The path as the reference names it. Models write the option's own paths
 * (`series.heatmap`, `view.echarts.calendar.range`); the reference documents each
 * series type as its own part, `series-heatmap`.
 */
function normalize(path: string): string {
  return path
    .trim()
    .replace(/^view\.echarts\./, "")
    .replace(/\[\d+\]/g, "")
    .replace(/^(series|dataZoom|visualMap)[.-](\w+)/, "$1-$2");
}

type Json = Record<string, unknown>;

/** The reference's part for a key of the option: a series or a typed component. */
function partFor(echarts: Json, key: string, index: number): string {
  const value = echarts[key];
  const item = (Array.isArray(value) ? value[index] : value) as Json | undefined;
  const type = typeof item?.type === "string" ? item.type : undefined;
  if (key === "series") return `series-${type ?? "line"}`;
  if (key === "visualMap") return `visualMap-${type ?? "continuous"}`;
  if (key === "dataZoom") return `dataZoom-${type ?? "slider"}`;
  return key;
}

const clip = (text: string, length = 600) =>
  text.length > length ? `${text.slice(0, length - 3)}...` : text;

export function createReference(deps: Pick<Deps, "docs">) {
  const { docs } = deps;

  function keysOf(part: string): string {
    const keys = docs.children(part);
    if (keys.length === 0) return `## ${part}\n(not in the reference)`;
    const name = (k: DocEntry) => k.path.slice(part.length + 1);
    const plain = keys.filter((k) => PLAIN_KEYS.test(name(k)));
    const described = keys.filter((k) => !PLAIN_KEYS.test(name(k)));
    return [
      `## ${part}`,
      ...described.map((k) => keyLine(k, part)),
      plain.length > 0 ? `- Also: ${plain.map(name).join(", ")}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  }

  /** get_example: the example, then the top-level keys of every part it uses. */
  function example(kind: string): string {
    const found = EXAMPLES.find((e) => e.kind === kind);
    if (!found) {
      return `There is no example "${kind}". Examples: ${EXAMPLES.map((e) => e.kind).join(", ")}.`;
    }
    const keys = docs.children(found.parts[0] ?? "");
    const hint =
      (keys.find((k) => k.path.endsWith(".encode")) ?? keys.find((k) => !k.path.endsWith(".id")))
        ?.path ?? "calendar.range";
    return [
      `Example "${found.kind}" (${found.use}). It passes every check; copy it and change the query, columns and options as asked:`,
      JSON.stringify(found.definition),
      `ECharts' reference for the parts it uses, one line per key. For a key's full description, call echarts_docs with its path, e.g. "${hint}":`,
      ...found.parts.map(keysOf),
      JSON_ONLY,
    ].join("\n\n");
  }

  /** echarts_docs: one key's full description and the keys under it. */
  function lookup(path: string): string {
    const wanted = normalize(path);
    const entry = docs.get(wanted);
    const children = docs.children(wanted);
    if (!entry && children.length === 0) {
      // The closest documented path above it, so the model can pick the right key.
      let parent = wanted;
      while (parent.includes(".") && docs.children(parent).length === 0) {
        parent = parent.slice(0, parent.lastIndexOf("."));
      }
      if (docs.children(parent).length === 0) {
        const parts = docs.parts();
        const near = parts.filter((p) => p.toLowerCase().includes(parent.toLowerCase()));
        return `"${path}" is not in the reference. Parts${near.length > 0 ? ` like "${parent}"` : ""}: ${(near.length > 0 ? near : parts).join(", ")}.`;
      }
      return `"${path}" is not in the reference. Keys of ${parent}:\n${docs
        .children(parent)
        .map((k) => keyLine(k, parent))
        .join("\n")}`;
    }
    const facts = entry
      ? [
          entry.type && `Type: ${entry.type}.`,
          entry.default !== undefined && `Default: ${entry.default}.`,
        ]
          .filter(Boolean)
          .join(" ")
      : "";
    return [
      `# ${wanted}`,
      facts,
      entry?.text ?? "",
      children.length > 0 ? `Keys:\n${children.map((k) => keyLine(k, wanted)).join("\n")}` : "",
      JSON_ONLY,
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  /**
   * What the reference says about the part of an option that failed to draw: the key
   * at `path` (`["series", 0, "xAxisIndex"]`), or the part ECharts threw in
   * (`calendar`, `series-heatmap`) with the keys the option sets there and the ones
   * the reference marks as required.
   */
  function explain(echarts: Json, at: { path?: (string | number)[]; part?: string }): string {
    if (at.path && at.path.length > 0) {
      const [key, ...rest] = at.path;
      const index = typeof rest[0] === "number" ? rest[0] : 0;
      const keys = rest.filter((k) => typeof k === "string");
      const wanted = [partFor(echarts, String(key), index), ...keys].join(".");
      const entry = docs.get(wanted);
      return entry ? `ECharts' reference for ${wanted}: ${clip(entry.text)}` : "";
    }
    if (!at.part) return "";
    const isSeries = at.part.startsWith("series-");
    const key = isSeries ? "series" : at.part;
    const items = [echarts[key] ?? []].flat() as Json[];
    const index = isSeries ? items.findIndex((s) => `series-${s.type}` === at.part) : 0;
    const part = isSeries ? at.part : partFor(echarts, key, 0);
    const set = Object.keys(items[Math.max(index, 0)] ?? {});
    const lines = docs.children(part).flatMap((entry) => {
      const name = entry.path.slice(part.length + 1);
      if (/^Required\b/.test(entry.text)) return [`- ${name}: ${clip(entry.text)}`];
      return set.includes(name) ? [keyLine(entry, part)] : [];
    });
    return lines.length > 0
      ? `ECharts' reference for ${part}, the keys this option sets there and the required ones:\n${lines.join("\n")}`
      : "";
  }

  /**
   * The example kinds for the charts a proposal adds or replaces, to point to after a
   * rejection: a series type with an example of its own, or `calendar` for a series
   * on a calendar.
   */
  function kindsIn(changes: unknown): string[] {
    const kinds = new Set(EXAMPLES.map((e) => e.kind));
    const found = new Set<string>();
    for (const change of Array.isArray(changes) ? changes : []) {
      const view = (change as { definition?: { view?: Json } } | null)?.definition?.view;
      const echarts = (view?.echarts ?? {}) as Json;
      const template = (view?.seriesFor as { template?: Json } | undefined)?.template;
      for (const series of [...[echarts.series ?? []].flat(), template ?? []].flat() as Json[]) {
        const kind = series.coordinateSystem === "calendar" ? "calendar" : String(series.type);
        if (kinds.has(kind)) found.add(kind);
      }
    }
    return [...found];
  }

  return { example, lookup, explain, kindsIn };
}

export type Reference = ReturnType<typeof createReference>;
