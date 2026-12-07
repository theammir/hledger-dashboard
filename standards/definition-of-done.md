# Definition of Done

## A change (commit or pull request) is done when

- [ ] `pnpm verify` passes: format, lint, typecheck, tests, build (see
      [checks.md](/standards/checks.md)). The git hooks run the same checks.
- [ ] New behaviour has a test, or the commit says why it cannot have one yet.
- [ ] Code that the author corrected after AI generation carries a
      `FEEDBACK(taskN):` comment, or links a feedback file in `tasks/taskN/ai/`.
- [ ] An AI-assisted commit has the `Agent:` trailer.
- [ ] A decision that meets the bar in [adr.md](/standards/adr.md) has an ADR.
- [ ] Docs that the change makes wrong are updated in the same commit.
- [ ] No secrets, personal journal data, or `.env` contents in the diff.

## An assignment is done when

- [ ] Every acceptance criterion in `tasks/taskN/spec.md` is met, and each one can be
      checked through a link, a command, or a test.
- [ ] `tasks/taskN/spec.md` fits [spec-format.md](/standards/spec-format.md).
- [ ] Diagrams exist both as source (`.mmd`) and rendered (`.svg`) in
      `tasks/taskN/diagrams/`.
- [ ] `tasks/taskN/ai/` holds the verbatim prompts, the author's input and answers,
      and the exported chats; `tasks/taskN/ai/README.md` indexes them.
- [ ] The author has written `tasks/taskN/DEFENSE.md`, including the top-3 audit
      with links to fix commits and the trail.
- [ ] The root `README.md` table links the assignment.
- [ ] The assignment's `taskN` branch is merged into `master` through a pull request,
      and the merge commit is tagged `taskN-submitted` and pushed.
