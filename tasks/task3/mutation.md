> 🤖 Drafted by AI from [tasks/task3/ai/02-scope-answers.md](/tasks/task3/ai/02-scope-answers.md) and [tasks/task3/ai/03-mutation-scope-and-assistant-answers.md](/tasks/task3/ai/03-mutation-scope-and-assistant-answers.md); reviewed by the author.

# Task 3: Mutation testing report

`pnpm test:mutation` runs [Stryker](https://stryker-mutator.io/) 10.1.1 over two
modules, with the tests in [server/stryker.config.json](/server/stryker.config.json):

| Module                                                                      | Why                                                                                   | Tests                                                                     |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [server/src/view/format.ts](/server/src/view/format.ts)                     | The unit module covered in full: every number on every tile goes through it           | [server/test/format.test.ts](/server/test/format.test.ts)                 |
| [server/src/domain/prices-journal.ts](/server/src/domain/prices-journal.ts) | The critical module: it decides what the server writes into the journal's prices file | [server/test/prices-journal.test.ts](/server/test/prices-journal.test.ts) |

Stryker's tap runner runs each `node:test` file as is, with Node's type stripping, so
no test moved to another framework. Only each module's own unit tests run: the
score says how well those tests check the module, not how well the whole suite does.
A run takes about 6 seconds. The HTML report is written to `server/reports/mutation/`.

## Scores

| Module              | First run                                                   | After the new tests                                         | After the test audit                                        |
| ------------------- | ----------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------- |
| `format.ts`         | 95.7% (67 killed, 3 survived)                               | 95.7% (67 killed, 3 survived)                               | 97.6% (82 killed, 2 survived)                               |
| `prices-journal.ts` | 82.4% (154 + 5 timeouts killed, 30 survived, 4 no coverage) | 92.2% (173 + 5 timeouts killed, 11 survived, 4 no coverage) | 92.8% (174 + 5 timeouts killed, 10 survived, 4 no coverage) |

The test audit ([tasks/task3/ai/05-test-audit.md](/tasks/task3/ai/05-test-audit.md))
replaced tests that pinned the one input of a bug or a mutant with rules checked over
many inputs: in `format.ts`, that anything but a finite number is a dash, that no value
shows a minus before a zero, and that `f(-x)` is `f(x)` with a minus; in
`prices-journal.ts`, that a written record reads back the same, and that the merged
file does not depend on the order of the new records. The `format.ts` change also
removed the code of one survivor (`v === undefined`).

`format.ts` was mutated after its unit tests had already found and fixed four bugs at
100% line and branch coverage (commits `a30c5ae`, `49991aa`): `-0 UAH`, `-0`,
`-0.0%`, and `-2.5` rounded to `-2` while `2.5` rounded to `3`. Its 9 runtime errors
are mutants that empty an option string of `Intl.NumberFormat`, which throws when the
module loads; Stryker leaves them out of the score.

## Surviving mutants

Each survivor of the first run is classified as a **real gap** (a test was missing;
now added), **equivalent** (no input the module can get behaves differently), or
**acceptable** (it behaves differently, but nothing worth a test depends on it).
Locations are those of the current code.

### `prices-journal.ts`: real gaps, killed by new tests

| Location        | Mutant                                                              | What the tests let through                                                                                                                                                                 |
| --------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 28 (3 mutants)  | `[ \t]+` → `[ \t]` after `P`, before the time, before the commodity | A P line aligned with several spaces would stop parsing, and the merge would then refuse the whole file                                                                                    |
| 28              | `(?::\d{2})?` → `(?::\d{2})`                                        | A time without seconds (`10:30`) would stop parsing                                                                                                                                        |
| 45              | `NUMBER.exec(amount)?.[0]` → `NUMBER.exec(amount)[0]`               | A P line without a rate would throw instead of being skipped                                                                                                                               |
| 47 (2 mutants)  | `!quote \|\| !rate` → `false`, `&&`                                 | A P line without a rate or a quote commodity would become a record                                                                                                                         |
| 58 (2 mutants)  | `first === -1` → `false`, `+1`                                      | A header-only file without a final newline would be refused as foreign                                                                                                                     |
| 61              | `line.trim() !== ""` → `line !== ""`                                | A blank line holding spaces between records would be refused as foreign                                                                                                                    |
| 87 (2 mutants)  | `first === -1 ? lines : …` → `false`, `+1`                          | The last header line of a file without records and a final newline would be dropped                                                                                                        |
| 91              | `line.trimEnd()` → `line.trimStart()`                               | Trailing spaces of existing records would be kept                                                                                                                                          |
| 110             | `a < b` → `a <= b`                                                  | Records of one day and one commodity were never checked to be sorted by quote                                                                                                              |
| 110 (3 mutants) | `a > b` → `true`, `a >= b`, `a <= b`                                | Records of one day were never checked to be sorted by commodity before quote                                                                                                               |
| 117             | `(…).trim() === ""` → `… === ""`                                    | Header lines of spaces would be kept before the records                                                                                                                                    |
| 118             | `header.join("\n")` → `header.join("")`                             | A header of two lines would be joined into one                                                                                                                                             |
| 110             | `a > b ? 1 : 0` → `0`                                               | Classified as equivalent at first, wrongly: in `byText(base) \|\| byText(quote)` a `0` for a later commodity falls through to the quote. Killed by the order rules added in the test audit |

The tests are the ones after the comment on mutation testing in
[server/test/prices-journal.test.ts](/server/test/prices-journal.test.ts); the five
sort mutants at line 110 are now killed by the order rules the test audit added. None of
these was a bug in the code: each was behaviour no test pinned down.

### `prices-journal.ts`: still surviving

| Location                    | Mutant                                                                                    | Class      | Reason                                                                                                                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 28                          | `[ \t]+` → `[ \t]` before the amount                                                      | Equivalent | The amount group `[^;]+?` takes the extra spaces; the rate is searched for in it and the commodity is trimmed                                            |
| 31 (2 mutants)              | `/^"(.*)"$/` → `/"(.*)"$/`, `/^"(.*)"/`                                                   | Equivalent | A symbol is quoted as a whole or not at all: the regex only matches whole quoted symbols, and a journal is checked by `hledger check` before it is saved |
| 89 (4 mutants)              | `first === -1 ? [] : lines.slice(first)` → `false`, `+1`, `["Stryker was here"]`, `lines` | Equivalent | Every line these mutants add comes before the first P record, so none of them parses as one                                                              |
| 18                          | `DEFAULT_PRICES_FILE` → `""`                                                              | Acceptable | A constant; the prices tests of the app (`prices-app.test.ts`, outside this run) use it                                                                  |
| 75                          | default file name in messages → `""`                                                      | Acceptable | Every caller passes the file's path; the default only names it in a message                                                                              |
| 82                          | the error's field list `[]` → `["Stryker was here"]`                                      | Acceptable | A whole-file error has no fields; the test checks the line and the message the editor shows                                                              |
| 44 (2 mutants, no coverage) | the defaults of `base` and `amount`                                                       | Equivalent | Both groups always take part in a match; the defaults are for the type checker                                                                           |
| 112, 117 (no coverage)      | `?? []`, `?? ""`                                                                          | Equivalent | Unreachable fallbacks for the type checker: the date comes from the map's keys, and the loop checks the header is not empty                              |

### `format.ts`: still surviving

| Location | Mutant                                           | Class      | Reason                                                                                                                          |
| -------- | ------------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 40       | `if (dim === undefined) continue` → `if (false)` | Acceptable | Without it the row is read at key `""` or index `undefined`, which holds a number only for a column named with the empty string |
| 43       | the fallback key `""` → `"Stryker was here!"`    | Acceptable | Differs only for a row with a column of that name                                                                               |

## Classification totals

| Class      | Count                      | Status              |
| ---------- | -------------------------- | ------------------- |
| Real gap   | 20                         | Killed by new tests |
| Equivalent | 7 survived + 4 no coverage | Kept; listed above  |
| Acceptable | 5                          | Kept; listed above  |
