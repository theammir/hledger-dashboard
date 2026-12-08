<script lang="ts">
  import type { Widget } from "@hledger-dashboard/server/widget";
  import { startAction, unwrap } from "../lib/api.ts";
  import { layout } from "../lib/dashboard/layout.ts";
  import {
    type DashboardState,
    type DateRange,
    describe,
    fromQuery,
    type RangeChoice,
    resolveRange,
    toQuery,
    type Variable,
    withRange,
    withVars,
  } from "../lib/dashboard/state.ts";
  import { showError } from "../lib/toast.svelte.ts";
  import Controls from "./Controls.svelte";
  import Tile from "./Tile.svelte";
  import WidgetEditor from "./WidgetEditor.svelte";

  let widgets = $state<Widget[]>([]);
  let settings = $state({ mainCurrency: "", version: 0 });
  let currencies = $state<string[]>([]);
  let span = $state<DateRange | null>(null);
  let loaded = $state(false);
  let tick = $state(0);
  let editing = $state<{ widget: Widget | null } | null>(null);

  // The URL hash is the source of truth: every change goes through it, so the
  // back button and shared links work, and this copy follows on "hashchange".
  const readHash = () => fromQuery(location.hash.split("?")[1] ?? "");
  let dash = $state<DashboardState>(readHash());
  const go = (next: DashboardState) => {
    location.hash = `dashboard?${toQuery(next)}`;
  };

  const today = new Date().toLocaleDateString("sv");
  const range = $derived(resolveRange(dash.range, today, span));
  // Tiles per widget, reported by each tile once its rows are in (ADR 0018).
  let copies = $state<Record<string, number>>({});
  const placement = $derived(
    layout(widgets.map((w) => ({ id: w.id, grid: w.grid, copies: copies[w.id] ?? 1 }))),
  );

  /** Hides one copy of a repeated widget; the choice is saved with its grid. */
  async function hide(widget: Widget, value: string) {
    const { api } = startAction();
    try {
      await unwrap(
        api.api.widgets[":id"].$put({
          param: { id: widget.id },
          json: {
            definition: widget.definition,
            grid: { ...widget.grid, hidden: [...(widget.grid.hidden ?? []), value] },
            version: widget.version,
          },
        }),
      );
    } catch (e) {
      showError(e);
    }
    await load();
  }

  async function load() {
    const { api } = startAction();
    try {
      const data = await unwrap(api.api.dashboard.$get());
      widgets = data.widgets as Widget[];
      settings = data.settings;
      currencies = data.currencies;
      span = data.span;
      loaded = true;
    } catch (e) {
      showError(e);
    }
  }

  async function setCurrency(currency: string) {
    const { api } = startAction();
    try {
      settings = await unwrap(
        api.api.settings["main-currency"].$put({ json: { currency, version: settings.version } }),
      );
      tick++;
    } catch (e) {
      showError(e);
      await load();
    }
  }

  $effect(() => {
    load();
    const onHash = () => {
      dash = readHash();
    };
    addEventListener("hashchange", onHash);
    const events = new EventSource("/api/events");
    const refresh = () => {
      tick++;
      load();
    };
    events.addEventListener("revision", refresh);
    events.addEventListener("rates", refresh);
    return () => {
      events.close();
      removeEventListener("hashchange", onHash);
    };
  });
</script>

<Controls
  choice={dash.range}
  {range}
  currency={settings.mainCurrency}
  {currencies}
  onrange={(choice: RangeChoice) => go(withRange(dash, choice))}
  oncurrency={setCurrency}
  onadd={() => (editing = { widget: null })}
/>

{#if Object.keys(dash.vars).length > 0}
  <div class="chips">
    {#each Object.entries(dash.vars) as [name, value] (name)}
      <span class="chip">
        {name}: {describe(value)}
        <button title="Clear {name}" onclick={() => go(withVars(dash, { [name]: null }))}>✕</button>
      </span>
    {/each}
  </div>
{/if}

<div class="grid">
  {#if loaded}
    {#each widgets as widget (widget.id)}
      <svelte:boundary>
        <Tile
          {widget}
          rects={placement.get(widget.id) ?? []}
          {range}
          vars={dash.vars}
          currency={settings.mainCurrency}
          {tick}
          onvars={(changes: Record<string, Variable | null>) => go(withVars(dash, changes))}
          onedit={(w) => (editing = { widget: w })}
          oncopies={(count) => (copies[widget.id] = count)}
          onhide={(value) => hide(widget, value)}
        />
        {#snippet failed(error, reset)}
          {@const r = placement.get(widget.id)?.[0] ?? widget.grid}
          <div
            class="failed"
            style="grid-column: {r.x + 1} / span {r.w}; grid-row: {r.y + 1} / span {r.h}"
          >
            <p>
              This widget failed to render: {error instanceof Error ? error.message : String(error)}
            </p>
            <button onclick={reset}>Retry</button>
          </div>
        {/snippet}
      </svelte:boundary>
    {/each}
  {/if}
</div>

{#if editing}
  <WidgetEditor
    widget={editing.widget}
    onclose={(changed) => {
      editing = null;
      if (changed) load();
    }}
  />
{/if}

<style>
  .grid { display: grid; grid-template-columns: repeat(12, 1fr); grid-auto-rows: 70px; gap: 10px; }
  .failed { background: #2a1515; color: #ff8a80; padding: 8px; border-radius: 8px; height: 100%; box-sizing: border-box; }
  .chips { display: flex; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
  .chip { background: #263238; color: #cfe8ff; border-radius: 12px; padding: 2px 4px 2px 10px; font-size: 12px; }
  .chip button { background: none; border: none; color: #9ab; cursor: pointer; }
</style>
