<script lang="ts">
  import type { Grid, Section, Widget } from "@hledger-dashboard/server/widget";
  import { untrack } from "svelte";
  import { ApiError, startAction, unwrap } from "../lib/api.ts";

  let {
    widget,
    sections,
    section,
    bottom,
    onclose,
  }: {
    widget: Widget | null;
    sections: Section[];
    /** The section a new widget goes into; "+ Widget" of that section (ADR 0019). */
    section: string;
    /** The first free row under a section's tiles, where a new or moved widget goes. */
    bottom: (sectionId: string) => number;
    onclose: (changed: boolean) => void;
  } = $props();

  const blank = {
    title: "New widget",
    query: { sql: "SELECT count(*) AS txns FROM txn WHERE date BETWEEN $from AND $to" },
    view: {
      echarts: {
        graphic: [
          {
            type: "text",
            left: 8,
            top: 8,
            style: { text: "{{last.txns}}", fontSize: 28, fill: "#eee" },
          },
        ],
      },
    },
  };
  // The editor works on a copy; the parent remounts it for another widget.
  let definition = $state(untrack(() => JSON.stringify(widget?.definition ?? blank, null, 2)));
  let grid = $state(
    untrack((): Grid => ({ ...(widget?.grid ?? { x: 0, y: bottom(section), w: 4, h: 3 }) })),
  );
  let sectionId = $state(untrack(() => widget?.sectionId ?? section));

  // Grids are relative to the section, so a widget moved to another section
  // keeps its row only if it returns to its own; otherwise it goes under the
  // last tile there instead of leaving a gap above it.
  function pickSection() {
    grid.y = sectionId === widget?.sectionId ? widget.grid.y : bottom(sectionId);
  }
  let problems = $state<string[]>([]);
  // Saved, but with warnings (e.g. a followed variable no widget sets) to read before closing.
  let warnings = $state<string[] | null>(null);

  async function save() {
    problems = [];
    const { api } = startAction();
    // Caught: recovers — the problems (bad JSON, failed checks) are listed in the dialog,
    // which stays open with the user's definition.
    try {
      const body = { sectionId, definition: JSON.parse(definition), grid };
      const saved = widget
        ? await unwrap(
            api.api.widgets[":id"].$put({
              param: { id: widget.id },
              json: { ...body, version: widget.version },
            }),
          )
        : await unwrap(api.api.widgets.$post({ json: body }));
      if (saved.warnings.length > 0) warnings = saved.warnings;
      else onclose(true);
    } catch (e) {
      problems =
        e instanceof ApiError
          ? [
              e.problem.detail,
              ...(e.problem.errors ?? []).map((x) => `${x.path}: ${x.message}`),
              `process ${e.problem.processId}`,
            ]
          : [String(e)];
    }
  }

  async function remove() {
    if (!widget || !confirm(`Delete "${widget.definition.title}"?`)) return;
    const { api } = startAction();
    // Caught: recovers — the problem is shown in the dialog, which stays open.
    try {
      await unwrap(
        api.api.widgets[":id"].$delete({
          param: { id: widget.id },
          query: { version: String(widget.version) },
        }),
      );
      onclose(true);
    } catch (e) {
      problems = [e instanceof ApiError ? e.problem.detail : String(e)];
    }
  }
</script>

<div class="backdrop">
  <div class="editor">
    <h2>{widget ? "Edit widget" : "New widget"}</h2>
    <textarea bind:value={definition} spellcheck="false"></textarea>
    <div class="grid">
      <label
        >Section
        <select bind:value={sectionId} onchange={pickSection}>
          {#each sections as s (s.id)}
            <option value={s.id}>{s.title}</option>
          {/each}
        </select>
      </label>
      {#each ["x", "y", "w", "h"] as const as key}
        <label>{key} <input type="number" bind:value={grid[key]}></label>
      {/each}
    </div>
    {#if (grid.hidden ?? []).length > 0}
      <!-- Copies of a repeated widget hidden on the dashboard (ADR 0018). -->
      <div class="hidden">
        Hidden charts:
        {#each grid.hidden ?? [] as value (value)}
          <button
            title="Show {value} again (on Save)"
            onclick={() => (grid.hidden = (grid.hidden ?? []).filter((v) => v !== value))}
            >{value} ✕</button
          >
        {/each}
      </div>
    {/if}
    {#each problems as p}
      <p class="problem">{p}</p>
    {/each}
    {#if warnings}
      {#each warnings as w}
        <p class="warning">Saved. {w}</p>
      {/each}
      <div class="actions"><button onclick={() => onclose(true)}>Close</button></div>
    {:else}
    <div class="actions">
      <button onclick={save}>Save</button>
      {#if widget}
        <button onclick={remove}>Delete</button>
      {/if}
      <button onclick={() => onclose(false)}>Cancel</button>
    </div>
    {/if}
  </div>
</div>

<style>
  .backdrop { position: fixed; inset: 0; background: #000a; display: grid; place-items: center; z-index: 5; }
  .editor { background: #1e1e1e; padding: 16px; border-radius: 8px; width: min(900px, 95vw); }
  textarea { width: 100%; height: 50vh; font-family: monospace; font-size: 12px; background: #111; color: #ddd; }
  .grid { display: flex; gap: 12px; margin: 8px 0; }
  input { width: 60px; }
  .problem { color: #ff8a80; margin: 2px 0; font-size: 13px; }
  .warning { color: #ffca28; margin: 2px 0; font-size: 13px; }
  .actions { display: flex; gap: 8px; }
  .hidden { display: flex; gap: 6px; align-items: center; margin: 4px 0 8px; font-size: 13px; }
</style>
