> 🤖 Drafted by AI from [tasks/task1/ai/03-stack-answers.md](/tasks/task1/ai/03-stack-answers.md) and [tasks/task1/ai/04-sync-and-prices-answers.md](/tasks/task1/ai/04-sync-and-prices-answers.md); reviewed by the author.

# 0008. Daily price fetching, committed on top of the user's edits

- Status: accepted, amended by [adr/0017-price-sources-in-the-dashboard.md](/adr/0017-price-sources-in-the-dashboard.md)
- Date: 2026-12-06
- Assignment: task1

## Context

The author's journal repository already contains a prices journal, which the author
currently refreshes with `pricehist` every week or two. The author hands control of
that file to this service and does not edit it manually. Some sources publish rates a
few days late, so chasing exact up-to-date rates is not worth it. Inverse and cross
rates are already derived by hledger (ADR 0006), so only direct pairs need fetching.

## Decision Drivers

- No commit noise from the service alone: price commits ride along with real edits.
- The dashboard shows fresh-enough prices between the author's edits.
- Late or missing rates are tolerated without errors.

## Considered Options

### Option A: Fetch daily into a pending store; commit pending prices with the next edit

- Pro: one price commit per user edit at most; no commits while nothing else changes.
- Pro: pending prices are loaded as an extra `-f` file, so the dashboard uses them
  immediately.
- Con: until the next edit, the newest prices exist only on the server.

### Option B: Commit prices on a schedule

- Pro: the repository is always up to date.
- Con: a commit every day regardless of activity; the author's clone falls behind daily.

### Option C: Never commit; keep fetched prices only on the server

- Pro: zero repository changes.
- Con: the repository stops being the complete source of truth for valuations.

## Decision

Chosen: **Option A**.

- A daily job runs `pricehist` for each configured pair over a trailing window (for
  example 10 days), so late-published rates are picked up on later runs.
- Rates already in the repository or the pending store are skipped.
- The pending store lives outside the working copy, so git operations always see a
  clean tree.
- After a user push is ingested, pending prices are appended to the prices journal
  in a follow-up commit and pushed.
- A web save includes pending prices in the same commit.

## Consequences

- Positive: the working copy is never dirty, so fast-forwards and rebases stay trivial.
- Positive: valuation uses "latest price on or before the date", so a rate that is
  a few days late only makes recent values slightly stale.
- Negative: an automatic commit follows each user push; the author pulls before the
  next push (see ADR 0007).
- Follow-up: the pairs to fetch come from commodities tagged in the journal
  (`type: currency` / `type: asset`) plus the source configured per commodity.
