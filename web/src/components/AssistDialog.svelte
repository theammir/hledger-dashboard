<script lang="ts">
  import type { AssistTurn, Draft } from "@hledger-dashboard/server/draft";
  import type { Section, Widget } from "@hledger-dashboard/server/widget";
  import { ApiError, startAction, unwrap } from "../lib/api.ts";

  // One prompt to the assistant (ADR 0020). The answer is a draft for the section,
  // which the dashboard previews; nothing is saved here. A text answer (a
  // question, or why it cannot) stays open so the user can reply; the reply is sent
  // with the question as an earlier turn (ADR 0023).
  let {
    section,
    widget,
    draft,
    turns,
    range,
    model,
    onresult,
    onclose,
  }: {
    section: Section;
    /** The widget the prompt was opened on, or null for the whole section. */
    widget: Widget | null;
    draft: Draft;
    /** The draft's earlier turns, kept by the dashboard. */
    turns: AssistTurn[];
    /** The range on screen: the model sees its widgets' rows over it (ADR 0022). */
    range: { from: string; to: string };
    model: string;
    /** The new draft, and every turn that led to it, including this dialog's. */
    onresult: (draft: Draft, turns: AssistTurn[]) => void;
    onclose: () => void;
  } = $props();

  let prompt = $state("");
  let busy = $state(false);
  // Text answers in this dialog; they join the draft's turns once a proposal comes.
  let asked = $state<AssistTurn[]>([]);
  let problems = $state<string[]>([]);

  async function send() {
    if (!prompt.trim() || busy) return;
    busy = true;
    problems = [];
    const { api } = startAction();
    // Caught: recovers — the problem is shown in the dialog, which keeps the prompt to
    // send again.
    try {
      // The request accepts at most 30 turns; the oldest go first.
      const earlier = [...turns, ...asked].slice(-30);
      const result = await unwrap(
        api.api.assist.$post({
          json: {
            sectionId: section.id,
            ...(widget ? { widgetId: widget.id } : {}),
            prompt,
            draft,
            turns: earlier,
            range: { from: range.from, to: range.to },
          },
        }),
      );
      if (result.outcome === "proposed") {
        onresult(result.draft as Draft, [...earlier, result.turn as AssistTurn]);
      } else {
        asked = [...asked, result.turn as AssistTurn];
        prompt = "";
      }
    } catch (e) {
      problems =
        e instanceof ApiError
          ? [
              e.problem.detail,
              ...(e.problem.errors ?? []).map((x) => `${x.path}: ${x.message}`),
              `process ${e.problem.processId}`,
            ]
          : [String(e)];
    } finally {
      busy = false;
    }
  }
</script>

<div class="backdrop">
  <div class="editor">
    <h2>✨ {widget ? `“${widget.definition.title}” in ${section.title}` : section.title}</h2>
    <p class="hint">
      {draft.length > 0 ? "Refines the draft shown on the page" : "Add, change or remove widgets"};
      nothing is saved until you press Save. Model: {model}
    </p>
    <textarea
      bind:value={prompt}
      rows="4"
      placeholder={widget ? "Show it weekly, split by account…" : "Add a chart of my food spending…"}
      onkeydown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
      }}
    ></textarea>
    {#each asked as turn}
      <p class="asked">{turn.prompt}</p>
      <p class="answer">{turn.reply}</p>
    {/each}
    {#each problems as p}
      <p class="problem">{p}</p>
    {/each}
    <div class="actions">
      <button onclick={send} disabled={busy || !prompt.trim()}>{busy ? "Thinking…" : "Send"}</button>
      <button onclick={onclose} disabled={busy}>Cancel</button>
    </div>
  </div>
</div>

<style>
  .backdrop { position: fixed; inset: 0; background: #000a; display: grid; place-items: center; z-index: 5; }
  .editor { background: #1e1e1e; padding: 16px; border-radius: 8px; width: min(560px, 95vw); display: flex; flex-direction: column; gap: 10px; }
  h2 { margin: 0; font-size: 16px; }
  .hint { margin: 0; color: #888; font-size: 12px; }
  textarea { width: 100%; box-sizing: border-box; background: #111; color: #ddd; border: 1px solid #444; padding: 6px; font: inherit; }
  .answer { background: #222; border-left: 3px solid #7fb8e0; margin: 0; padding: 6px 8px; white-space: pre-wrap; font-size: 13px; }
  .asked { color: #aaa; margin: 0; font-size: 13px; white-space: pre-wrap; }
  .problem { color: #ff8a80; margin: 2px 0; font-size: 13px; }
  .actions { display: flex; gap: 8px; }
</style>
