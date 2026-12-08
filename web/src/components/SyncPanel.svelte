<script lang="ts">
  import { startAction, unwrap } from "../lib/api.ts";
  import { showError } from "../lib/toast.svelte.ts";

  type Run = {
    processId: string;
    trigger: string;
    outcome: string;
    startedAt: string;
    revision: string | null;
    errorCode: string | null;
    causedBy: string[];
  };
  let runs = $state<Run[]>([]);
  let note = $state("");

  async function refreshRuns() {
    const { api } = startAction();
    runs = (await unwrap(api.api.sync.runs.$get()).catch((e) => {
      showError(e);
      return [];
    })) as Run[];
  }

  async function syncNow() {
    const { api, processId } = startAction();
    try {
      const result = await unwrap(api.api.sync.$post());
      note = result.running
        ? `Queued after the current run (process ${processId})`
        : `Started (process ${processId})`;
      setTimeout(refreshRuns, 1500);
    } catch (e) {
      showError(e);
    }
  }

  async function refreshPrices() {
    const { api, processId } = startAction();
    try {
      const result = await unwrap(api.api.prices.refresh.$post());
      note = `${result.added} new prices (process ${processId})`;
    } catch (e) {
      showError(e);
    }
  }

  $effect(() => {
    refreshRuns();
  });
</script>

<div class="actions">
  <button onclick={syncNow}>Sync now</button>
  <button onclick={refreshPrices}>Refresh prices</button>
  <span>{note}</span>
</div>
<table>
  <thead>
    <tr>
      <th>Started</th>
      <th>Trigger</th>
      <th>Outcome</th>
      <th>Revision</th>
      <th>Process</th>
      <th>Caused by</th>
    </tr>
  </thead>
  <tbody>
    {#each runs as run (run.processId)}
      <tr>
        <td>{run.startedAt}</td>
        <td>{run.trigger}</td>
        <td>{run.outcome}{run.errorCode ? ` (${run.errorCode})` : ""}</td>
        <td>{run.revision?.slice(0, 10) ?? "—"}</td>
        <td><code>{run.processId}</code></td>
        <td>{run.causedBy.length}</td>
      </tr>
    {/each}
  </tbody>
</table>

<style>
  .actions { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: 4px 8px; border-bottom: 1px solid #333; }
  button { background: #2a2a2a; color: #ddd; border: 1px solid #444; border-radius: 4px; }
</style>
