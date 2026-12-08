> 🤖 Drafted by AI from [tasks/task2/ai/14-feedback-focus-chip.md](/tasks/task2/ai/14-feedback-focus-chip.md) and [tasks/task2/ai/18-amend-0016-and-save-guard-input.md](/tasks/task2/ai/18-amend-0016-and-save-guard-input.md); reviewed by the author.

# 0021. Dashboard variables are not shown as chips

- Status: proposed
- Date: 2026-12-08
- Assignment: task2

## Context

This ADR changes one part of
[ADR 0016](/adr/0016-widget-buckets-and-dashboard-variables.md): how the dashboard
shows the variables that widgets set. ADR 0016 says "Each set variable is shown as a
chip with ✕ to clear it", and its option B3 names the cost of variables: a widget
that does not follow a variable can look inconsistent with one that does, "so the UI
must show what is focused".

As built, the chips sat on a row of their own above the grid. The row appeared on
the first click on a widget and pushed the whole page down. Tile headers also
showed the range a widget followed. The author asked for neither to be shown for
now; the code was changed in commit `d9e108d`
([tasks/task2/ai/14-feedback-focus-chip.md](/tasks/task2/ai/14-feedback-focus-chip.md)).
This ADR records that change against the accepted ADR.

## Decision Drivers

- A click on a widget must not move the layout.
- The user can still tell what a widget is focused on, and clear it.
- No new UI before it is needed.

## Considered Options

#### Option A: chips on their own row (ADR 0016 as accepted)

- Pro: every set variable is visible in one place, with ✕ to clear it.
- Con: the row appears and disappears with the first variable, shifting the page.

#### Option B: chips in a place that is always there, such as the toolbar beside the date range

- Pro: visible and clearable without moving the layout.
- Con: more UI in a crowded toolbar; the author asked for nothing to be shown for now.

#### Option C: no chips and no followed range shown

The widget that set a variable already marks it: the selected row is highlighted,
and a time-series widget shades the selected period (ADR 0016). A widget following
a value variable, such as an account, still shows that value in its header.

- Pro: nothing moves on a click; no new UI.
- Con: a widget that follows the focused range does not say so; the user reads the
  focus from the widget that set it.
- Con: no ✕. A variable is cleared by clicking the selected row again or with the
  back button; changing the dashboard range clears the range variables.

## Decision

Option C, for now. It meets the first and third drivers. The second is met by the
highlight in the widget that set the variable and by the followed values in tile
headers. If the focus turns out to be hard to read, option B is the next step.

What changes in ADR 0016:

- "Each set variable is shown as a chip with ✕ to clear it" no longer holds: set
  variables are not shown on their own.
- Tile headers show the value variables a widget follows, not the range it follows.

The rest of ADR 0016 stays, including keeping the variables in the URL hash.

## Consequences

- Positive: the layout is stable under clicks.
- Positive: less UI; the variables state and its URL encoding are unchanged, so
  chips can return in a fixed place without other changes.
- Negative: with the focus set by a widget that is scrolled out of view, the
  widgets that follow it change without saying why.
- Follow-up: on acceptance, ADR 0016 becomes `accepted, amended by 0021`.
