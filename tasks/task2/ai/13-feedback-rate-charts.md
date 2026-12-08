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
