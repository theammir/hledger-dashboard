<script lang="ts">
  import type { Widget } from "@hledger-dashboard/server/widget";
  import type { EChartsType } from "echarts";
  import { untrack } from "svelte";
  import { ApiError, startAction, unwrap } from "../lib/api.ts";
  import { buildOption } from "../lib/widget/build-option.ts";

  type Interval = "day" | "week" | "month" | "quarter" | "year";
  let {
    widget,
    range,
    interval,
    currency,
    tick,
    onedit,
  }: {
    widget: Widget;
    range: { from: string; to: string };
    interval: Interval;
    currency: string;
    tick: number;
    onedit: (w: Widget) => void;
  } = $props();

  let el: HTMLDivElement;
  // ECharts is loaded on first draw so the dashboard shell renders without it.
  let chart: EChartsType | null = null;
  let error = $state<string | null>(null);
  let drill = $state<string[]>([]);
  // The local window choice starts from the widget's first choice and is not saved.
  let windowChoice = $state(untrack(() => widget.definition.windowChoices?.[0] ?? "inherit"));
  let rows = $state<Array<Record<string, unknown>>>([]);

  const drilldown = $derived(widget.definition.interactions?.drilldown);
  const params = $derived(
    drilldown && drill.length > 0
      ? { [drilldown.param]: drill[drill.length - 1] ?? "" }
      : undefined,
  );

  async function load() {
    const { api } = startAction();
    error = null;
    try {
      const result = await unwrap(
        api.api.widgets[":id"].data.$post({
          param: { id: widget.id },
          json: {
            ...range,
            interval,
            ...(widget.definition.windowChoices ? { window: windowChoice } : {}),
            ...(params ? { params } : {}),
          },
        }),
      );
      rows = result.rows as Array<Record<string, unknown>>;
      await draw(result.params as Record<string, string | number>);
    } catch (e) {
      error =
        e instanceof ApiError ? `${e.problem.detail} (process ${e.problem.processId})` : String(e);
    }
  }

  async function draw(bound: Record<string, string | number>) {
    if (!chart) {
      const echarts = await import("echarts");
      chart = echarts.init(el, "dark", { renderer: "canvas" });
      chart.on("click", (event) => {
        const row = (event as { data?: unknown }).data as Record<string, unknown> | undefined;
        if (!drilldown || !row) return;
        if (drilldown.when && !row[drilldown.when]) return;
        drill = [...drill, String(row[drilldown.from])];
      });
      new ResizeObserver(() => chart?.resize()).observe(el);
    }
    chart?.setOption(buildOption(widget.definition, { rows, params: bound, currency }), true);
  }

  $effect(() => {
    void [
      range.from,
      range.to,
      interval,
      currency,
      tick,
      windowChoice,
      drill.length,
      widget.version,
    ];
    load();
  });
  $effect(() => () => chart?.dispose());
</script>

<div class="tile">
  <header>
    <h3>
      {widget.definition.title}{#each drill as step}
        <span> › {step.split(":").at(-1)}</span>
      {/each}
    </h3>
    {#if drill.length > 0}
      <button onclick={() => (drill = drill.slice(0, -1))}>← back</button>
    {/if}
    {#if widget.definition.windowChoices}
      <select bind:value={windowChoice}>
        {#each widget.definition.windowChoices as choice}
          <option value={choice}>{choice}</option>
        {/each}
      </select>
    {/if}
    <button class="edit" onclick={() => onedit(widget)} title="Edit">✎</button>
  </header>
  {#if error}
    <p class="error">{error}</p>
  {/if}
  <div class="chart" bind:this={el}></div>
</div>

<style>
  .tile { background: #1b1b1b; border-radius: 8px; padding: 6px; display: flex; flex-direction: column; height: 100%; box-sizing: border-box; }
  header { display: flex; gap: 6px; align-items: center; }
  h3 { margin: 0 4px; font-size: 13px; color: #aaa; font-weight: 500; flex: 1; }
  .chart { flex: 1; min-height: 0; }
  .error { color: #ff8a80; font-size: 12px; margin: 4px; }
  button, select { background: #2a2a2a; color: #ddd; border: 1px solid #444; border-radius: 4px; font-size: 12px; }
</style>
