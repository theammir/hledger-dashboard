// Commit messages must be Conventional Commits (ADR 0032): `feat(task4): …`,
// `fix(task4): …`, `adr: …`. CI's `commits` job checks every commit of a pull request
// with this config; merge commits are skipped by commitlint's default ignores.
import conventional from "@commitlint/config-conventional";

export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    // `adr:` marks a commit that adds or changes an architecture decision
    // (AGENTS.md), on top of the conventional types.
    "type-enum": [2, "always", [...conventional.rules["type-enum"][2], "adr"]],
    // The preset also forbids a subject that starts upper-case. Conventional Commits
    // itself does not, and a subject may begin with a name such as `DEFENSE.md`.
    // FEEDBACK(task4): the author's `docs(task4): DEFENSE.md` failed this rule; the
    // author chose to drop it. See tasks/task4/ai/11-merge-prep.md
    "subject-case": [0],
  },
};
