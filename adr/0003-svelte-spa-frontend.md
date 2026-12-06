> 🤖 Drafted by AI from [tasks/task1/ai/02-task1-input.md](/tasks/task1/ai/02-task1-input.md); reviewed by the author.

# 0003. Svelte 5 single-page app built with Vite

- Status: accepted
- Date: 2026-12-06
- Assignment: task1

## Context

The author wants the web app "light, optimized and easy to load without bloat". It is
a private, single-user dashboard, so search-engine indexing and server rendering
bring nothing. Heavy pieces (charts, editor) can be loaded on demand.

## Decision Drivers

- Small initial bundle and fast first paint.
- Good TypeScript support, including type-checking templates.
- Reactive state that is simple enough for a dashboard with many widgets.

## Considered Options

### Option A: Svelte 5 + Vite, client-side SPA

- Pro: the compiler removes the framework runtime; small bundles (the current
  skeleton is 16 KB gzipped).
- Pro: runes (`$state`, `$derived`) give fine-grained reactivity without a store
  library; `svelte-check` type-checks templates.
- Con: smaller ecosystem than React; some chart and grid wrappers need writing by hand.

### Option B: SvelteKit

- Pro: routing, data loading and server rendering included.
- Con: server rendering is unused here; adds a second server next to Hono.

### Option C: Preact or Solid

- Pro: also small; Preact can reuse much of the React ecosystem.
- Con: Preact keeps a virtual DOM; Solid has a smaller ecosystem than Svelte.

### Option D: React

- Pro: largest ecosystem; every chart and grid library has a wrapper.
- Con: largest runtime; contradicts the "no bloat" requirement.

## Decision

Chosen: **Option A**. Smallest output among the options with good template
type-checking. Server rendering is not needed for a private dashboard.

## Consequences

- Positive: Hono serves the built `web/dist` as static files; one process in
  production.
- Negative: small Svelte wrappers for ECharts and the grid layout are written in-house.
- Follow-up: routes are few (dashboard, editor, settings); a tiny client router is
  enough.
