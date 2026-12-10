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
  /** What ECharts reported with console.error (an unknown series type, …). */
  errors: string[];
  /** What ECharts reported with console.warn (deprecated options, …). */
  warnings: string[];
  /** Shapes and texts in the drawing, the axes and the graphic elements included. */
  shapes: number;
  /** Each series ECharts kept, by its index in the option. */
  series: Array<{ index: number; type: string; rows: number; drawn: number }>;
}

export interface DrawSubject {
  definition: WidgetDefinition;
  facts: DrawFacts;
}

const seriesPath = (definition: WidgetDefinition, index: number) =>
  definition.view.seriesFor ? "view.seriesFor.template" : `view.echarts.series.${index}`;

const threw: Check<DrawSubject> = {
  id: "draw.threw",
  severity: ALWAYS,
  run: ({ facts }) =>
    facts.threw
      ? [{ path: "view.echarts", message: `ECharts failed to draw the chart: ${facts.threw}` }]
      : [],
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
  seriesDrewNothing,
  nothingDrawn,
];
