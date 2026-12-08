<script lang="ts">
  import type { Widget } from "@hledger-dashboard/server/widget";
  import type { EChartsType } from "echarts";
  import { untrack } from "svelte";
  import { ApiError, startAction, unwrap } from "../lib/api.ts";
  import {
    bindings,
    clickChanges,
    type DateRange,
    describe,
    selectedIndex,
    type Variable,
    type Variables,
  } from "../lib/dashboard/state.ts";
  import { buildOption } from "../lib/widget/build-option.ts";

  type Bucket = NonNullable<Widget["definition"]["bucket"]>;
  let {
    widget,
    range,
    vars,
    currency,
    tick,
    onvars,
    onedit,
  }: {
    widget: Widget;
    /** The dashboard range; a followed range variable replaces it. */
    range: DateRange;
    vars: Variables;
    currency: string;
    tick: number;
    onvars: (changes: Record<string, Variable | null>) => void;
    onedit: (w: Widget) => void;
  } = $props();

  let el: HTMLDivElement;
  // ECharts is loaded on first draw so the dashboard shell renders without it.
  let chart: EChartsType | null = null;
  let error = $state<string | null>(null);
  let drill = $state<string[]>([]);
  // Local choices start from the widget's defaults and are not saved.
  let windowChoice = $state(untrack(() => widget.definition.windowChoices?.[0] ?? "inherit"));
  let bucketChoice = $state<Bucket | undefined>(untrack(() => widget.definition.bucket));
  let rows = $state<Array<Record<string, unknown>>>([]);
  let bound = $state<Record<string, string | number>>({});

  const definition = $derived(widget.definition);
  const drilldown = $derived(definition.interactions?.drilldown);
  const follow = $derived(bindings(definition, range, vars));
  // Serialised so the load effect re-runs on a changed value, not on every new object.
  const request = $derived(
    JSON.stringify({
      ...follow.range,
      ...(definition.bucketChoices ? { bucket: bucketChoice } : {}),
      ...(definition.windowChoices ? { window: windowChoice } : {}),
      params: {
        ...follow.params,
        ...(drilldown && drill.length > 0 ? { [drilldown.param]: drill.at(-1) ?? "" } : {}),
      },
    }),
  );
  const selected = $derived(selectedIndex(definition, rows, vars));

  async function load(json: string) {
    const { api } = startAction();
    error = null;
    try {
      const result = await unwrap(
        api.api.widgets[":id"].data.$post({ param: { id: widget.id }, json: JSON.parse(json) }),
      );
      bound = result.params as Record<string, string | number>;
      rows = result.rows as Array<Record<string, unknown>>;
    } catch (e) {
      error =
        e instanceof ApiError ? `${e.problem.detail} (process ${e.problem.processId})` : String(e);
    }
  }

  function onClick(event: unknown) {
    const row = (event as { data?: unknown }).data as Record<string, unknown> | undefined;
    if (!row) return;
    if (drilldown && (!drilldown.when || row[drilldown.when])) {
      drill = [...drill, String(row[drilldown.from])];
    }
    const changes = clickChanges(definition, row, vars);
    if (changes) onvars(changes);
  }

  async function draw() {
    if (!chart) {
      const echarts = await import("echarts");
      chart = echarts.init(el, "dark", { renderer: "canvas" });
      chart.on("click", onClick);
      new ResizeObserver(() => chart?.resize()).observe(el);
    }
    const option = buildOption(definition, {
      rows,
      params: bound,
      currency,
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
    void [request, tick, currency, widget.version];
    untrack(() => load(request));
  });
  $effect(() => {
    void [rows, selected, currency];
    untrack(() => draw());
  });
  $effect(() => () => chart?.dispose());
</script>

<div class="tile">
  <header>
    <h3>
      {definition.title}{#each drill as step}
        <span> › {step.split(":").at(-1)}</span>
      {/each}
      {#each follow.following as name}
        <span class="focus" title="Follows the dashboard variable {name}">
          · {describe(vars[name] ?? "")}</span
        >
      {/each}
    </h3>
    {#if drill.length > 0}
      <button onclick={() => (drill = drill.slice(0, -1))}>← back</button>
    {/if}
    {#if definition.bucketChoices}
      <select bind:value={bucketChoice} title="Bucket size">
        {#each definition.bucketChoices as choice}
          <option value={choice}>{choice}</option>
        {/each}
      </select>
    {/if}
    {#if definition.windowChoices}
      <select bind:value={windowChoice} title="Window">
        {#each definition.windowChoices as choice}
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
  .focus { color: #7fb8e0; }
  .chart { flex: 1; min-height: 0; }
  .error { color: #ff8a80; font-size: 12px; margin: 4px; }
  button, select { background: #2a2a2a; color: #ddd; border: 1px solid #444; border-radius: 4px; font-size: 12px; }
</style>
