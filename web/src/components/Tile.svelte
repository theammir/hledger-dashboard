<script lang="ts">
  import type { Widget } from "@hledger-dashboard/server/widget";
  import { untrack } from "svelte";
  import { ApiError, startAction, unwrap } from "../lib/api.ts";
  import { type Rect, repeatValues } from "../lib/dashboard/layout.ts";
  import {
    bindings,
    clickChanges,
    type DateRange,
    describe,
    selectedIndex,
    type Variable,
    type Variables,
  } from "../lib/dashboard/state.ts";
  import { fillTemplates } from "../lib/widget/build-option.ts";
  import Chart from "./Chart.svelte";

  // One widget: its query runs once, and its rows are drawn in one tile, or in
  // one tile per value of `view.repeat` (ADR 0018). The tiles are grid items of
  // the dashboard, placed at `rects`.
  type Bucket = NonNullable<Widget["definition"]["bucket"]>;
  type Row = Record<string, unknown>;
  let {
    widget,
    rects,
    range,
    vars,
    currency,
    tick,
    onvars,
    onedit,
    oncopies,
    onhide,
  }: {
    widget: Widget;
    /** Where the tiles go; one per copy, from the dashboard layout. */
    rects: Rect[];
    /** The dashboard range; a followed range variable replaces it. */
    range: DateRange;
    vars: Variables;
    currency: string;
    tick: number;
    onvars: (changes: Record<string, Variable | null>) => void;
    onedit: (w: Widget) => void;
    /** Reports how many tiles the widget needs once its rows are in. */
    oncopies: (count: number) => void;
    onhide: (value: string) => void;
  } = $props();

  let error = $state<string | null>(null);
  let drill = $state<string[]>([]);
  // Local choices start from the widget's defaults and are not saved.
  let windowChoice = $state(untrack(() => widget.definition.windowChoices?.[0] ?? "inherit"));
  let bucketChoice = $state<Bucket | undefined>(untrack(() => widget.definition.bucket));
  let rows = $state<Row[]>([]);
  let bound = $state<Record<string, string | number>>({});
  let loaded = $state(false);

  const definition = $derived(widget.definition);
  const drilldown = $derived(definition.interactions?.drilldown);
  const repeat = $derived(definition.view.repeat);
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
  /** One entry per tile: the copy's value (undefined for a plain widget) and its rows. */
  const copies = $derived(
    repeat
      ? repeatValues(rows, repeat.column, widget.grid.hidden).map((value) => ({
          value: value as string | undefined,
          rows: rows.filter((r) => String(r[repeat.column]) === value),
        }))
      : [{ value: undefined as string | undefined, rows }],
  );

  async function load(json: string) {
    const { api } = startAction();
    error = null;
    try {
      const result = await unwrap(
        api.api.widgets[":id"].data.$post({ param: { id: widget.id }, json: JSON.parse(json) }),
      );
      bound = result.params as Record<string, string | number>;
      rows = result.rows as Row[];
      loaded = true;
    } catch (e) {
      error =
        e instanceof ApiError ? `${e.problem.detail} (process ${e.problem.processId})` : String(e);
    }
  }

  function onClick(row: Row) {
    if (drilldown && (!drilldown.when || row[drilldown.when])) {
      drill = [...drill, String(row[drilldown.from])];
    }
    const changes = clickChanges(definition, row, vars);
    if (changes) onvars(changes);
  }

  const style = (r: Rect | undefined) =>
    r
      ? `grid-column: ${r.x + 1} / span ${r.w}; grid-row: ${r.y + 1} / span ${r.h}`
      : "display: none";

  $effect(() => {
    void [request, tick, currency, widget.version];
    untrack(() => load(request));
  });
  $effect(() => {
    oncopies(copies.length);
  });
</script>

{#each copies as copy, i (copy.value ?? "")}
  <div class="cell" style={style(rects[i])}>
    <div class="tile">
      <header>
        <h3>
          {fillTemplates(definition.title, {
            rows: copy.rows,
            params: bound,
            currency,
            repeat: copy.value,
          })}{#each drill as step}
            <span> › {step.split(":").at(-1)}</span>
          {/each}
          <!-- FEEDBACK(task2): the followed range is not shown for now, only followed
               values. Author's correction; see tasks/task2/ai/14-feedback-focus-chip.md -->
          {#each follow.following.filter((name) => name !== definition.follows?.range) as name}
            <span class="focus" title="Follows the dashboard variable {name}">
              · {describe(vars[name] ?? "")}</span
            >
          {/each}
        </h3>
        {#if i === 0}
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
        {/if}
        {#if copy.value !== undefined}
          <button
            onclick={() => onhide(copy.value as string)}
            title="Hide this chart; the widget editor shows it again">✕</button
          >
        {/if}
        <button class="edit" onclick={() => onedit(widget)} title="Edit">✎</button>
      </header>
      {#if error && i === 0}
        <p class="error">{error}</p>
      {/if}
      <Chart
        {definition}
        rows={copy.rows}
        params={bound}
        {currency}
        repeat={copy.value}
        selected={selectedIndex(definition, copy.rows, vars)}
        onclick={onClick}
      />
    </div>
  </div>
{:else}
  <!-- A repeated widget with every copy hidden, or no rows yet: one tile, so it can be edited. -->
  <div class="cell" style={style(rects[0])}>
    <div class="tile">
      <header>
        <h3>{loaded ? fillTemplates(definition.title, { rows: [], params: bound, currency }) : ""}</h3>
        <button class="edit" onclick={() => onedit(widget)} title="Edit">✎</button>
      </header>
      {#if error}
        <p class="error">{error}</p>
      {:else if loaded}
        <p class="empty">
          {(widget.grid.hidden ?? []).length > 0
            ? `All charts are hidden (${widget.grid.hidden?.join(", ")}); show them in the editor.`
            : "No data in this range."}
        </p>
      {/if}
    </div>
  </div>
{/each}

<style>
  .tile { background: #1b1b1b; border-radius: 8px; padding: 6px; display: flex; flex-direction: column; height: 100%; box-sizing: border-box; }
  header { display: flex; gap: 6px; align-items: center; }
  h3 { margin: 0 4px; font-size: 13px; color: #aaa; font-weight: 500; flex: 1; }
  .focus { color: #7fb8e0; }
  .error { color: #ff8a80; font-size: 12px; margin: 4px; }
  .empty { color: #888; font-size: 12px; margin: 8px 4px; }
  button, select { background: #2a2a2a; color: #ddd; border: 1px solid #444; border-radius: 4px; font-size: 12px; }
</style>
