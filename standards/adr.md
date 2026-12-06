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
- `Status` is one of `proposed`, `accepted`, `deprecated`, `superseded by NNNN`.
  An ADR is `accepted` only after the author agrees with it.
- Accepted ADRs are not rewritten. A changed decision gets a new ADR, and the old
  one's status becomes `superseded by NNNN`.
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
