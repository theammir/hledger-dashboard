/** One key of ECharts' option reference, e.g. `calendar.range` (ADR 0029). */
export interface DocEntry {
  /** `<part>.<key>`: the part is a component (`calendar`) or a series (`series-heatmap`). */
  path: string;
  /** The description as plain text, with ECharts' own examples. */
  text: string;
  /** As the reference writes it: `number | string | Array`. */
  type?: string;
  default?: string;
}

/** ECharts' option reference, read from the snapshot in server/vendor/echarts-docs/. */
export interface OptionDocs {
  /** The version of ECharts the snapshot was made for. */
  readonly echarts: string;
  /** The parts: every component and series type, e.g. `calendar`, `series-heatmap`. */
  parts(): string[];
  get(path: string): DocEntry | null;
  /** The keys directly under a part or a path, in the reference's order. */
  children(path: string): DocEntry[];
}
