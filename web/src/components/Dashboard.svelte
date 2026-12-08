<script lang="ts">
  import type { Widget } from "@hledger-dashboard/server/widget";
  import { startAction, unwrap } from "../lib/api.ts";
  import { showError } from "../lib/toast.svelte.ts";
  import Controls from "./Controls.svelte";
  import Tile from "./Tile.svelte";
  import WidgetEditor from "./WidgetEditor.svelte";

  let range = $state({ from: "2025-01-01", to: "2025-12-31" });
  let interval = $state<"day" | "week" | "month" | "quarter" | "year">("month");
  let widgets = $state<Widget[]>([]);
  let settings = $state({ mainCurrency: "", version: 0 });
  let currencies = $state<string[]>([]);
  let tick = $state(0);
  let editing = $state<{ widget: Widget | null } | null>(null);

  async function load() {
    const { api } = startAction();
    try {
      const dash = await unwrap(api.api.dashboard.$get());
      widgets = dash.widgets as Widget[];
      settings = dash.settings;
      currencies = dash.currencies;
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
    const events = new EventSource("/api/events");
    const refresh = () => {
      tick++;
      load();
    };
    events.addEventListener("revision", refresh);
    events.addEventListener("rates", refresh);
    return () => events.close();
  });
</script>

<Controls
  bind:range
  bind:interval
  currency={settings.mainCurrency}
  {currencies}
  oncurrency={setCurrency}
  onadd={() => (editing = { widget: null })}
/>

<div class="grid">
  {#each widgets as widget (widget.id)}
    <div
      style="grid-column: {widget.grid.x + 1} / span {widget.grid.w}; grid-row: {widget.grid.y + 1} / span {widget.grid.h}"
    >
      <svelte:boundary>
        <Tile
          {widget}
          {range}
          {interval}
          currency={settings.mainCurrency}
          {tick}
          onedit={(w) => (editing = { widget: w })}
        />
        {#snippet failed(error, reset)}
          <div class="failed">
            <p>
              This widget failed to render: {error instanceof Error ? error.message : String(error)}
            </p>
            <button onclick={reset}>Retry</button>
          </div>
        {/snippet}
      </svelte:boundary>
    </div>
  {/each}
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
</style>
