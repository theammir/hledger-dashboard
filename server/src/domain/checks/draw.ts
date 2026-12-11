// The draw stage of ADR 0027: the widget is drawn on the server with the same
// buildOption the browser uses, and a chart that fails to draw is rejected whatever
// the cause. These checks need no rule per failure; they judge what the drawing
// adapter measured. A named check in an earlier stage explains the causes it knows.
import type { WidgetDefinition } from "../widget.ts";
import { ALWAYS, type Check } from "./check.ts";

/** What drawing an ECharts option produced, as the drawing adapter measured it. */
export interface DrawFacts {
  /** The error ECharts threw while building or drawing the chart. */
  threw: string | null;
  /**
   * Where in ECharts it threw, as the option names that part: a component's key
   * (`calendar`, `xAxis`, `visualMap`) or `series-<type>`. Null when unknown.
   */
  threwIn: string | null;
  /** What ECharts reported with console.error (an unknown series type, …). */
  errors: string[];
  /** What ECharts reported with console.warn (deprecated options, …). */
  warnings: string[];
  /** Shapes and texts in the drawing, the axes and the graphic elements included. */
  shapes: number;
  /**
   * Each series ECharts kept, by its index in the option. `dimensions` are those of
   * its coordinate system (`x`, `y` on a grid; `time`, `value` on a calendar), for
   * the systems that have fixed ones; absent for the others (a pie, a radar).
   */
  series: Array<{
    index: number;
    type: string;
    rows: number;
    drawn: number;
    dimensions?: string[];
  }>;
}

/** When the draw threw: which key of `view.echarts` made it throw, as far as found. */
export interface DrawLocation {
  /** A key without which the chart draws, e.g. `series.0.xAxisIndex`. */
  path: string | null;
  /** The part of the option ECharts threw in, from DrawFacts.threwIn. */
  part: string | null;
  /** What ECharts' reference says about that key or part (ADR 0029). */
  reference: string;
}

export interface DrawSubject {
  definition: WidgetDefinition;
  facts: DrawFacts;
  /** Present when the draw threw. */
  location?: DrawLocation | undefined;
}

const seriesPath = (definition: WidgetDefinition, index: number) =>
  definition.view.seriesFor ? "view.seriesFor.template" : `view.echarts.series.${index}`;

/**
 * ECharts' own message rarely says what to change ("Cannot read properties of
 * undefined"), so the finding adds where it failed: the key without which the chart
 * draws, or else the part whose code threw, with what the reference says about it.
 */
// FEEDBACK(task2): the dashboard's model got only ECharts' message three times and
// gave up. See tasks/task2/ai/41-feedback-guide-every-widget-kind.md
const threw: Check<DrawSubject> = {
  id: "draw.threw",
  severity: ALWAYS,
  run({ definition, facts, location }) {
    if (!facts.threw) return [];
    const part = location?.part;
    const at = location?.path ?? (part && part in definition.view.echarts ? part : null);
    const where = location?.path
      ? ` The chart draws without view.echarts.${location.path}, so that key is what to fix.`
      : location?.part
        ? ` It failed in ECharts' code for ${location.part}.`
        : "";
    const reference = location?.reference ? `\n${location.reference}` : "";
    return [
      {
        path: at ? `view.echarts.${at}` : "view.echarts",
        message: `ECharts failed to draw the chart: ${facts.threw}.${where}${reference}`,
      },
    ];
  },
};

/** Keys of `encode` that every series takes, whatever its coordinate system. */
const ANY_SERIES = [
  "itemName",
  "seriesName",
  "itemId",
  "itemGroupId",
  "itemChildGroupId",
  "tooltip",
  "label",
  "value",
];

/**
 * An `encode` key that the series' coordinate system does not have (`x` on a
 * calendar, which has `time` and `value`) maps no column, so the series draws
 * nothing or draws it wrong. The dimensions come from ECharts, so this holds for
 * every coordinate system with fixed ones.
 */
const encodeDimension: Check<DrawSubject> = {
  id: "draw.encode-dimension",
  severity: ALWAYS,
  run({ definition, facts }) {
    const options = definition.view.seriesFor
      ? [definition.view.seriesFor.template]
      : [definition.view.echarts.series ?? []].flat();
    return facts.series.flatMap((s) => {
      const encode = (options[definition.view.seriesFor ? 0 : s.index] as { encode?: unknown })
        ?.encode;
      if (!s.dimensions || !encode || typeof encode !== "object") return [];
      const allowed = [...s.dimensions, ...ANY_SERIES];
      const wrong = Object.keys(encode).filter((k) => !allowed.includes(k));
      return wrong.length === 0
        ? []
        : [
            {
              path: `${seriesPath(definition, s.index)}.encode`,
              message: `encode ${wrong.map((k) => `"${k}"`).join(", ")} is not a dimension of this ${s.type} series' coordinate system; it has ${s.dimensions.map((d) => `"${d}"`).join(", ")} (and "itemName", "seriesName", "tooltip" like every series)`,
            },
          ];
    });
  },
};

const echartsError: Check<DrawSubject> = {
  id: "draw.echarts-error",
  severity: ALWAYS,
  run: ({ facts }) =>
    facts.errors.map((error) => ({ path: "view.echarts", message: `ECharts reported: ${error}` })),
};

// A warning is often a deprecated option that still draws, so it does not reject.
const echartsWarning: Check<DrawSubject> = {
  id: "draw.echarts-warning",
  severity: { editor: "warn", proposal: "warn" },
  run: ({ facts }) =>
    facts.warnings.map((warning) => ({
      path: "view.echarts",
      message: `ECharts warned: ${warning}`,
    })),
};

/**
 * A series that has rows but puts nothing on the chart: names on a value axis, a
 * graph without a layout, an encode that points at the wrong columns. A series
 * without rows is left alone: an empty range is not a broken view.
 */
const seriesDrewNothing: Check<DrawSubject> = {
  id: "draw.series-drew-nothing",
  severity: ALWAYS,
  run: ({ definition, facts }) =>
    facts.threw
      ? []
      : facts.series
          .filter((s) => s.rows > 0 && s.drawn === 0)
          .map((s) => ({
            path: seriesPath(definition, s.index),
            message: `this ${s.type} series has ${s.rows} rows but draws nothing; check that its encode names the right columns, that each axis's type fits the values on it, and the layout or coordinate system the series type needs`,
          })),
};

const nothingDrawn: Check<DrawSubject> = {
  id: "draw.nothing-drawn",
  severity: ALWAYS,
  run: ({ facts }) =>
    !facts.threw && facts.series.length === 0 && facts.shapes === 0
      ? [
          {
            path: "view.echarts",
            message: "the chart draws nothing: no series was kept and no graphic was drawn",
          },
        ]
      : [],
};

export const DRAW_CHECKS: readonly Check<DrawSubject>[] = [
  threw,
  echartsError,
  echartsWarning,
  encodeDimension,
  seriesDrewNothing,
  nothingDrawn,
];
