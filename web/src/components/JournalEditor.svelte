<script lang="ts">
  import { ApiError, startAction, unwrap } from "../lib/api.ts";
  import { showError } from "../lib/toast.svelte.ts";

  let files = $state<string[]>([]);
  let path = $state("");
  let content = $state("");
  let revision = $state("");
  let message = $state<{ kind: "ok" | "error"; text: string } | null>(null);

  async function open(next: string) {
    const { api } = startAction();
    try {
      const file = await unwrap(
        api.api.journal.files[":path{.+}"].$get({
          param: { path: encodeURIComponent(next) },
        }),
      );
      path = file.path;
      content = file.content;
      revision = file.revision;
      message = null;
    } catch (e) {
      showError(e);
    }
  }

  async function save() {
    const { api, processId } = startAction();
    try {
      const result = await unwrap(
        api.api.journal.files[":path{.+}"].$put({
          param: { path: encodeURIComponent(path) },
          header: { "if-match": revision },
          json: { content },
        }),
      );
      revision = result.revision;
      message = { kind: "ok", text: `Saved (process ${processId})` };
    } catch (e) {
      if (e instanceof ApiError && e.problem.status === 409) {
        message = {
          kind: "error",
          text: "The journal changed since you opened it. Reload the file and apply your edit again.",
        };
      } else if (e instanceof ApiError) {
        const where = e.problem.details?.file
          ? ` at ${e.problem.details.file}:${e.problem.details.line}`
          : "";
        message = {
          kind: "error",
          text: `${e.problem.detail}${where} (process ${e.problem.processId})`,
        };
      } else {
        showError(e);
      }
    }
  }

  $effect(() => {
    const { api } = startAction();
    unwrap(api.api.journal.files.$get())
      .then((list) => {
        files = list.files;
        if (list.files[0])
          open(list.files.includes("2025.journal") ? "2025.journal" : list.files[0]);
      })
      .catch(showError);
  });
</script>

<div class="journal">
  <nav>
    {#each files as f}
      <button class:active={f === path} onclick={() => open(f)}>{f}</button>
    {/each}
  </nav>
  <section>
    <textarea bind:value={content} spellcheck="false"></textarea>
    <div class="bar">
      <button onclick={save} disabled={!path}>Save</button>
      <button onclick={() => open(path)} disabled={!path}>Reload</button>
      {#if message}
        <span class={message.kind}>{message.text}</span>
      {/if}
    </div>
  </section>
</div>

<style>
  .journal { display: grid; grid-template-columns: 180px 1fr; gap: 10px; }
  nav { display: grid; gap: 4px; align-content: start; }
  textarea { width: 100%; height: 70vh; font-family: monospace; font-size: 12px; background: #111; color: #ddd; }
  .bar { display: flex; gap: 8px; align-items: center; }
  .active { outline: 1px solid #4caf50; }
  .ok { color: #81c784; }
  .error { color: #ff8a80; white-space: pre-wrap; font-family: monospace; }
  button { background: #2a2a2a; color: #ddd; border: 1px solid #444; border-radius: 4px; }
</style>
