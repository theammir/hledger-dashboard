# nodejs

Node.js project developed incrementally across course assignments.

## Assignments — start review here

| Assignment | Defense (read first) | Spec | ADRs | Submitted state |
|---|---|---|---|---|
| Task 1 | [tasks/task1/DEFENSE.md](/tasks/task1/DEFENSE.md) | [spec](/tasks/task1/spec.md) | — | tag `task1` |

Each assignment folder (`tasks/taskN/`) contains:

- `DEFENSE.md`: one-page defense, the entry point for review.
- `spec.md`: one-page specification (intent, entities/steps, acceptance criteria), drafted by AI from the author's input in `tasks/taskN/ai/`.
- `ai/`: verbatim prompt trace, feedback, and exported AI chats, indexed in `tasks/taskN/ai/README.md`.
- `diagrams/`: diagram sources together with their rendered images.

Architecture decisions live in [`adr/`](/adr/) and are shared across assignments.

## AI-assisted work

Commits made with an AI assistant carry an `Agent:` trailer naming the tool and
model (`git log --grep '^Agent:'`). Author corrections to AI output are marked
in code with `FEEDBACK(taskN):` comments. See
[AGENTS.md](/AGENTS.md) for the full conventions.
