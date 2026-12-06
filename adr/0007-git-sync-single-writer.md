> 🤖 Drafted by AI from [tasks/task1/ai/02-task1-input.md](/tasks/task1/ai/02-task1-input.md), [tasks/task1/ai/03-stack-answers.md](/tasks/task1/ai/03-stack-answers.md) and [tasks/task1/ai/04-sync-and-prices-answers.md](/tasks/task1/ai/04-sync-and-prices-answers.md); reviewed by the author.

# 0007. Git sync: the backend as the only writer of its working copy

- Status: accepted
- Date: 2026-12-06
- Assignment: task1

## Context

The journal repository has two write paths: the author edits locally and pushes to
the remote (GitHub or Forgejo), and the author edits in the web editor, which must
push to the same remote. The dashboard must update after either.

## Decision Drivers

- Both write paths end up as ordinary commits on the same remote branch.
- An edit never silently overwrites another.
- The dashboard reflects the remote quickly after a push.
- Works with any git host.

## Considered Options

### Option A: Backend working copy as the single writer; webhook plus polling

- Pro: all writes on the server go through one queue: no concurrent git operations.
- Pro: the push webhook gives near-instant updates; polling (every few minutes)
  covers missed webhooks and hosts without them.
- Pro: web saves are normal commits, visible in `git log` like local ones.
- Con: needs a deploy key with push access and a reachable webhook URL.

### Option B: Polling only

- Pro: no inbound endpoint.
- Con: updates lag by the polling interval.

### Option C: The backend hosts the git remote itself (bare repo + post-receive hook)

- Pro: instant, no third party.
- Con: the author's existing remote stops being the main one; backups and access
  control become this project's job.

## Decision

Chosen: **Option A**.

- On a webhook or poll, the backend fetches and fast-forwards, then re-ingests.
- A web save is written, checked with `hledger check`, and committed on top of the
  latest fetched HEAD, then pushed.
- If the push is rejected because the remote moved, the backend fetches and rebases.
  Journal edits at different places rebase cleanly. A real conflict is returned to
  the editor and nothing is pushed.

## Consequences

- Positive: the remote stays the shared truth; the local editor and the web editor
  are equal citizens.
- Negative: after a web save or an automatic price commit (ADR 0008), the author's
  local clone is behind and needs `git pull --rebase` before the next push.
- Follow-up: the webhook endpoint verifies the host's signature secret.
