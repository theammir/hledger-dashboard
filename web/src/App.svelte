<script lang="ts">
  import type { AppType } from "@hledger-dashboard/server/app";
  import { hc } from "hono/client";

  const api = hc<AppType>("/");

  async function fetchHealth() {
    const res = await api.api.health.$get();
    return await res.json();
  }

  const health = fetchHealth();
</script>

<main>
  <h1>hledger dashboard</h1>
  {#await health}
    <p>Connecting to the server…</p>
  {:then status}
    <p>Server is up, hledger {status.hledger}.</p>
  {:catch}
    <p>Server is unreachable, or hledger is unavailable.</p>
  {/await}
</main>
