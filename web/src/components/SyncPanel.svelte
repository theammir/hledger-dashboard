<script lang="ts">
  import { startAction, unwrap } from "../lib/api.ts";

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
    runs = (await unwrap(api.api.sync.runs.$get())) as Run[];
  }

  async function syncNow() {
    const { api, processId } = startAction();
    const result = await unwrap(api.api.sync.$post());
    note = result.running
      ? `Queued after the current run (process ${processId})`
      : `Started (process ${processId})`;
    await refreshUntilRecorded(processId);
  }

  /**
   * A run is listed once it has finished. A sync takes from under a second to
   * minutes, so the list is read again until the run this click caused is in it.
   */
  // A single refresh after 1.5 s missed runs that took longer; the E2E test of
  // Sync now (tests/e2e/journal.spec.ts) found it once ingest took 1.8 s.
  async function refreshUntilRecorded(processId: string) {
    const deadline = Date.now() + 120_000;
    for (let wait = 500; Date.now() < deadline; wait = Math.min(wait * 2, 10_000)) {
      await new Promise((resolve) => setTimeout(resolve, wait));
      await refreshRuns();
      if (runs.some((run) => run.causedBy.includes(processId))) return;
    }
  }

  $effect(() => {
    refreshRuns();
  });
</script>

<div class="actions">
  <button onclick={syncNow}>Sync now</button>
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
