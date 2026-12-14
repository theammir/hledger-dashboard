> 🤖 Drafted by AI from [tasks/task3/ai/05-test-audit.md](/tasks/task3/ai/05-test-audit.md), [tasks/task3/ai/06-pln-valuation-and-older-tests.md](/tasks/task3/ai/06-pln-valuation-and-older-tests.md) and [tasks/task3/ai/07-check-the-reasoning.md](/tasks/task3/ai/07-check-the-reasoning.md); reviewed by the author.

# Task 3: Test audit

The author asked for tests that guard one hand-picked case instead of the rule, or
that cannot fail. The audit found 5 such places in the task 3 tests and 42 in the
older ones. Each was rewritten (commits `2acbe16` to `4705866` and `77e2abe` to
`7847e27`) to check the rule over many inputs, with an exact oracle, or deleted as a
duplicate.

## How each fix was checked

A rewritten test is only better if it fails on the bug the old one let through. For
every rewritten test, the bug that the finding described was put into the product
code, in a separate worktree, and the old and the new version of the test were run
against it. **Old** is the old test's result, **New** the new one's: a good fix reads
PASS → FAIL. Deleted duplicates and tautologies are not listed.

### Task 3 tests

| Test                                                                         | Bug put in                                                                                           | Old   | New  |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ----- | ---- |
| `format.test.ts`: no minus before a zero, `f(-x)` is `f(x)` with a minus     | `signDisplay: "negative"` removed (shows `-0 UAH`)                                                   | FAIL¹ | FAIL |
| `format.test.ts`: anything not a finite number is a dash                     | none needed: the new test found `" "`, `[]`, `true`, `Infinity` shown as amounts; fixed in `2acbe16` | PASS  | FAIL |
| `prices-journal.test.ts`: the merge does not depend on the order of the rows | `a > b ? 1 : 0` → `0` in the sort (Stryker)                                                          | PASS  | FAIL |
| `server.test.ts` I2: syncs triggered while one runs share one run            | `sync-runner.ts`: every trigger starts its own run                                                   | PASS  | FAIL |

¹ The old tests caught this bug for the one value each pinned; the new ones check
the rule over about 400 values.

### Assistant, presets, widget schema (`77e2abe`)

| Test                                                                 | Bug put in                                                       | Old  | New          |
| -------------------------------------------------------------------- | ---------------------------------------------------------------- | ---- | ------------ |
| `assist-prompt`: each series built from rows is named with its shape | "graph" dropped from the links bullet of the prompt              | PASS | PASS → FAIL² |
| `presets`: savings rate                                              | `valued_postings` stops multiplying by the rate                  | PASS | FAIL         |
| `presets`: every preset returns every column its view reads          | a cash-flow column renamed in its SQL                            | PASS | FAIL         |
| `presets`: net worth, invested and owed                              | owed sums only positive liabilities (always 0)                   | PASS | FAIL         |
| `widget-schema`: windows, choices, params and interactions are kept  | the parser drops `windowChoices`                                 | PASS | FAIL         |
| `widget-schema`: reserved parameters                                 | only `from` and `to` reserved; or the issue names the wrong path | PASS | FAIL         |
| `widget-schema`: a drill-down parameter must be declared             | the issue names `interactions.drilldown`                         | PASS | FAIL         |
| `widget-schema`: the grid's edges                                    | a height of 0 allowed                                            | PASS | FAIL         |
| `assist`: the prompt's size and hash are logged                      | the hash taken over the user's message                           | PASS | FAIL         |
| `reference`: an unknown kind lists every kind                        | only the first three kinds listed                                | PASS | FAIL         |
| `option-docs`: children are one level below their part               | deep paths parented two levels up                                | PASS | FAIL         |

² The first rewrite matched "graph" as a word anywhere, and a catalogue of series
types elsewhere in the prompt still named it. It now checks the bullet that gives
the shape's `encode`.

### Cache, state, sections, checks (`10f1bb7`)

| Test                                                                    | Bug put in                           | Old   | New  |
| ----------------------------------------------------------------------- | ------------------------------------ | ----- | ---- |
| `cache`: writes, DDL and file reads are rejected with their own message | SELECT guard off; external access on | FAIL³ | FAIL |
| `cache`: `valued_postings` drops a posting without a rate on its date   | `JOIN` → `LEFT JOIN`                 | PASS  | FAIL |
| `sections`: the preset sections                                         | "Cash flow" opens collapsed          | PASS  | FAIL |
| `checks`: each check's message                                          | the repeated-name message reworded   | PASS  | FAIL |
| web `state`: each broken part of a URL falls back on its own            | a bad range resets the variables too | PASS  | FAIL |
| `state-store`: newest runs first, with a limit                          | the limit keeps the oldest run       | PASS  | FAIL |
| `state-store`: pending prices survive a reopen                          | `base` and `quote` swapped when read | PASS  | FAIL |
| `widgets-app`: a repeated widget's hidden copies are stored             | `hidden` not stored                  | PASS  | FAIL |
| `widgets-app`: a widget that fails the dry-run is not stored            | stored before it is checked          | PASS  | FAIL |

³ The finding was wrong here: the old test already failed on both bugs. The new
message checks are kept.

### Repo, hledger, HTTP, platform (`7847e27`)

| Test                                                                 | Bug put in                                  | Old  | New          |
| -------------------------------------------------------------------- | ------------------------------------------- | ---- | ------------ |
| `fs-repo`: edits never touch the fixtures                            | a commit also writes into the source        | PASS | FAIL         |
| `hledger`: check reports the file and line                           | the line is off by one                      | PASS | FAIL         |
| `hledger`: the included files                                        | `prices.journal` reported as `main.journal` | PASS | FAIL         |
| `hledger`: transactions                                              | the first transaction lost                  | PASS | FAIL         |
| `hledger`: amounts are exact decimal strings                         | amounts go through a float                  | PASS | PASS → FAIL⁴ |
| `hledger`: rates valued through USD                                  | rates rounded to one decimal                | PASS | FAIL         |
| `git-repo`: a half-written file is reset on reopen                   | the file emptied after the reset            | PASS | FAIL         |
| `domain`: decimal products                                           | the lone dot of `2.` kept                   | PASS | FAIL         |
| `http`: a manual sync is recorded with its cause                     | `causedBy` recorded empty                   | PASS | FAIL         |
| `http`: the dashboard's date span                                    | the span ends a day early                   | PASS | FAIL         |
| `http`: drill-down parameter                                         | the next level skips one                    | PASS | FAIL         |
| `http-base`: a missing or invalid process id gets a fresh one        | one fallback id for all requests            | PASS | FAIL         |
| `http-base`: field errors keep their check, and details are returned | `check` or `details` dropped                | PASS | PASS → FAIL⁴ |
| `ingest`: every transaction is loaded                                | pending transactions skipped                | PASS | FAIL         |
| `platform`: process ids are unique and sort in creation order        | one id reused; time bits reordered          | PASS | FAIL         |
| `smoke`: health reports hledger's version                            | the patch number dropped                    | PASS | FAIL         |

⁴ The rewrite still passed. Fixed after the check: a journal with `0.10`,
`10000000000000000.01`, `0.005` and `-12.5`; and an error with a `check` field and
`details`. Both now fail on the bug.

## Result

Of the 40 tests above, 37 failed on their bug at once; 3 did not, and were fixed
and checked again (marked ² and ⁴). One finding (³) was wrong: the old test was
already strong enough. The stronger E2E checks of E1 and E3 were not checked this
way.
