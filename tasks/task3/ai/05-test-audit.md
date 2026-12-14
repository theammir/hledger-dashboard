# Task 3 · 05 · Test audit

After the coverage and mutation report, the author asked for an audit of the tests.
The agent read the task 3 tests itself; three helper agents read the older server
and web tests. Each finding was checked against the code under test.

## 🧑 Human (author), 2026-12-11 13:04 UTC

> report which modules' coverage we have improved, which mutation test have we exercised and if there were any surviving mutants

## 🧑 Human (author), 2026-12-11 13:09 UTC

> audit tests and find those that have been added to guard against a very specific thing, witout guarding for its general case, or otherwise unhelpful green tests

## 🤖 AI, findings in the task 3 tests (summary)

1. `server/test/format.test.ts`: the "missing value is a dash" list is hand-picked.
   `money(" ")`, `money([])` show `0 UAH`, `money(true)` shows `1 UAH`, and
   `money(Infinity)` shows `∞ UAH`.
2. `server/test/format.test.ts`: the `-0` and halves tests each pin the one value of
   the bug they were found with; the rules (no value shows a minus before a zero;
   `f(-x)` is `f(x)` with a minus) are not checked.
3. `server/test/prices-journal.test.ts`: the two sort tests were written to kill one
   mutant each, with one hand-picked order. That the merge does not depend on the
   order of its input, and that a record survives formatting and parsing, is not checked.
4. `tests/integration/server.test.ts` (I2): the expected number of sync runs is
   computed from the server's own `running` answers, so a server that never joins
   triggers into one run still passes.
5. `tests/e2e/currency.spec.ts` (E3) and `tests/e2e/dashboard.spec.ts` (E1): PLN can
   be the main currency because of its `kind: currency` tag alone, and the end
   check ("no tile shows an error") passes when nothing is valued in PLN. The E1
   names promise more than their checks: one tile of all, "a" drill-down rather than
   the clicked slice's, "a" data response rather than one in the new currency.

About 45 findings in the older tests were reported too; they are outside task 3.

## 🧑 Human (author), 2026-12-11 13:30 UTC

> go ahead

The agent fixes findings 1–5: property checks over many values instead of the one
value of each bug, oracles that can fail, and the formatters' handling of values
that are not finite numbers.

Two more things came out of the fixes: the Sync now E2E test began to fail on the
host, because the sync panel read the list of runs only once, 1.5 s after the
click, and a run there took 1.8 s; and the order rules killed a mutant that
[tasks/task3/mutation.md](/tasks/task3/mutation.md) had classified as equivalent.
