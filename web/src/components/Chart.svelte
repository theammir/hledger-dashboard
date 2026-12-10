<script lang="ts">
  import { buildOption } from "@hledger-dashboard/server/view";
  import type { Widget } from "@hledger-dashboard/server/widget";
  import type { EChartsType } from "echarts";
  import { untrack } from "svelte";

  // One ECharts instance. A plain widget has one; a repeated widget (ADR 0018)
  // has one per copy, each drawn from that copy's rows.
  let {
    definition,
    rows,
    params,
    currency,
    selected,
    repeat,
    onclick,
  }: {
    definition: Widget["definition"];
    rows: Array<Record<string, unknown>>;
    params: Record<string, string | number>;
    currency: string;
    selected: number;
    repeat: string | undefined;
    onclick: (row: Record<string, unknown>) => void;
  } = $props();

  let el: HTMLDivElement;
  // ECharts is loaded on first draw so the dashboard shell renders without it.
  let chart: EChartsType | null = null;
  // FEEDBACK(task2): two draws could both start before the import finished; both
  // then called init (which returns the same instance) and added a click handler
  // each, so one click drilled down twice. The first draw now creates the chart and
  // later draws wait for it. See tasks/task2/ai/28-feedback-double-drilldown.md
  let creating: Promise<EChartsType> | null = null;

  function create(): Promise<EChartsType> {
    creating ??= import("echarts").then((echarts) => {
      const instance = echarts.init(el, "dark", { renderer: "canvas" });
      instance.on("click", (event) => {
        const row = (event as { data?: unknown }).data as Record<string, unknown> | undefined;
        if (row) onclick(row);
      });
      new ResizeObserver(() => instance.resize()).observe(el);
      chart = instance;
      return instance;
    });
    return creating;
  }

  async function draw() {
    await create();
    const option = buildOption(definition, {
      rows,
      params,
      currency,
      repeat,
      selected: selected >= 0 ? selected : undefined,
    });
    chart?.setOption(option, true);
    // Charts without an x axis (a pie) show the selection with ECharts' select state.
    const first = [option.series ?? []].flat()[0] as { selectedMode?: unknown } | undefined;
    if (selected >= 0 && first?.selectedMode) {
      chart?.dispatchAction({ type: "select", seriesIndex: 0, dataIndex: selected });
    }
  }

  $effect(() => {
    void [rows, selected, currency, definition];
    untrack(() => draw());
  });
  $effect(() => () => chart?.dispose());
</script>

<div class="chart" bind:this={el}></div>

<style>
  .chart { flex: 1; min-height: 0; }
</style>
