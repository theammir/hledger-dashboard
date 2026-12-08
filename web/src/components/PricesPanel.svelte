<script lang="ts">
  import { ApiError, startAction, unwrap } from "../lib/api.ts";
  import { showError } from "../lib/toast.svelte.ts";

  const MANUAL = "manual";

  async function fetchOverview() {
    const { api } = startAction();
    return unwrap(api.api.prices.$get());
  }
  type Overview = Awaited<ReturnType<typeof fetchOverview>>;
  type Row = Overview["commodities"][number];
  type Draft = { source: string; quote: string; ticker: string };
  type Tested = { rows: Array<{ date: string; rate: string }> } | { error: string };

  let overview = $state<Overview | null>(null);
  let files = $state<string[]>([]);
  let pricesFile = $state("");
  let drafts = $state<Record<string, Draft>>({});
  let tested = $state<Record<string, Tested>>({});
  // FEEDBACK(task2): Save had no guard against a second click. Saving fetches prices
  // with pricehist, which takes seconds, so a double-click started a second save and
  // fetch. Author's correction; see tasks/task2/ai/18-amend-0016-and-save-guard-input.md
  // Holds the commodities whose Save is running.
  let saving = $state<Record<string, true>>({});
  let note = $state("");

  /** The form starts from the saved source, else from the suggestion. */
  function draftOf(row: Row): Draft {
    const from = row.config ?? row.suggestion;
    return {
      source: from?.source ?? "yahoo",
      quote: from?.quote ?? overview?.mainCurrency ?? "",
      ticker: from?.ticker ?? "",
    };
  }

  async function load() {
    try {
      const { api } = startAction();
      const [next, journalFiles] = await Promise.all([
        fetchOverview(),
        unwrap(api.api.journal.files.$get()),
      ]);
      overview = next;
      files = journalFiles.files;
      pricesFile = next.pricesFile;
      drafts = Object.fromEntries(next.commodities.map((row) => [row.commodity, draftOf(row)]));
    } catch (e) {
      showError(e);
    }
  }

  function body(commodity: string) {
    const draft = drafts[commodity] as Draft;
    const manual = draft.source === MANUAL;
    return {
      source: draft.source,
      quote: manual ? null : draft.quote,
      ticker: manual ? null : draft.ticker,
    };
  }

  function problemText(e: ApiError): string {
    const fields = (e.problem.errors ?? []).map((f) => `${f.path}: ${f.message}`).join("; ");
    return fields ? `${e.problem.detail} (${fields})` : e.problem.detail;
  }

  async function test(commodity: string) {
    const { api } = startAction();
    try {
      tested[commodity] = await unwrap(
        api.api.prices.sources[":commodity"].test.$post({
          param: { commodity: encodeURIComponent(commodity) },
          json: body(commodity),
        }),
      );
    } catch (e) {
      if (e instanceof ApiError) tested[commodity] = { error: problemText(e) };
      else showError(e);
    }
  }

  async function save(row: Row) {
    if (saving[row.commodity]) return;
    saving[row.commodity] = true;
    const { api, processId } = startAction();
    try {
      const result = await unwrap(
        api.api.prices.sources[":commodity"].$put({
          param: { commodity: encodeURIComponent(row.commodity) },
          json: { ...body(row.commodity), version: row.config?.version ?? null },
        }),
      );
      const failed = result.failed.map((f) => `${f.commodity}: ${f.message}`).join("; ");
      note = `${row.commodity} saved, ${result.added} new prices${failed ? `; failed: ${failed}` : ""} (process ${processId})`;
      delete tested[row.commodity];
      await load();
    } catch (e) {
      if (e instanceof ApiError && e.problem.status !== 409) {
        tested[row.commodity] = { error: problemText(e) };
      } else {
        showError(e);
      }
    } finally {
      delete saving[row.commodity];
    }
  }

  async function remove(row: Row) {
    if (!row.config) return;
    const { api } = startAction();
    try {
      await unwrap(
        api.api.prices.sources[":commodity"].$delete({
          param: { commodity: encodeURIComponent(row.commodity) },
          query: { version: String(row.config.version) },
        }),
      );
      await load();
    } catch (e) {
      showError(e);
    }
  }

  async function savePricesFile() {
    if (!overview) return;
    const { api } = startAction();
    try {
      await unwrap(
        api.api.prices.file.$put({
          json: { path: pricesFile, version: overview.settingsVersion },
        }),
      );
      await load();
    } catch (e) {
      showError(e);
    }
  }

  async function refresh() {
    const { api, processId } = startAction();
    try {
      const result = await unwrap(api.api.prices.refresh.$post());
      const failed = result.failed.map((f) => `${f.commodity}: ${f.message}`).join("; ");
      note = `${result.added} new prices${failed ? `; failed: ${failed}` : ""} (process ${processId})`;
      await load();
    } catch (e) {
      showError(e);
    }
  }

  $effect(() => {
    load();
  });
