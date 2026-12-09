> 🤖 Drafted by AI from [tasks/task2/ai/32-feedback-resize-needs-whole-definition.md](/tasks/task2/ai/32-feedback-resize-needs-whole-definition.md) and [tasks/task2/ai/26-feedback-pie-legend-and-layout.md](/tasks/task2/ai/26-feedback-pie-legend-and-layout.md); reviewed by the author.

# 0024. The assistant can move and resize a widget alone, and a draft whose tiles overlap is rejected

- Status: proposed
- Date: 2026-12-09
- Assignment: task2

## Context

This ADR changes two parts of [ADR 0020](/adr/0020-ai-widget-assistant.md): the
form of a change ("a replace sends the whole new definition") and the checks a
proposal goes through (schema, section, dry run).

Layout requests are common ("shorten Cash flow to fit", "widen it", "put them next
to each other"), and the assistant handles them badly in two ways:

- **A resize costs a whole definition.** To change only a grid, the model has to
  copy the definition back. For Cash flow that is about 5000 characters of SQL. In
  [tasks/task2/ai/32-feedback-resize-needs-whole-definition.md](/tasks/task2/ai/32-feedback-resize-needs-whole-definition.md)
  the model sent `{op: "replace", widgetId, grid}` twice, and the copy in between
  came back cut off. Three rejections ended the prompt, and the bar chart it had
  drafted correctly was lost with it.
- **Nothing checks for overlap.** In
  [tasks/task2/ai/26-feedback-pie-legend-and-layout.md](/tasks/task2/ai/26-feedback-pie-legend-and-layout.md)
  the model widened the pie onto Cash flow. Each grid passed the 12-column check
  alone. The page then pushed tiles down to make room (ADR 0018), and two rows
  became four. The model never learned that its layout did not fit.

## Decision Drivers

- A layout change costs about as much as the layout: a few numbers, not a
  definition.
- What the model proposes is what the page shows. Tiles that overlap are a mistake
  the model hears about and fixes, as it does for SQL.
- Cheap models: the form of a change is one the model reaches for on its own.
- The draft format and saving stay as they are (ADR 0020, option G).

## Considered Options

### How a grid changes alone

#### Option A1: as now; a clearer rejection

Keep "replace sends the whole definition", and say so in the rejection.

- Pro: no change to the form of a change.
- Con: the cost and the risk of a long copy stay. It is the copy that broke.

#### Option A2: a replace without a definition keeps the current one

`{op: "replace", widgetId, grid}` changes the grid and keeps the definition as the
draft shows it.

- Pro: it is what the model sent on its own, twice in one prompt.
- Con: "replace" then means two things. A replace that meant to send a definition
  and left it out by mistake goes through as a move.

#### Option A3: a separate `move` operation

`{op: "move", widgetId, grid}`, next to add, replace and remove.

- Pro: one operation, one meaning; a missing definition in a replace is still an
  error.
- Con: one more operation to explain, and the model has to choose it over the
  replace it reaches for.

### Overlap

#### Option B1: no check (as now)

- Pro: the page always manages to place the tiles, by pushing them down.
- Con: the model cannot tell that its layout does not fit, as above.

#### Option B2: reject a proposal whose tiles overlap

After merging, the section's tiles as the draft shows them (removed ones left out)
must not overlap. The rejection names each overlapping pair with its grid.

- Pro: the layout the model proposes is the one the page shows.
- Con: a section that already overlaps (saved that way by hand) fails every
  proposal until the overlap is fixed, even one that does not touch it.

#### Option B3: like B2, but only for tiles the proposal touched

A pair is rejected only when one of its tiles was added, changed or moved by this
proposal.

- Pro: an overlap saved earlier does not block an unrelated change.
- Con: a little more code than B2.

## Decision

Chosen: **Option A3** and **Option B3**. A separate `move` keeps every operation
meaning one thing, and the guide and the rejection point the model to it. Checking
only the tiles a proposal touched catches the model's own mistakes without making
it answer for layouts the user saved.

- **Move:** `{op: "move", widgetId, grid}` takes a saved widget or a drafted one.
  It merges into the draft as a replace with the current definition and the new
  grid, so the draft format, the preview and saving do not change. A replace
  without a definition is rejected with "to move or resize only, use op move".
- **Overlap:** once a proposal has passed the checks of ADR 0020 and is merged into
  the draft, the section is checked as the draft shows it: a tile added, replaced or
  moved by this proposal must not overlap another tile the draft keeps. Repeated
  widgets count as one tile, at their stored grid.
- **Instructions:** the guide says a section is 12 columns wide and tiles must not
  overlap. When a change needs room, move or resize the neighbours with `move`.
  A prompt on one widget may move other widgets only to make room for it.
- **Turns** (ADR 0023): a move is reported as "changed", like a replace.

## Consequences

- Positive: "shorten Cash flow to fit" is one small change, not a copy of its query.
- Positive: a layout that does not fit comes back to the model as an error it can
  fix, not as rows pushed down on the page.
- Negative: the model has one more operation to learn. A cheap model may still send
  a replace without a definition; the rejection then names `move`.
- Negative: the overlap check counts a repeated widget as one tile, but the page
  draws one tile per value (ADR 0018). Copies can still push other tiles down.
- Negative: an overlap the user saved stays. Only tiles the proposal touches are
  checked.
