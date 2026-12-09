<script lang="ts">
  import {
    type AssistTurn,
    type Draft,
    type DraftMark,
    overlay,
  } from "@hledger-dashboard/server/draft";
  import type { Section, Widget } from "@hledger-dashboard/server/widget";
  import { startAction, unwrap } from "../lib/api.ts";
  import { layout } from "../lib/dashboard/layout.ts";
  import {
    type DashboardState,
    type DateRange,
    fromQuery,
    type RangeChoice,
    resolveRange,
    toQuery,
    type Variable,
    withRange,
    withVars,
  } from "../lib/dashboard/state.ts";
  import { showError } from "../lib/toast.svelte.ts";
  import AssistDialog from "./AssistDialog.svelte";
  import Controls from "./Controls.svelte";
  import SectionEditor from "./SectionEditor.svelte";
  import Tile from "./Tile.svelte";
  import WidgetEditor from "./WidgetEditor.svelte";

  let sections = $state<Section[]>([]);
  let widgets = $state<Widget[]>([]);
  let settings = $state({ mainCurrency: "", version: 0 });
  let currencies = $state<string[]>([]);
  let span = $state<DateRange | null>(null);
  let loaded = $state(false);
  let tick = $state(0);
  let editing = $state<{ widget: Widget | null; section: string } | null>(null);
  let editingSection = $state<{ section: Section | null } | null>(null);
  // Folded on this page; a section not folded or unfolded here opens as saved (ADR 0019).
  let folded = $state<Record<string, boolean>>({});
  let assistant = $state<{ model: string } | null>(null);
  // The assistant's unsaved changes per section, previewed in place (ADR 0020).
  // Kept only in this page: a reload drops them.
  // The turns that led to the draft go with it: the bar shows their summaries, and
  // each further prompt sends them so it can build on them (ADR 0023).
  let drafts = $state<Record<string, { draft: Draft; turns: AssistTurn[] }>>({});
  let asking = $state<{ section: Section; widget: Widget | null } | null>(null);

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
  const inSection = (id: string) => widgets.filter((w) => w.sectionId === id);

  /** A tile on the page: a saved widget, or one as the section's draft shows it. */
  interface Shown {
    /** Unique on the page; a drafted widget's `draft-N` is only unique in its section. */
    key: string;
    widget: Widget;
    mark: DraftMark | null;
  }
  const shown = $derived(
    new Map(
      sections.map((s): [string, Shown[]] => {
        const saved = inSection(s.id);
        const entry = drafts[s.id];
        if (!entry) return [s.id, saved.map((widget) => ({ key: widget.id, widget, mark: null }))];
        return [
          s.id,
          overlay(saved, entry.draft).map((item) => {
            const base = saved.find((w) => w.id === item.id);
            const widget = {
              ...(base ?? { sectionId: s.id, origin: "llm", version: 0, updatedAt: "" }),
              id: item.id,
              definition: item.definition as Widget["definition"],
              grid: item.grid,
            } as Widget;
            return { key: base ? item.id : `${s.id}:${item.id}`, widget, mark: item.mark };
          }),
        ];
      }),
    ),
  );

  // FEEDBACK(task2): the bar showed only the model's summaries, so a widget it replaced
  // without being asked went unnoticed and was saved. Each change is listed by title.
  // Author's correction; see tasks/task2/ai/20-feedback-assistant-in-use.md
  function changeLines(sectionId: string, draft: Draft): string[] {
    const saved = inSection(sectionId);
    const titleOf = (id: string) => saved.find((w) => w.id === id)?.definition.title ?? id;
    const newTitle = (definition: unknown) => (definition as { title?: string }).title ?? "";
    return draft.map((c) =>
      c.op === "add"
        ? `new: ${newTitle(c.definition)}`
        : c.op === "replace"
          ? titleOf(c.widgetId) === newTitle(c.definition)
            ? `changed: ${titleOf(c.widgetId)}`
            : `changed: ${titleOf(c.widgetId)} → ${newTitle(c.definition)}`
          : `removed: ${titleOf(c.widgetId)}`,
    );
  }
  // Each section lays out its own grid; positions are inside it.
  const placement = $derived(
    new Map(
      sections.flatMap((s) => [
        ...layout(
          (shown.get(s.id) ?? []).map((t) => ({
            id: t.key,
            grid: t.widget.grid,
            copies: copies[t.key] ?? 1,
          })),
        ),
      ]),
    ),
  );
  const isFolded = (s: Section) => folded[s.id] ?? s.collapsed;

  /** The first free row under a section's tiles, for a new widget. */
  function bottom(id: string): number {
    const rects = inSection(id).flatMap((w) => placement.get(w.id) ?? []);
    return Math.max(0, ...rects.map((r) => r.y + r.h));
  }

  /** Hides one copy of a repeated widget; the choice is saved with its grid. */
  async function hide(widget: Widget, value: string) {
    const { api } = startAction();
    try {
      await unwrap(
        api.api.widgets[":id"].$put({
          param: { id: widget.id },
          json: {
            sectionId: widget.sectionId,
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

  async function move(section: Section, direction: "up" | "down") {
    const { api } = startAction();
    try {
      await unwrap(
        api.api.sections[":id"].$put({
          param: { id: section.id },
          json: {
            title: section.title,
            collapsed: section.collapsed,
            move: direction,
            version: section.version,
          },
        }),
      );
    } catch (e) {
      showError(e);
    }
    await load();
  }

  async function saveDraft(section: Section) {
    const entry = drafts[section.id];
    if (!entry) return;
    const { api } = startAction();
    try {
      await unwrap(
        api.api.sections[":id"].draft.$post({
          param: { id: section.id },
          json: { changes: entry.draft },
        }),
      );
      delete drafts[section.id];
    } catch (e) {
      showError(e);
    }
    await load();
  }

  function discardDraft(section: Section) {
    if (confirm(`Drop the assistant's unsaved changes to "${section.title}"?`)) {
      delete drafts[section.id];
    }
  }

  async function load() {
    const { api } = startAction();
    try {
      const data = await unwrap(api.api.dashboard.$get());
      sections = data.sections as Section[];
      widgets = data.widgets as Widget[];
      settings = data.settings;
      currencies = data.currencies;
      span = data.span;
      assistant = data.assistant;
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
/>

<!--
  FEEDBACK(task2): the variables were shown as chips with ✕ on a row of their own,
  which appeared on a click and pushed the page down. Author's correction: show no
  chips and no focus range for now. See tasks/task2/ai/14-feedback-focus-chip.md
-->

{#if loaded}
  {#each sections as section, i (section.id)}
    <section>
      <header>
        <button
          class="fold"
          title={isFolded(section) ? "Show this section" : "Fold this section (not saved)"}
          onclick={() => (folded[section.id] = !isFolded(section))}
        >
          {isFolded(section) ? "▸" : "▾"}
          <h2>{section.title}</h2>
        </button>
        <span class="count"
          >{inSection(section.id).length}
          {inSection(section.id).length === 1 ? "widget" : "widgets"}</span
        >
        {#if assistant}
          <button
            title="Ask the assistant to add, change or remove widgets here"
            onclick={() => (asking = { section, widget: null })}>✨</button
          >
        {/if}
        <button onclick={() => (editing = { widget: null, section: section.id })}>+ Widget</button>
        <button disabled={i === 0} title="Move up" onclick={() => move(section, "up")}>↑</button>
        <button
          disabled={i === sections.length - 1}
          title="Move down"
          onclick={() => move(section, "down")}>↓</button
        >
        <button title="Edit section" onclick={() => (editingSection = { section })}>✎</button>
      </header>
      {#if drafts[section.id]}
        {@const entry = drafts[section.id]}
        <div class="draft">
          <ul class="summary">
            {#each (entry?.turns ?? []).filter((t) => t.changes.length > 0) as turn}
              <li>✨ {turn.reply}</li>
            {/each}
            {#each changeLines(section.id, entry?.draft ?? []) as line}
              <li class="change">{line}</li>
            {/each}
          </ul>
          <span class="note"
            >{entry?.draft.length} unsaved {entry?.draft.length === 1 ? "change" : "changes"}</span
          >
          <button onclick={() => (asking = { section, widget: null })}>Refine…</button>
          <button onclick={() => saveDraft(section)}>Save</button>
          <button onclick={() => discardDraft(section)}>Discard</button>
        </div>
      {/if}
      {#if !isFolded(section)}
        <!-- A folded section renders no tiles, so its widgets run no queries. -->
        <div class="grid">
          {#each shown.get(section.id) ?? [] as { key, widget, mark } (key)}
            <svelte:boundary>
              <Tile
                {widget}
                {mark}
                rects={placement.get(key) ?? []}
                {range}
                vars={dash.vars}
                currency={settings.mainCurrency}
                {tick}
                onvars={(changes: Record<string, Variable | null>) => go(withVars(dash, changes))}
                onedit={(w) => (editing = { widget: w, section: w.sectionId })}
                oncopies={(count) => (copies[key] = count)}
                onhide={(value) => hide(widget, value)}
                onassist={assistant ? (w) => (asking = { section, widget: w }) : undefined}
              />
              {#snippet failed(error, reset)}
                {@const r = placement.get(key)?.[0] ?? widget.grid}
                <div
                  class="failed"
                  style="grid-column: {r.x + 1} / span {r.w}; grid-row: {r.y + 1} / span {r.h}"
                >
                  <p>
                    This widget failed to render: {error instanceof Error
                      ? error.message
                      : String(error)}
                  </p>
                  <button onclick={reset}>Retry</button>
                </div>
              {/snippet}
            </svelte:boundary>
          {/each}
        </div>
      {/if}
    </section>
  {/each}
  <button class="add-section" onclick={() => (editingSection = { section: null })}
    >+ Section</button
  >
{/if}

{#if editing}
  <WidgetEditor
    widget={editing.widget}
    {sections}
    section={editing.section}
    {bottom}
    onclose={(changed) => {
      editing = null;
      if (changed) load();
    }}
  />
{/if}

{#if editingSection}
  <SectionEditor
    section={editingSection.section}
    empty={editingSection.section ? inSection(editingSection.section.id).length === 0 : true}
    onclose={(changed) => {
      editingSection = null;
      if (changed) load();
    }}
  />
{/if}

{#if asking && assistant}
  {@const target = asking}
  <AssistDialog
    section={target.section}
    widget={target.widget}
    draft={drafts[target.section.id]?.draft ?? []}
    turns={drafts[target.section.id]?.turns ?? []}
    {range}
    model={assistant.model}
    onresult={(draft, turns) => {
      // Every change put back: nothing is left to save or build on.
      if (draft.length === 0) delete drafts[target.section.id];
      else drafts[target.section.id] = { draft, turns };
      folded[target.section.id] = false;
      asking = null;
    }}
    onclose={() => (asking = null)}
  />
{/if}

<style>
  section { margin-bottom: 14px; }
  header { display: flex; gap: 8px; align-items: center; border-bottom: 1px solid #333; padding: 4px 0; margin-bottom: 10px; }
  .fold { display: flex; gap: 8px; align-items: baseline; background: none; border: none; color: #ddd; cursor: pointer; padding: 0; }
  h2 { font-size: 15px; margin: 0; font-weight: 600; }
  .count { color: #777; font-size: 12px; flex: 1; }
  header > button:not(.fold), .add-section { background: #2a2a2a; color: #ddd; border: 1px solid #444; border-radius: 4px; font-size: 12px; }
  header > button:disabled { opacity: 0.4; }
  .grid { display: grid; grid-template-columns: repeat(12, 1fr); grid-auto-rows: 70px; gap: 10px; }
  .failed { background: #2a1515; color: #ff8a80; padding: 8px; border-radius: 8px; height: 100%; box-sizing: border-box; }
  .draft { display: flex; gap: 8px; align-items: center; background: #1d2330; border: 1px solid #34405a; border-radius: 6px; padding: 6px 8px; margin-bottom: 10px; font-size: 13px; }
  .draft .summary { flex: 1; color: #cfe0ff; list-style: none; margin: 0; padding: 0; }
  .draft .note { color: #8a9bb8; font-size: 12px; }
  .draft .change { color: #8a9bb8; font-size: 12px; padding-left: 1.4em; }
  .draft button { background: #2a2a2a; color: #ddd; border: 1px solid #444; border-radius: 4px; font-size: 12px; }
</style>
