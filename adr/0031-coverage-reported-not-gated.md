> 🤖 Drafted by AI from [tasks/task3/ai/02-scope-answers.md](/tasks/task3/ai/02-scope-answers.md); reviewed by the author.

# 0031. Coverage is reported, not gated

- Status: proposed
- Date: 2026-12-11
- Assignment: task3

## Context

Task 3 asks for reasonable coverage of critical logic, measured on branches and not
only lines. Node's built-in coverage (`--experimental-test-coverage`) already
measures the server tests: 98.8% of lines and 88.7% of branches in `server/src`,
with gaps concentrated in a few files (the OpenAI adapter at 47% of branches, the
draft schema at 67%, the assistant's short ids at 73%). The question is what a low
number does: fail the build, or tell someone to fix it. The author's view is that
hard-blocking on low coverage harms velocity, so coverage should be reported to be
fixed.

## Decision Drivers

- Branch coverage of critical logic must be visible (the assignment).
- Velocity: a change that is right should not be blocked by a number.
- A report nobody reads does nothing, so the gaps must be easy to find and act on.
- No new tooling where Node already measures coverage.

## Considered Options

### Option A: a hard gate in `pnpm verify`

Node's `--test-coverage-branches=85` (and lines, functions) fails the run below the
threshold.

- Pro: coverage cannot fall without someone deciding to lower the threshold.
- Con: blocks a correct change for an unrelated number; invites tests written for
  the number rather than for behaviour.
- Con: one global threshold hides where the gaps are; a file at 40% passes if the
  rest is high.

### Option B: a ratchet

The run fails only if coverage falls below a baseline file committed with the code,
which is raised when coverage rises.

- Pro: never blocks on old gaps, only on new ones.
- Con: still blocks; the baseline churns in unrelated commits and conflicts between
  branches.

### Option C: a report, with the gaps listed

Every test run prints the totals and lists the files whose branch coverage is below
a target, lowest first. The full report (lcov) is written to `coverage/` for an
editor or a browser. Nothing fails.

- Pro: no change is blocked; the list names the files to fix.
- Pro: Node's own reporters (`spec`, `lcov`), no new dependency.
- Con: coverage can fall without anyone being stopped; it relies on the report
  being read, at review and in DEFENSE.

## Decision

Chosen: **Option C**, because it keeps velocity (nothing is blocked) while making
the branch gaps visible per file, which a single threshold hides. The target used to
list files is 80% of branches. It is a pointer for what to fix next, not a pass
mark. The report runs in `pnpm test`, so `pnpm verify` and `pnpm test:all` print it.

## Consequences

- Positive: coverage is visible on every run, per file, with no new dependency.
- Positive: mutation testing (task 3) answers the question coverage cannot: whether
  the covered lines are actually checked.
- Negative / trade-off: a drop in coverage is not caught automatically; the reviewer
  and the author read the list.
- Follow-up: if a CI ever runs the tests, it can publish the same lcov report.
