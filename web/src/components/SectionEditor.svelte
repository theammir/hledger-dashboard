<script lang="ts">
  import type { Section } from "@hledger-dashboard/server/widget";
  import { untrack } from "svelte";
  import { ApiError, startAction, unwrap } from "../lib/api.ts";

  // Title, "collapsed by default" and delete for a section (ADR 0019). Moving is
  // in the section header; folding there is not saved.
  let {
    section,
    empty,
    onclose,
  }: {
    section: Section | null;
    /** Whether the section has no widgets; only then it can be deleted. */
    empty: boolean;
    onclose: (changed: boolean) => void;
  } = $props();

  let title = $state(untrack(() => section?.title ?? "New section"));
  let collapsed = $state(untrack(() => section?.collapsed ?? false));
  let problems = $state<string[]>([]);

  function report(e: unknown) {
    problems =
      e instanceof ApiError
        ? [e.problem.detail, ...(e.problem.errors ?? []).map((x) => `${x.path}: ${x.message}`)]
        : [String(e)];
  }

  async function save() {
    const { api } = startAction();
    // Caught: recovers — the problem is shown in the dialog, which stays open with the
    // user's input.
    try {
      if (section) {
        await unwrap(
          api.api.sections[":id"].$put({
            param: { id: section.id },
            json: { title, collapsed, version: section.version },
          }),
        );
      } else {
        await unwrap(api.api.sections.$post({ json: { title, collapsed } }));
      }
      onclose(true);
    } catch (e) {
      report(e);
    }
  }

  async function remove() {
    if (!section || !confirm(`Delete the section "${section.title}"?`)) return;
    const { api } = startAction();
    // Caught: recovers — the problem is shown in the dialog, which stays open.
    try {
      await unwrap(
        api.api.sections[":id"].$delete({
          param: { id: section.id },
          query: { version: String(section.version) },
        }),
      );
      onclose(true);
    } catch (e) {
      report(e);
    }
  }
</script>

<div class="backdrop">
  <div class="editor">
    <h2>{section ? "Edit section" : "New section"}</h2>
    <label>Title <input bind:value={title} maxlength="80" /></label>
    <label><input type="checkbox" bind:checked={collapsed} /> Collapsed when the dashboard opens</label>
    {#each problems as p}
      <p class="problem">{p}</p>
    {/each}
    <div class="actions">
      <button onclick={save}>Save</button>
      {#if section}
        <button
          onclick={remove}
          disabled={!empty}
          title={empty ? "Delete this section" : "Move or delete its widgets first"}>Delete</button
        >
      {/if}
      <button onclick={() => onclose(false)}>Cancel</button>
    </div>
  </div>
</div>

<style>
  .backdrop { position: fixed; inset: 0; background: #000a; display: grid; place-items: center; z-index: 5; }
  .editor { background: #1e1e1e; padding: 16px; border-radius: 8px; width: min(420px, 95vw); display: flex; flex-direction: column; gap: 10px; }
  h2 { margin: 0; font-size: 16px; }
  input:not([type]) { width: 100%; box-sizing: border-box; background: #111; color: #ddd; border: 1px solid #444; padding: 4px; }
  .problem { color: #ff8a80; margin: 2px 0; font-size: 13px; }
  .actions { display: flex; gap: 8px; }
</style>
