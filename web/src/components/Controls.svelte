<script lang="ts">
  type Interval = "day" | "week" | "month" | "quarter" | "year";
  let {
    range = $bindable(),
    interval = $bindable(),
    currency,
    currencies,
    oncurrency,
    onadd,
  }: {
    range: { from: string; to: string };
    interval: Interval;
    currency: string;
    currencies: string[];
    oncurrency: (c: string) => void;
    onadd: () => void;
  } = $props();
</script>

<div class="controls">
  <label>From <input type="date" bind:value={range.from}></label>
  <label>To <input type="date" bind:value={range.to}></label>
  <label>
    Interval
    <select bind:value={interval}>
      {#each ["day", "week", "month", "quarter", "year"] as i}
        <option value={i}>{i}</option>
      {/each}
    </select>
  </label>
  <label>
    Currency
    <select value={currency} onchange={(e) => oncurrency(e.currentTarget.value)}>
      {#each currencies as c}
        <option value={c}>{c}</option>
      {/each}
    </select>
  </label>
  <button onclick={onadd}>+ Widget</button>
</div>

<style>
  .controls { display: flex; gap: 12px; align-items: center; margin-bottom: 10px; flex-wrap: wrap; }
  input, select, button { background: #2a2a2a; color: #ddd; border: 1px solid #444; border-radius: 4px; padding: 2px 6px; }
</style>
