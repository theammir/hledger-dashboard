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
  },
};
