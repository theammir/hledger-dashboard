<script lang="ts">
  import Dashboard from "./components/Dashboard.svelte";
  import JournalEditor from "./components/JournalEditor.svelte";
  import PricesPanel from "./components/PricesPanel.svelte";
  import SyncPanel from "./components/SyncPanel.svelte";
  import Toast from "./components/Toast.svelte";

  const tabs = ["dashboard", "journal", "prices", "sync"] as const;
  let tab = $state<(typeof tabs)[number]>("dashboard");
  $effect(() => {
    const fromHash = () => {
      // The dashboard keeps its own state after "?" (lib/dashboard/state.ts).
      const hash = location.hash.slice(1).split("?")[0] ?? "";
      tab = (tabs as readonly string[]).includes(hash)
        ? (hash as (typeof tabs)[number])
        : "dashboard";
    };
    fromHash();
    addEventListener("hashchange", fromHash);
    return () => removeEventListener("hashchange", fromHash);
  });
</script>

<main>
  <header>
    <h1>hledger dashboard</h1>
    {#each tabs as t}
      <a href={`#${t}`} class:active={tab === t}>{t}</a>
    {/each}
  </header>
  {#if tab === "dashboard"}
    <Dashboard />
  {:else if tab === "journal"}
    <JournalEditor />
  {:else if tab === "prices"}
    <PricesPanel />
  {:else}
    <SyncPanel />
  {/if}
</main>
<Toast />

<style>
  :global(body) { background: #111; color: #ddd; font: 13px system-ui, sans-serif; margin: 12px; }
  header { display: flex; gap: 14px; align-items: baseline; margin-bottom: 10px; }
  h1 { font-size: 16px; margin: 0; }
  a { color: #888; text-decoration: none; }
  a.active { color: #fff; border-bottom: 2px solid #4caf50; }
</style>
