// Strings inside a widget's view that the dashboard fills in (ADR 0013): named
// formatters ("$fmt:money") and value templates ("{{last.total|money}}"). Kept free
// of zod because the web app imports it at runtime, so the server's checks and the
// browser's rendering read the same patterns.

export const FORMATS = ["money", "compact", "percent"] as const;
export type FormatName = (typeof FORMATS)[number];

/** `{{last.col}}`, `{{first.col}}` or `{{params.name}}`, with an optional `|format`. */
export const TEMPLATE =
  /\{\{(last|first|params)\.([A-Za-z0-9_]+)(?:\|(money|compact|percent))?\}\}/g;

/**
 * ECharts' own `{@column}` label template (not `{@[1]}`, a dimension index). The
 * dashboard adds an optional `|format`, as in `"{b}: {@amount|money} ({d}%)"`;
 * a string with a formatted column becomes a formatter function in the browser.
 */
const ECHARTS_COLUMN = /\{@([^}|[][^}|]*)(\|[^}]*)?\}/g;

/** True when a string uses `{@column|format}`, so ECharts cannot fill it alone. */
export function hasFormattedColumn(text: string): boolean {
  for (const match of text.matchAll(ECHARTS_COLUMN)) if (match[2]) return true;
  return false;
}

/** What is wrong with one string of a view, if anything; written for whoever wrote it. */
export function stringProblem(text: string): string | null {
  if (text.startsWith("$fmt:")) {
    const name = text.slice(5);
    return (FORMATS as readonly string[]).includes(name)
      ? null
      : `unknown formatter "${text}"; use ${FORMATS.map((f) => `"$fmt:${f}"`).join(", ")} as the whole string`;
  }
  const rest = text.replaceAll(TEMPLATE, "").replaceAll("{{repeat}}", "");
  if (rest.includes("{{")) {
    return `unknown template in "${text}"; templates are {{last.<column>}}, {{first.<column>}} or {{params.<name>}}, optionally with |money, |compact or |percent, and {{repeat}}`;
  }
  for (const match of text.matchAll(ECHARTS_COLUMN)) {
    const format = match[2]?.slice(1);
    if (format !== undefined && !(FORMATS as readonly string[]).includes(format)) {
      return `"${match[0]}": unknown format "${format}"; use |money, |compact or |percent, or no format`;
    }
  }
  return null;
}

/** Result columns a string reads: `{{last.col}}`, `{{first.col}}` and `{@col}`. */
export function stringColumns(text: string): string[] {
  const columns: string[] = [];
  for (const [, scope, name] of text.matchAll(TEMPLATE)) {
    if (scope !== "params" && name) columns.push(name);
  }
  for (const [, name] of text.matchAll(ECHARTS_COLUMN)) {
    if (name) columns.push(name);
  }
  return columns;
}
