# AGENTS.md

Rules for AI agents (and humans) working in this repository.

## What this repo is

A single Node.js project built incrementally across several course assignments.
The code is one coherent codebase at the root; each assignment additionally has
its own review documents under `tasks/taskN/`. Reviewers grade per assignment and
start from `tasks/taskN/DEFENSE.md`.

Do not plan or implement ahead of the current assignment. Work only on what the
current `tasks/taskN/spec.md` asks for.

## Layout

```
README.md               project overview + index table: assignment → DEFENSE, spec, tag
AGENTS.md               this file
src/, test/             the code (shared across all assignments)
adr/NNNN-<slug>.md      architecture decisions, numbered across the whole project (MADR)
tasks/taskN/
  DEFENSE.md            1 page, written by the author after the work is done — agents never write it
  spec.md               ≤1 page, drafted by the agent from the author's input: intent, entities/steps, acceptance criteria
  ai/                   prompt trace, verbatim
    README.md           index: file → one-line summary
    NN-<topic>.md       prompts, clarifying Q&A, feedback, extra specs
    NN-chat-<topic>.md  exported chats (see .agents/skills/ai-trace)
  diagrams/             declarative source (.mmd/.puml) next to the rendered .svg/.png
.agents/skills/         project skills (ai-trace: export jcode chats to ai/)
```

## Authorship boundaries

The point of the review is to see the author's contribution separately from the
AI's. Keep that boundary visible:

- `DEFENSE.md` is the author's own writing, filled in after the assignment's
  work is done. Agents must not write or rewrite it; they may point out missing
  items or supply facts on request (commit hashes, file links).
- `spec.md` is drafted by the agent. Its source is the author's input (the
  assignment text, notes, answers to questions), which is saved verbatim in
  `tasks/taskN/ai/` before the spec is written, and linked from the spec header. The author
  reviews the draft; their corrections go into the feedback trail, not silently
  into the spec.
- Files written by hand start with `> ✍️ Written by the author.`; AI-drafted
  documents start with `> 🤖 Drafted by AI from <root-relative link to input>; reviewed by the author.`
- Never paraphrase or "clean up" prompts in `tasks/taskN/ai/`. They are kept verbatim,
  including typos. If the AI improved a prompt, keep both the original and the
  improved version, labelled.
- Answers the author gave to an agent's clarifying questions go into `tasks/taskN/ai/` too.

## Paths in documents

Every path written in a document or comment is relative to the repository
root, never to the current file and never absolute on disk: write
`tasks/task1/ai/01-input.md`, not `ai/01-input.md` or `/Users/…`. Markdown link
targets use a leading slash so GitHub resolves them from the root:
`[tasks/task1/ai/01-input.md](/tasks/task1/ai/01-input.md)`.

## Feedback trail

When the author corrects AI output, leave a trace that the audit can link to:

- Small, local correction — a comment block at the place of the fix:
  ```js
  // FEEDBACK(task1): AI read the whole file into memory; spec requires streaming.
  // Author's correction; see tasks/task1/ai/03-feedback-streaming.md
  ```
  Use exactly the `FEEDBACK(taskN):` prefix so `rg 'FEEDBACK\(task1\)'` finds all of them.
- Larger correction or an additional spec written to steer the AI — a file
  `tasks/taskN/ai/NN-feedback-<topic>.md` or `NN-spec-<topic>.md`.
- The fix itself goes in its own commit (see below) so the audit has one hash per item.

## Commits

- Do not commit unless the author asks. Staging (`git add`) is fine when asked.
- Conventional style, scoped by assignment: `feat(task1): …`, `fix(task1): …`,
  `docs(task1): …`, `adr: …`. A fix that resolves an audit discrepancy is its
  own commit: `fix(task1): <what diverged from spec>`.
- Every AI-assisted commit carries the trailer
  `Agent: jcode <version> (<model>)`, which records the exact tool and model.
  Do not add `Co-Authored-By` trailers for AI assistants.
- Commits referenced from a `DEFENSE.md` audit are immutable: never amend,
  rebase, or force-push them. Fix forward with a new commit.
- Each submitted assignment is tagged `taskN` on the commit that was handed in.

## ADRs

`adr/NNNN-<slug>.md`, copied from `adr/0000-template.md` (MADR). Required
sections: Status, Context, Decision Drivers, Considered Options (each with pros
and cons), Decision, Consequences. An option without pros/cons, or an ADR
without consequences, is incomplete. Superseded ADRs stay in place with
`Status: Superseded by NNNN`.

## Code

- Node.js (see `package.json` for the version and scripts once it exists).
- Run tests before saying something works.
