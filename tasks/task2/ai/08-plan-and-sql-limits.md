# Task 2 · 08 · Author's questions on widget SQL limits and the plan

The author's messages, verbatim (2026-12-08, jcode session), after ADR 0015 was
drafted.

## 🧑 Human (author), 16:05 UTC

We have planned for widgets to be raw SQL, but also accepted that they are not fully capable isolated iframes yet. When we try to make them more robust in the future, will the same direction hold up? WIll we need to restrict the SQL queries that users generate (for their own benefit mainly), or not really?

## 🧑 Human (author), 16:07 UTC

Reply to the agent's answer (the direction holds; proposed limits: memory and thread caps, a row cap, a save-time check that queries read only `w1`):

For now let's leave everything as it is.

## 🧑 Human (author), 16:09 UTC

accept 0015. where's the plan so i can read it?

## 🧑 Human (author), 16:16 UTC

i am not going to review 5 kloc of code. i didn't prompt you to use superpowers, do you think it's beneficial for a scope of this size to use superpowers? We already have ADRs and the spec, the plan just did the heavy lifting of the research and has written some (or most) of the code. Wouldn't it be better to only have this code in one place - in the source files? Or should we go with the plan and then delete it? Are decisions made in the plan recorded in the spec and ADRs, or does it not decide anything but the very implementation details, so it's safe to not stage?

## 🧑 Human (author), 16:21 UTC

Reply to the agent's proposal (remove the plan, record its decisions in the spec and the domain spec, then implement straight into source files):

don't overwrite the commit history, let's remove it in a separate commit. i agree with amendments, though how does precision work?
