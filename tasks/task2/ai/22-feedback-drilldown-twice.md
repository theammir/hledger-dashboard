# Task 2 · 22 · Author's feedback: a drill-down that descends twice

The author's message, verbatim (2026-12-09, jcode session), after the assistant fixes
of commits `8f9d063`, `d13c521` and `c809ad5`.

## 🧑 Human (author), 03:51 UTC

> Ok, now the llm got everything right quickly, but when i asked it to fix my spending drill down, it made the pie sectors descend twice into the category, like "Housing -> Housing", and i had to click back twice to get on the previous level. I asked to fix it but it didn't help.

The saved widget kept one account segment in `$category` and, below the top level,
read the fourth part of a three-part account name, so every category opened a single
slice with an empty name; clicking it pushed an empty category, which showed the top
level again with two steps to go back. The model could not see this: checks ran
only the top level, and over the current month, where the author's journal has no
rows. Checks now run over the journal's last year, run a drill-down once more for
the first clickable row and reject a level that repeats the value, is empty or has
an empty name, and the guide describes the full-path drill-down of the preset.
