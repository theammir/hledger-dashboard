> 🤖 Drafted by AI from [tasks/task2/ai/34-feedback-mistyped-widget-id.md](/tasks/task2/ai/34-feedback-mistyped-widget-id.md); reviewed by the author.

# 0025. The model refers to widgets by short ids, translated on the server

- Status: accepted
- Date: 2026-12-09
- Assignment: task2

## Context

This ADR changes what [ADR 0020](/adr/0020-ai-widget-assistant.md) sends the model
about widgets ("one line per widget: id, title, grid, …").

Widgets are named by their UUIDv7 ids. Widgets created together share most of their
digits: on the author's dashboard Cash flow and Spending breakdown share their first
12 characters (`01a256eb-f90`). A cheap model copying one got a digit wrong
(`…de3b5e5d887d` for `…de3b3e5d887d`) and kept it for five rounds
([tasks/task2/ai/34-feedback-mistyped-widget-id.md](/tasks/task2/ai/34-feedback-mistyped-widget-id.md)).
Two failed proposals counted toward the limit of three, and the prompt failed.
Answering an unknown id with the closest real one (done in `173f5d2`) shortens the
loop, but still costs a round each time.

The ids are also long: 36 characters per mention, in the summary, every tool call,
every result and every earlier turn (ADR 0023).

## Decision Drivers

- The model copies an id right the first time, without help.
- The user and the logs still see the real ids: a process id leads to the widgets
  it touched.
- Nothing stored changes: the draft, saving and the browser keep the real ids.
- Fewer tokens per prompt.

## Considered Options

### Option A: real ids, with the closest id named on a miss (as now)

- Pro: nothing to translate; what the model sends is what is stored.
- Con: a typo still costs a round and counts as a failed proposal.

### Option B: short ids per prompt, translated at the model's boundary

Each prompt numbers the widgets it shows the model: `w1`, `w2`, … for saved widgets
of the section, then of other sections. Drafted widgets keep their `draft-N`. The
server turns short ids in the model's tool calls back into real ones, and real ids
in everything it sends the model (the summary, tool results, rejections, earlier
turns) into short ones.

- Pro: ids of two or three characters, which a model does not mistype.
- Pro: the rest of the code is unchanged; translation happens where messages go in
  and out.
- Con: the same widget can have another short id in a later prompt, if a widget
  of the section was saved or deleted in between. Earlier turns are translated with
  the current numbering, so a prompt never mixes two.
- Con: the logs show what the model saw, so a log line needs the mapping to be read.

### Option C: a short id stored with each widget

A per-section number or slug saved with the widget (a migration), used by the model
and the web alike.

- Pro: the same short id in every prompt and in the logs.
- Con: a schema change, uniqueness rules and a fix for every existing widget, for a
  problem only the model has.

## Decision

Chosen: **Option B**, because it removes the typos where they happen without
changing what is stored, and the translation stays at one boundary in
`server/src/app/assist.ts`.

- **Numbering:** at the start of each prompt, the widgets the model can see are
  numbered in the order the summary lists them: the section's saved widgets (with
  the draft over them), then other sections' widgets. Drafted widgets keep `draft-N`.
  Saved widgets are listed by id, which for UUIDv7 is the order they were created,
  not by their place on the grid: moving or resizing a widget does not renumber
  anything, and the numbering is fixed for the whole prompt. Within a draft it stays
  the same from prompt to prompt, since removed widgets stay listed (marked) and
  added ones are `draft-N`. It changes only when a widget of the section is saved or
  deleted outside the draft, or after Save, which also clears the turns.
- **Out:** every text sent to the model has each real id replaced by its short id:
  the summary, the focused widget, earlier turns (ADR 0023), `get_widget` results,
  the row samples and rejections.
- **In:** `id` and `widgetId` in the model's tool calls are turned back into real
  ids before anything else sees them. A short id that is not in the numbering is
  answered with the ones that are.
- **Logs:** `assist.request` logs the mapping (`{"w1": "01a2…"}`). The round and
  tool-result lines log what the model sent and saw, so they show short ids.
- **Real ids stay** in the draft, in the turns the browser keeps, and in the API.
- The closest-id hint from `173f5d2` stays for ids the model makes up.

## Consequences

- Positive: a widget id costs a few tokens instead of about 20, and is not mistyped.
- Positive: no stored data or API changes; the browser does not know about short
  ids.
- Negative: reading a log means applying the mapping logged with the request.
- Negative: short ids change between prompts; a model that remembers `w7` from an
  earlier turn sees that turn translated again, but anything it said in text (a
  summary that mentions `w7`) is not.
- Negative: replacing ids in outgoing text relies on real ids not appearing in it
  by chance, which UUIDs make safe.
