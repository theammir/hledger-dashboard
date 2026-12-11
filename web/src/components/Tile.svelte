<script lang="ts">
  import type { DraftMark } from "@hledger-dashboard/server/draft";
  import { fillTemplates } from "@hledger-dashboard/server/view";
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
  import Chart from "./Chart.svelte";

  // One widget: its query runs once, and its rows are drawn in one tile, or in
  // one tile per value of `view.repeat` (ADR 0018). The tiles are grid items of
  // the dashboard, placed at `rects`. In the assistant's preview (ADR 0020) a
  // drafted widget runs its unsaved definition and works like a saved one.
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
    mark = null,
    onassist,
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
    /** How the assistant's draft changes this widget; null when it does not. */
    mark?: DraftMark | null;
    /** Opens the assistant's prompt on this widget; absent when the assistant is off. */
    onassist?: ((w: Widget) => void) | undefined;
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
  // Added and replaced widgets are not saved yet; they query with their definition.
  const preview = $derived(mark === "added" || mark === "replaced");
  const previewKey = $derived(preview ? JSON.stringify(definition) : "");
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
    // Caught: recovers — a widget whose query fails shows the error inside its own tile,
    // so one broken widget does not toast on every refresh.
    try {
      const result = preview
        ? await unwrap(
            api.api.widgets.preview.data.$post({
              json: { ...JSON.parse(json), definition: widget.definition },
            }),
          )
        : await unwrap(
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
    void [request, tick, currency, widget.version, previewKey];
    untrack(() => load(request));
  });
  $effect(() => {
    oncopies(copies.length);
  });
</script>

<!-- A drafted widget is edited through the assistant; the editor saves at once. -->
{#snippet actions()}
  {#if onassist && mark !== "removed"}
    <button title="Ask the assistant about this widget" onclick={() => onassist?.(widget)}>✨</button>
  {/if}
  {#if mark === null}
    <button class="edit" onclick={() => onedit(widget)} title="Edit">✎</button>
  {/if}
{/snippet}

{#each copies as copy, i (copy.value ?? "")}
  <div class="cell {mark ?? ''}" style={style(rects[i])}>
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
        {#if mark && i === 0}
          <span class="mark" title="Not saved: the assistant's draft"
            >{{ added: "new", replaced: "changed", removed: "removed" }[mark]}</span
          >
        {/if}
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
        {#if copy.value !== undefined && mark === null}
          <button
            onclick={() => onhide(copy.value as string)}
            title="Hide this chart; the widget editor shows it again">✕</button
          >
        {/if}
        {@render actions()}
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
  <div class="cell {mark ?? ''}" style={style(rects[0])}>
    <div class="tile">
      <header>
        <h3>{loaded ? fillTemplates(definition.title, { rows: [], params: bound, currency }) : ""}</h3>
        {@render actions()}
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
  .mark { font-size: 11px; padding: 0 6px; border-radius: 8px; background: #333; color: #ccc; }
  .added .tile { outline: 1px solid #4caf50; }
  .added .mark { background: #1f3d22; color: #a5d6a7; }
  .replaced .tile { outline: 1px solid #ffb300; }
  .replaced .mark { background: #3d3214; color: #ffe082; }
  .removed { opacity: 0.4; }
</style>
