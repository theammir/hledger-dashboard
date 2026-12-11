# Task 2 · 14 · Author's feedback on the focus chip

The author's message, verbatim (2026-12-08, jcode session), after dashboard sections
(ADR 0019) were implemented.

## 🧑 Human (author), 22:09 UTC

> You added a pill for a current focus that is displayed on a previously invisible row on the page, shifting the layout. Don't display the pill, and don't display the current focus range at all for now

The agent removed the row of variable chips from the dashboard and the followed
range from tile headers; followed values (e.g. an account) are still shown in the
header. The chips came from ADR 0016 ("Each set variable is shown as a chip with ✕
to clear it"), so that line of the accepted ADR no longer matches the page. A focus
is now cleared by clicking the selected row again, the back button, or changing the
dashboard range.
