# Task 2 · 13 · Author's feedback on the exchange rates widget

The author's messages, verbatim (2026-12-08, jcode session), after the Prices tab
was implemented.

## 🧑 Human (author), 20:27 UTC

> The exchange rates widget is still mocked.

The agent found pending prices left in `state.duckdb` by the stage A stand-in for
pricehist (USD/UAH 41.50 and the like), dropped them with a migration, and pointed
out that no price source was saved on the author's instance yet.

## 🧑 Human (author), 21:01 UTC

> I don't know, even the latest prices are in the range of ~100 UAH per USD/EUR. That's not remotely true.

The agent found the rates correct (USD 45.03 UAH on 2026-12-08); the widget showed
every commodity indexed to 100 at the window start, without saying so. It labelled
the y axis and put the actual rate in the tooltip.

## 🧑 Human (author), 21:09 UTC

> who the hell decided the base value for a commodity to be 100? did i approve that?

The agent traced it: the indexing was its own assumption in the `domain.md` draft
(commit `c0da638`), listed among the open assumptions the author accepted together
("I am fine with your assumptions", [tasks/task2/ai/06-domain-input.md](/tasks/task2/ai/06-domain-input.md)).

## 🧑 Human (author), 21:12 UTC

> I didn't actually intend to have multiple commodities on one chart, I wanted to have one per chart, and then design section separators (grafana-like), so that a bunch of commodities go in there and can be hidden. I didn't want to address it immediately, but seeing that there's a confusion, I'm saying it now.

The agent proposed three ways to get one chart per commodity (a widget repeated
per commodity, a widget created when a price source is saved, small charts in one
tile), Grafana-like sections, and asked about timing, the mechanism, where the
collapsed state is kept, and an interim fix.

## 🧑 Human (author), 21:16 UTC

> Maybe we make all charts (except for the main currency) visible by default, and hiding them individually is saved with the layout.

The agent drafted [ADR 0018](/adr/0018-repeated-widgets.md): `repeat: {param, sql}`,
hidden values in `grid.hidden`, sections left out.

## 🧑 Human (author), 21:24 UTC, on the draft's last consequence

> > - Negative: every copy runs its own query; with a handful of commodities this is a
>   few small queries on the cache.
> can we optimize that to run one big query, would it make any sense, or will it overcomplicate the widget system, because now for exchange rates there's a query archestrator on top of widget's declaration?

The agent proposed `repeat: {column}` instead: the widget's one query returns all
values in long format, and the client splits the rows into one tile per value,
like `seriesFor` splits them into series. Tile-local controls (window, bucket,
drill-down) are then shared by the copies.

## 🧑 Human (author), 21:26 UTC

> Ok.

## 🧑 Human (author), 21:31 UTC

> accept 0018

The agent implemented ADR 0018 and replaced the rates widget on the author's
instance: three charts at x 6, w 3, two per row beside the spending pie.

## 🧑 Human (author), 21:41 UTC

> ok, but they are not in a separate section, they are right besides spendings in what seems to be a separate quarter?

The agent offered a layout-only fix (the rates in their own full-width row) or real
Grafana-like sections, which change the widget format again and need an ADR.

## 🧑 Human (author), 21:44 UTC

> let's decide on the real sections

## 🧑 Human (author), 21:45 UTC

> i suppose that now each section will have a +widget button, and x/y will be relative to a section. Each section also has a title and can be collapsed. Let's make sectons able to be collapsed by default.

The agent drafted [ADR 0019](/adr/0019-dashboard-sections.md): sections as
containers with their own grid, a saved "collapsed by default" flag and a local
fold toggle.

## 🧑 Human (author), 21:48 UTC

> i approve the adr
