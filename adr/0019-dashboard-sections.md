> 🤖 Drafted by AI from [tasks/task2/ai/13-feedback-rate-charts.md](/tasks/task2/ai/13-feedback-rate-charts.md); reviewed by the author.

# 0019. Dashboard sections, each with its own grid

- Status: accepted
- Date: 2026-12-08
- Assignment: task2

## Context

This ADR changes the grid of [ADR 0013](/adr/0013-widget-definition-sql-echarts.md),
already amended by [ADR 0016](/adr/0016-widget-buckets-and-dashboard-variables.md)
and [ADR 0018](/adr/0018-repeated-widgets.md).

The dashboard is one 12-column grid. With one chart per commodity (ADR 0018), the
rate charts landed beside the spending pie, where they read as part of it. The
author wants the dashboard split into sections, as in Grafana: each section has a
title, its own "+ Widget" button, and can be collapsed; widget positions are relative
to their section; and a section can be set to start collapsed.

## Decision Drivers

- A widget's place reads relative to its section, so a section can be moved or
  collapsed without touching the positions of its widgets.
- A section that is rarely needed (a dozen rate charts) can stay out of the way.
- Adding a widget to a section is one click in that section.
- Existing dashboards keep working after the upgrade.

## Considered Options

1. **Sections as containers.** A `section` table (title, order, collapsed by
   default); every widget belongs to one section, and its `x`/`y` are inside the
   section's own 12-column grid.
   - Pro: positions are relative, as the author asked; moving or collapsing a
     section is one write on the section; "+ Widget" knows its section; the layout
     of 0018 runs per section, unchanged.
   - Con: a new table, its routes and a migration; a widget moved to another section
     needs a new position there.
2. **Section rows in the one grid** (Grafana's model). A section is a full-width
   grid item; it owns the widgets below it, down to the next section.
   - Pro: no new relation; a widget's section follows from its `y`.
   - Con: positions stay absolute, so moving a section rewrites the `y` of every
     widget below; "+ Widget" has to work out a free `y`; membership changes when a
     section is resized.

Where the collapsed state lives:

- **A saved default, and a local toggle.** The section's `collapsed` flag is how the
  dashboard opens; clicking the header folds or unfolds it for this page only.
  Pro: no write per click, the same as the window selector; the default is a
  deliberate choice in the section editor. Con: a fold is lost on reload.
- **Every toggle saved.** Pro: the dashboard opens as it was left. Con: a versioned
  write on every click, and a fold in one browser folds it in all of them.

## Decision

Option 1, with a saved default and a local toggle. It is what the author described,
and it keeps the 0018 layout as it is, applied inside each section.

- **`section`** in `state.duckdb`: `id` (UUIDv7), `title` (1–80 characters),
  `position` (order on the page), `collapsed` (opens collapsed), `version`,
  `updated_at`. **`widget.section_id`** names its section.
- **Positions:** a widget's `grid` is inside its section's grid; `y = 0` is the
  section's first row. The push-down layout of ADR 0018 runs per section.
- **The page:** sections one under another in `position` order. A section header
  shows the title, a fold toggle, "+ Widget" (the new widget goes into that section),
  and an edit button for the title, the collapsed default, moving it up or down, and
  deleting it. A collapsed section shows only its header and runs no widget queries.
- **"+ Section"** at the end of the page adds an empty section.
- **Deleting a section** is refused while it has widgets (`Conflict`); move or delete
  them first. A widget moves to another section in the widget editor, keeping its
  `grid`; the layout pushes it down if it collides.
- **Upgrade:** a migration creates one section, "Dashboard", and puts every existing
  widget in it with its position unchanged. A new dashboard is seeded with sections:
  "Overview" (journal, net worth, big numbers), "Cash flow" (cash flow, spending)
  and "Exchange rates" (collapsed by default).
- **API:** `GET /api/dashboard` returns the sections with the widgets;
  `POST /api/sections`, `PUT /api/sections/:id` and `DELETE /api/sections/:id?version=`
  write them with the version check, as for widgets.

## Consequences

- Positive: rarely used charts are kept out of sight without hiding them one by
  one; sections move and fold as a whole.
- Positive: the layout code of 0018 is reused as it is.
- Negative: a new table, routes, a migration and a section editor.
- Negative: a fold is not remembered across reloads; only the default is.
- Negative: dashboard variables (ADR 0016) still reach widgets in a collapsed
  section; they are applied when it is unfolded.
