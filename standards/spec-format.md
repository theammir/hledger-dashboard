# Spec format

Every assignment has one `tasks/taskN/spec.md`. It describes what the assignment must
deliver, in enough detail that the result can be checked against it.

## Limits

- One printed page of prose. Diagrams are linked as images, with their source in
  `tasks/taskN/diagrams/`, and do not count toward the page.
- Detail that does not fit belongs in an ADR (a decision and its reasons) or in code.
- The spec states _what_ and _why_. _How_ lives in ADRs and code.

## Header

The first line marks authorship, as required by [AGENTS.md](/AGENTS.md):

```markdown
> 🤖 Drafted by AI from [tasks/taskN/ai/02-input.md](/tasks/taskN/ai/02-input.md); reviewed by the author.
```

## Sections, in this order

1. **Intent.** Two to four sentences: the problem and who it is for.
2. **Scope.** What this assignment delivers, and what it explicitly leaves for later.
3. **Components / modules.** The parts of the system and how they interact, with a
   diagram.
4. **Data.** Entities and their relations (ER diagram), and which data is the source
   of truth versus derived.
5. **Key scenarios.** For each scenario: trigger, the steps data goes through, and
   the observable result.
6. **Acceptance criteria.** A numbered checklist (`AC1`, `AC2`, …). Each criterion is
   verifiable by a command, a test, or a link to an artifact. The DEFENSE audit and
   the [Definition of Done](/standards/definition-of-done.md) refer to these numbers.
   The criteria come from the author; the agent only checks, suggests and formats
   them (see [AGENTS.md](/AGENTS.md)).

Sections may be marked "n/a for this assignment" but are not removed.

## Changes after review

If the author corrects the spec, the correction is recorded in the feedback trail
(`tasks/taskN/ai/NN-feedback-*.md`) and applied in a separate commit, so the audit
can show the spec before and after.