</script>

{#if overview}
  <div class="actions">
    <label>
      Prices file
      <select bind:value={pricesFile}>
        {#each files.includes(overview.pricesFile) ? files : [overview.pricesFile, ...files] as file}
          <option value={file}>{file}</option>
        {/each}
      </select>
    </label>
    {#if pricesFile !== overview.pricesFile}
      <button onclick={savePricesFile}>Use this file</button>
    {/if}
    <span>{overview.pending} pending</span>
    <button onclick={refresh}>Refresh prices</button>
    <span>{note}</span>
  </div>
  {#if !overview.pricesFileIncluded}
    <p class="warning">
      The main journal does not include {overview.pricesFile}: fetched prices stay pending
      until it does.
    </p>
  {/if}
  <p class="hint">Prices are valued in {overview.mainCurrency}, the main currency.</p>

  <table>
    <thead>
      <tr>
        <th>Commodity</th>
        <th>Latest price</th>
        <th>Source</th>
        <th>Quote</th>
        <th>Ticker</th>
        <th></th>
      </tr>
    </thead>
    <tbody>
      {#each overview.commodities as row (row.commodity)}
        {@const draft = drafts[row.commodity] as Draft}
        {@const result = tested[row.commodity]}
        <tr>
          <td>
            {row.commodity}
            <span class="kind">{row.kind}</span>
          </td>
          <td>
            {row.latest ? `${row.latest.date} in ${row.latest.quote}` : "none"}
          </td>
          {#if row.quoteOf.length > 0 && !row.config}
            <td colspan="4" class="hint">Quote of {row.quoteOf.join(", ")}; needs no source.</td>
          {:else}
            <td>
              <select bind:value={draft.source}>
                {#each [...overview.sources, MANUAL] as source}
                  <option value={source}>{source}</option>
                {/each}
              </select>
            </td>
            <td>
              <select bind:value={draft.quote} disabled={draft.source === MANUAL}>
                <option value={overview.mainCurrency}>{overview.mainCurrency}</option>
                {#each overview.commodities.filter((c) => c.commodity !== row.commodity) as other}
                  <option value={other.commodity}>{other.commodity}</option>
                {/each}
              </select>
            </td>
            <td>
              <input bind:value={draft.ticker} disabled={draft.source === MANUAL} />
            </td>
            <td class="buttons">
              {#if !row.config}<span class="hint">suggested</span>{/if}
              {#if draft.source !== MANUAL}
                <button onclick={() => test(row.commodity)}>Test</button>
              {/if}
              <button onclick={() => save(row)} disabled={saving[row.commodity]}>
                {saving[row.commodity] ? "Saving…" : "Save"}
              </button>
              {#if row.config}
                <button onclick={() => remove(row)}>Delete</button>
              {/if}
            </td>
          {/if}
        </tr>
        {#if result}
          <tr>
            <td></td>
            <td colspan="5">
              {#if "error" in result}
                <span class="problem">{result.error}</span>
              {:else if result.rows.length === 0}
                <span class="hint">No prices in the last 7 days.</span>
              {:else}
                {#each result.rows as price}
                  <code>{price.date} {price.rate}</code>
                {/each}
              {/if}
            </td>
          </tr>
        {/if}
      {/each}
    </tbody>
  </table>
{/if}

<style>
  .actions { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: 4px 8px; border-bottom: 1px solid #333; }
  td.buttons { display: flex; gap: 6px; align-items: center; }
  code { margin-right: 10px; }
  .kind, .hint { color: #888; font-size: 12px; }
  .warning { color: #ffca28; }
  .problem { color: #ff8a80; }
  button, select, input { background: #2a2a2a; color: #ddd; border: 1px solid #444; border-radius: 4px; }
</style>
