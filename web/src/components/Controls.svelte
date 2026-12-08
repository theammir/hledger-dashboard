<script lang="ts">
  import {
    type DateRange,
    QUICK_RANGES,
    type QuickRange,
    type RangeChoice,
  } from "../lib/dashboard/state.ts";

  let {
    choice,
    range,
    currency,
    currencies,
    onrange,
    oncurrency,
    onadd,
  }: {
    choice: RangeChoice;
    /** The dates `choice` resolves to, shown in the date inputs. */
    range: DateRange;
    currency: string;
    currencies: string[];
    onrange: (choice: RangeChoice) => void;
    oncurrency: (c: string) => void;
    onadd: () => void;
  } = $props();

  const quick = Object.entries(QUICK_RANGES) as Array<[QuickRange, string]>;
  const selected = $derived(typeof choice === "string" ? choice : "custom");
  // Editing a date turns the range into a fixed, custom one.
  const setDate = (key: "from" | "to", value: string) => {
    if (value) onrange({ ...range, [key]: value });
  };
</script>

<div class="controls">
  <label>
    Range
    <select
      value={selected}
      onchange={(e) => {
        const value = e.currentTarget.value;
        onrange(value === "custom" ? { ...range } : (value as QuickRange));
      }}
    >
      {#each quick as [key, label]}
        <option value={key}>{label}</option>
      {/each}
      <option value="custom">Custom</option>
    </select>
  </label>
  <input type="date" value={range.from} onchange={(e) => setDate("from", e.currentTarget.value)}>
  –
  <input type="date" value={range.to} onchange={(e) => setDate("to", e.currentTarget.value)}>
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
