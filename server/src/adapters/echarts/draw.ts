// Draws a widget's ECharts option on the server, to SVG with no browser (ADR 0027),
// and measures what came of it: whether ECharts threw or reported an error, how
// many shapes the drawing has, and how many elements each series drew.
import * as echarts from "echarts";
import type { DrawFacts } from "../../domain/checks/draw.ts";
import type { Drawer, DrawSize } from "../../ports/draw.ts";

/** The parts of ECharts' model this adapter reads; not in its public types. */
interface SeriesModel {
  subType: string;
  componentIndex: number;
  coordinateSystem?: { type: string; dimensions?: Array<string | { name: string }> };
  getData(): { count(): number };
  /** Graph and sankey: rows are the links, kept as the graph's edges. */
  getGraph?: () => { edgeData: { count(): number } };
}
interface Element {
  isGroup?: boolean;
  invisible?: boolean;
  ignore?: boolean;
}
interface Internals {
  getModel(): { getSeries(): SeriesModel[] };
  getViewOfSeriesModel(model: SeriesModel): {
    group: { traverse(fn: (el: Element) => void): void };
  };
}

const SHAPE = /<(path|rect|circle|ellipse|line|polygon|polyline|text|image)\b/g;

/** Shapes in the drawing, without the background rectangle every drawing has. */
function shapes(svg: string, size: DrawSize): number {
  const background = `<rect width="${size.width}" height="${size.height}" x="0" y="0"`;
  return svg.replace(background, "").match(SHAPE)?.length ?? 0;
}

/** Coordinate systems whose dimensions are fixed; a radar's or parallel's are the indicators. */
const FIXED_DIMENSIONS = new Set(["cartesian2d", "polar", "calendar", "geo", "single"]);

/** ECharts' source folders that do not name a part of the option. */
const SHARED = new Set(["helper", "common", "util", "visual"]);

/**
 * The part of the option whose ECharts code threw, read from the stack:
 * `echarts/lib/coord/calendar/Calendar.js` is the calendar, `lib/chart/bar/…` a bar
 * series. Code shared by every part (`lib/model`, `chart/helper`) is skipped.
 */
function partOf(stack: string | undefined): string | null {
  for (const [, kind, name] of (stack ?? "").matchAll(
    /echarts\/lib\/(chart|coord|component)\/(\w+)\//g,
  )) {
    if (!name || SHARED.has(name)) continue;
    if (kind === "chart") return `series-${name}`;
    if (name === "cartesian" || name === "axis") return "xAxis";
    if (name === "single") return "singleAxis";
    return name;
  }
  return null;
}

const message = (args: unknown[]) =>
  args
    .map((a) => (a instanceof Error ? a.message : String(a)))
    .join(" ")
    .trim();

export function createEchartsDrawer(): Drawer {
  return {
    draw(option: Record<string, unknown>, size: DrawSize): DrawFacts {
      const errors: string[] = [];
      const warnings: string[] = [];
      // ECharts reports a bad option (an unknown series type, a deprecated key) only
      // on the console. Drawing is synchronous, so the console is swapped for the
      // length of this call and nothing else can write to it meanwhile.
      const { error, warn } = console;
      console.error = (...args: unknown[]) => errors.push(message(args));
      console.warn = (...args: unknown[]) => warnings.push(message(args));
      const chart = echarts.init(null, null, { renderer: "svg", ssr: true, ...size });
      // Caught: translates — an error ECharts throws while drawing becomes a fact the
      // draw checks judge, with ECharts' own message.
      try {
        chart.setOption(option);
        const svg = chart.renderToSVGString();
        const internals = chart as unknown as Internals;
        const series = internals
          .getModel()
          .getSeries()
          .map((model) => {
            let drawn = 0;
            internals.getViewOfSeriesModel(model).group.traverse((el) => {
              if (!el.isGroup && !el.invisible && !el.ignore) drawn++;
            });
            const rows = (model.getGraph?.().edgeData ?? model.getData()).count();
            const coord = model.coordinateSystem;
            const dimensions =
              coord?.dimensions && FIXED_DIMENSIONS.has(coord.type)
                ? coord.dimensions.map((d) => (typeof d === "string" ? d : d.name))
                : undefined;
            return {
              index: model.componentIndex,
              type: model.subType,
              rows,
              drawn,
              ...(dimensions ? { dimensions } : {}),
            };
          });
        return { threw: null, threwIn: null, errors, warnings, shapes: shapes(svg, size), series };
      } catch (thrown) {
        const threwIn = partOf(thrown instanceof Error ? thrown.stack : undefined);
        return { threw: message([thrown]), threwIn, errors, warnings, shapes: 0, series: [] };
      } finally {
        console.error = error;
        console.warn = warn;
        chart.dispose();
      }
    },
  };
}
