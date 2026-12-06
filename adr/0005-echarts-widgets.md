> 🤖 Drafted by AI from [tasks/task1/ai/03-stack-answers.md](/tasks/task1/ai/03-stack-answers.md) and [tasks/task1/ai/04-sync-and-prices-answers.md](/tasks/task1/ai/04-sync-and-prices-answers.md); reviewed by the author.

# 0005. Apache ECharts for dashboard widgets

- Status: accepted
- Date: 2026-12-06
- Assignment: task1

## Context

Widgets need multi-level pie charts where clicking a category drills into its
subcategories, histograms, multi-line time series, and resizing inside a tile grid.
Later, an LLM should be able to define new widgets from a natural-language prompt
without backend changes. The author accepts some size cost for a library with these
features built in.

## Decision Drivers

- Drill-down, histograms, time series and resizing without custom drawing code.
- Widget definitions that are plain data, so an LLM can generate them safely.
- Reasonable bundle size when loaded lazily.

## Considered Options

### Option A: Apache ECharts

- Pro: sunburst charts drill down on click natively (`nodeClick: 'rootToNode'`); pies
  can drill down with animated transitions; histograms, treemaps, zoomable time series.
- Pro: a chart is a JSON `option` object that LLMs generate well, so a widget can
  be data rather than code.
- Pro: modular imports, so only the chart types in use are bundled.
- Con: the heaviest option even when tree-shaken (estimated 150–250 KB gzipped, not
  yet measured).

### Option B: uPlot

- Pro: very small (about 50 KB) and very fast for time series.
- Con: only line, bar and area series: no pies, no drill-down.

### Option C: Vega-Lite

- Pro: declarative grammar of graphics, also good for LLM generation.
- Con: drill-down needs hand-built selection parameters; runtime is about as large as
  ECharts.

### Option D: Chart.js

- Pro: small and simple.
- Con: no sunburst; drill-down and complex interaction are manual.

## Decision

Chosen: **Option A**. It is the only option with every required chart type and
interaction built in, and its JSON options suit LLM-generated widgets.

## Consequences

- Positive: a widget is stored as `{query, transform, echarts option, grid position}`.
  New widget types need no backend change.
- Negative: largest client dependency; it is loaded after first paint and split by
  chart type.
- Follow-up: tile layout uses a separate grid library (e.g. gridstack.js); charts call
  `resize()` when their tile changes size.
