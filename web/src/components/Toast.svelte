<script lang="ts">
  import { toasts } from "../lib/toast.svelte.ts";
</script>

<div class="toasts">
  {#each toasts as toast (toast.id)}
    <div class="toast">
      {toast.message}
      {#if toast.processId}
        <small>process {toast.processId}</small>
      {/if}
    </div>
  {/each}
</div>

<style>
  .toasts { position: fixed; right: 12px; bottom: 12px; display: grid; gap: 8px; z-index: 10; }
  .toast { background: #5c1f1f; color: #fff; padding: 8px 12px; border-radius: 6px; max-width: 420px; }
  small { display: block; opacity: 0.7; font-family: monospace; }
</style>
