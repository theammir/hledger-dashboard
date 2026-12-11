# Architecture Decision Records

ADRs follow [MADR](https://adr.github.io/madr/). Copy
[adr-template.md](/standards/adr-template.md) to `adr/NNNN-<slug>.md`.

## When to write one

Write an ADR when a decision:

- chooses between real alternatives (a library, a storage model, a protocol), and
- would be expensive to reverse, or would confuse a future reader without the reasons.

Routine choices that follow from an existing ADR do not need their own.

## Numbering and lifecycle

- Numbers are global and sequential across all assignments: `0001`, `0002`, …
- `Status` is one of `proposed`, `accepted`, `deprecated`, `superseded by NNNN`,
  or `accepted, amended by NNNN`. An ADR is `accepted` only after the author agrees
  with it.
- Accepted ADRs are not rewritten. A changed decision gets a new ADR:
  - if it replaces the whole decision, the old one's status becomes
    `superseded by NNNN`;
  - if it changes only part of it, the old one's status becomes
    `accepted, amended by NNNN`, and the new ADR names the parts it changes.
    The old ADR's status changes when the new one is accepted, not while it is
    proposed. Fixing typos and broken links in place is fine.
- ADRs record why. The current state of a design (for example the widget format)
  lives in a reference document that is edited in place, and links to the ADRs
  behind it.
- Each ADR names the assignment it was made in.

## Required sections

Status, Context, Decision Drivers, Considered Options, Decision, Consequences.

- **Considered Options:** at least two. Every option lists its pros _and_ cons;
  a list of names without them does not explain the choice.
- **Decision:** names the chosen option and ties the reason back to the drivers.
- **Consequences:** positive and negative. An ADR without consequences is incomplete.

## Authorship

ADRs drafted by AI carry the same header marker as the spec (see
[AGENTS.md](/AGENTS.md)) and link the input they were drafted from.
