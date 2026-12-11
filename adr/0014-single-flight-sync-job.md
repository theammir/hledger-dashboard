> 🤖 Drafted by AI from [tasks/task2/ai/03-sync-and-architecture-answers.md](/tasks/task2/ai/03-sync-and-architecture-answers.md); reviewed by the author.

# 0014. Sync as a single-flight job that converges on the remote HEAD

- Status: accepted
- Date: 2026-12-07
- Assignment: task2

## Context

[ADR 0007](/adr/0007-git-sync-single-writer.md) makes the backend the only writer of
its working copy, triggered by webhooks and polling. Webhooks are delivered at least
once and in bursts, polling overlaps them, and the author can press "Sync now". A
sync also has an external effect that cannot be rolled back: it pushes a commit of
pending prices ([ADR 0008](/adr/0008-price-fetching.md)). So the HEAD that gets
ingested is often not the SHA named in the webhook.

## Decision Drivers

- Repeated or overlapping triggers do no duplicate work and no duplicate commits.
- Readers never see a half-built cache.
- A crash at any step leaves a state the next run repairs.
- No job-queue infrastructure for a single process.

## Considered Options

### Option A: One job per webhook, deduplicated by commit SHA

- Pro: simple to explain.
- Con: the SHA after the price commit differs from the webhook's; polls and
  manual syncs have no SHA; a burst of pushes queues stale jobs.

### Option B: One atomic job from fetch to notification

- Pro: all or nothing.
- Con: impossible: `git push` changes the remote and cannot join a database
  transaction.

### Option C: A single-flight job that brings the cache up to the remote HEAD

A trigger only marks that a sync is needed. If a run is in progress, it sets a flag
for exactly one more run. Each run has its own steps:

1. Git: fetch, fast-forward, commit pending prices that are not already in the
   prices journal, push. Pending rows are deleted in one transaction after the push.
2. Ingest: keyed by the HEAD after step 1. If `revisions` has it, skip. Otherwise
   build the cache for it and switch to it in one transaction.
3. Notify: SSE `revision`, at most once. Clients refetch on reconnect if their last
   revision differs.

- Pro: idempotent by construction; triggers coalesce.
- Con: in-process only. A second server process would need a lock.

## Decision

Chosen: **Option C**. The idempotency key is the ingested revision, not the webhook
delivery. Each run is one business process ([ADR 0011](/adr/0011-logging-and-process-tracing.md));
the ids of the triggers it absorbed are logged as `causedBy`. The run and its
outcome (`ok`, `failed` with an error code, `skipped`) are recorded for the sync
status view.

## Consequences

- Positive: redelivered webhooks and duplicate polls are cheap no-ops.
- Positive: a crash between the push and the cleanup cannot commit prices twice.
- Negative: a burst of pushes is ingested once, at the newest HEAD; intermediate
  revisions never get their own cache.
- Follow-up: other write paths have their own keys: a web save sends
  `If-Match: <base revision>`, and widget and settings writes carry a row version.
