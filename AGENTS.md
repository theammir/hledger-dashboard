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
README.md               project idea, dev setup, index table: assignment → DEFENSE, spec, ADRs, tag
AGENTS.md               this file
server/                 backend: Node + Hono (src/, test/)
web/                    frontend: Svelte SPA built with Vite
tests/                  integration (node:test) and E2E (Playwright) suites, run against a started server (ADR 0030)
packages/rates/         library: daily exchange rates through an injected hledger runner (ADR 0035, 0036)
perf/                   measurement scripts (load, profile, query plans, Lighthouse); results in perf/results/
Makefile                entry point for the measurements; never run in CI or the hooks
Dockerfile              the whole app in one image; `pnpm test:all` tests it
adr/NNNN-<slug>.md      architecture decisions, numbered across the whole project (MADR)
standards/              spec format, ADR rules + template, Definition of Done, list of checks
tasks/taskN/
  DEFENSE.md            1 page, written by the author after the work is done — agents never write it
  spec.md               ≤1 page, written from the author's intent and acceptance criteria (standards/spec-format.md)
  domain.md             optional: domain rules, formulas and schema that do not fit the spec's page
  ai/                   prompt trace, verbatim and redacted (excluded from the formatter)
    README.md           index: file → turns → one-line summary
    NN-<topic>.md       one topic per file: a range of chat turns exported with
                        .agents/skills/ai-trace, never overlapping another file;
                        or a hand-written feedback note / extra spec
    NN-<topic>/         optional: images referenced from NN-<topic>.md (e.g. spike screenshots)
  diagrams/             Mermaid source (.mmd) next to the rendered .svg
.agents/skills/         project skills (ai-trace: export jcode chats to ai/)
flake.nix, lefthook.yml, biome.jsonc, pnpm-workspace.yaml   tooling (ADR 0009)
```

## Authorship boundaries

The point of the review is to see the author's contribution separately from the
AI's. Keep that boundary visible:

- `DEFENSE.md` is the author's own writing, filled in after the assignment's
  work is done. Agents must not write or rewrite it; they may point out missing
  items or supply facts on request (commit hashes, file links).
- `spec.md` is written from the author's intent and acceptance criteria: the
  assignment text, notes and answers to questions, saved verbatim in
  `tasks/taskN/ai/` before the spec is written and linked from the spec header. The
  author reviews the spec; their corrections go into the feedback trail, not silently
  into the spec.
- Acceptance criteria in `spec.md` come from the author. The agent may check them
  (against the assignment, and whether each one can be verified), suggest changes for
  the author to accept or reject, and format them. It does not write new criteria or
  change what an existing one means on its own.
- Files written by hand start with `> ✍️ Written by the author.`; AI-drafted
  documents start with `> 🤖 Drafted by AI from <root-relative link to input>; reviewed by the author.`
- Never paraphrase or "clean up" prompts in `tasks/taskN/ai/`. They are kept verbatim,
  including typos. If the AI improved a prompt, keep both the original and the
  improved version, labelled.
- Answers the author gave to an agent's clarifying questions go into `tasks/taskN/ai/` too.

## Private information in committed files

The repository is public. Nothing that the reader could not already see may be
committed: personal names other than the author's public GitHub handle, work or
client accounts and projects, hostnames, local usernames and absolute paths,
installed software and machine configuration, tokens, private emails.

- Exported traces are redacted by the exporter. Names only the author knows to be
  private go in `.agents/skills/ai-trace/redact.local.json` (gitignored). Each
  export then gets a first-pass review by a cheap model, and the main agent
  decides what to redact (see the ai-trace skill).
- Agents also check every other file they write (docs, comments, test fixtures) for
  the same kinds of detail before staging it.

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
- Each assignment is developed on its own branch, `taskN`, created from `master`.
  Work reaches `master` only through a pull request from that branch, which the
  author reviews and merges. Agents do not commit to `master`, and do not open or
  merge pull requests unless asked.
- Pull requests are merged with a merge commit, not squash or rebase, so the commit
  hashes cited in `DEFENSE.md` stay valid on `master`.
- Each submitted assignment is tagged `taskN-submitted` on the merge commit that was
  handed in. The tag cannot be plain `taskN`: git would confuse it with the branch.

## ADRs

Rules and template: [standards/adr.md](/standards/adr.md). Agents draft ADRs as
`proposed`; only the author moves them to `accepted`.

## Code

- Enter the dev shell first (`nix develop` or direnv). It provides node, pnpm,
  hledger, pricehist and lefthook.
- `pnpm verify` before saying something works; the full list of checks is in
  [standards/checks.md](/standards/checks.md).
- `server/` runs TypeScript directly through Node's type stripping: relative imports
  end in `.ts`, and only erasable syntax is allowed (no `enum`, no parameter properties).
- Definition of Done: [standards/definition-of-done.md](/standards/definition-of-done.md).
