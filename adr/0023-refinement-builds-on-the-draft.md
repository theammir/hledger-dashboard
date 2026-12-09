> 🤖 Drafted by AI from [tasks/task2/ai/30-feedback-refine-loses-saved-version.md](/tasks/task2/ai/30-feedback-refine-loses-saved-version.md); reviewed by the author.

# 0023. A refinement prompt builds on the draft and knows how it came about

- Status: proposed
- Date: 2026-12-09
- Assignment: task2

## Context

This ADR changes the context part of
[ADR 0020](/adr/0020-ai-widget-assistant.md): "a follow-up prompt is not a special
case: the model gets the section as the preview shows it, and nothing else from
earlier prompts".

The author drafted three steps in one section: add a bar chart of spending; shrink
Cash flow by two units and give one to each breakdown widget, with the bars
horizontal; then "return the cash flow view to how it was", because the second
step had turned the Cash flow bars as well. The model could not do the last step,
and said so in its reasoning:

- the section summary marks widgets the draft adds, but not the ones it replaces,
  so Cash flow looked like a saved widget;
- `get_widget` returns the draft version, so the saved version was nowhere in its
  context;
- the earlier prompts were not sent, so "the bars", "how it was" and "it" had
  nothing to refer to.

A refinement is a step on top of the earlier steps. Without them, "undo that",
"only the new ones" and "the other way round" cannot be answered.

## Decision Drivers

- A follow-up prompt can refer to earlier prompts and to what the model did, the
  way it would in a chat.
- "Put it back" works for any widget the draft changed, without the user
  discarding the whole draft.
- Cheap models: the context stays small and grows only with what the draft holds.
- The draft stays in the browser (ADR 0020, option G); no new server state.

## Considered Options

### Option A: the section as the preview shows it (ADR 0020 as accepted)

- Pro: the smallest context; every prompt is answered the same way.
- Con: a refinement cannot undo or narrow an earlier step, as above.

### Option B: the saved version of each changed widget, no earlier prompts

The summary marks replaced and removed widgets as well as added ones, and
`get_widget` on a changed widget returns its saved definition next to the draft.

- Pro: "put it back" becomes one replace; the cost is one extra definition per
  widget the model reads.
- Con: references to earlier prompts ("the bars", "only the new ones") still have
  nothing to point at.

### Option C: the draft's earlier turns, no saved versions

Each earlier prompt is sent with the model's reply and the widgets that step
changed, as a chat history before the new prompt.

- Pro: the model knows what was asked and what it did, and can resolve references.
- Con: it knows a widget was changed but not what it looked like before, so it has
  to rebuild "how it was" from memory, which a cheap model gets wrong.

### Option D: both B and C

- Pro: the model knows each step and the state before the first one.
- Con: the largest context of the four; it grows with each prompt until the draft
  is saved or discarded.

## Decision

Chosen: **Option D**, because a refinement needs both what was asked before and
what the widgets were before it, and either one alone leaves a common follow-up
unanswerable.

- **Turns:** the browser keeps the draft's turns with the draft: the prompt, the
  model's summary or answer, and the ids and titles of the widgets that turn added,
  replaced or removed. Each prompt sends them as `turns` along with the draft.
  Save and Discard clear them, like the draft. A turn that failed is not kept.
- **Context:** the turns go to the model as earlier user and assistant messages,
  before the section summary and the new prompt. Tool calls and rejections of
  earlier turns are not sent.
- **Saved versions:** the section summary marks each widget as new, changed or
  removed in this draft. `get_widget` on a changed or removed widget returns
  `saved` (its stored definition and grid) next to the draft one.
- **Instructions:** the guide says a follow-up builds on the draft: "undo", "put it
  back" and "how it was" mean the saved version, and a request that names one
  widget does not change others the earlier step touched.
- **Logging:** `assist.request` logs the number of turns sent; the turns are in the
  earlier requests' logs already.

## Consequences

- Positive: the user can correct a step by saying so, instead of discarding the
  draft and prompting again.
- Positive: a prompt that refers to an earlier one ("the bars", "the other one")
  is understood.
- Negative: each refinement costs more tokens than the one before; a long draft
  sends every earlier prompt and reply until it is saved.
- Negative: the browser sends the turns, so they are what the client says they
  were. That is the user's own draft and costs only their own tokens.
- Negative: "how it was" is the saved version. A widget two turns changed can be
  put back to before the draft, but its state between the turns has to be rebuilt
  from the turn history.
- Negative: a reload still loses the draft, now with its turns.
