> 🤖 Drafted by AI from [tasks/task2/ai/06-domain-input.md](/tasks/task2/ai/06-domain-input.md) and [tasks/task2/ai/05-spike-widget-format.md](/tasks/task2/ai/05-spike-widget-format.md); reviewed by the author.

# Task 2: Domain specification

The rules behind the numbers on the dashboard and the column-level schema that
widgets query. It complements [tasks/task2/spec.md](/tasks/task2/spec.md) and the
widget format in [ADR 0013](/adr/0013-widget-definition-sql-echarts.md). The
formulas are deliberately simple for this task; refining them is later work.

## Accounts and roles

The author's journals use `Assets`, `Assets:Cash`, `Assets:Bank:*`, `Assets:Invest`,
`Assets:*:Savings`, `Expenses`, `Expenses:Taxes:*`, `Income` and `Liabilities`.
hledger already infers the top-level account types from these names
(`Assets:Bank:*` and `Assets:Cash` become `C`, `Assets:Invest` becomes `A`), and
ingest stores that type. On top of the types, the dashboard assigns **roles**.

The roles come from one file in this repository, `server/config/accounts.json`.
Changing the account structure means editing that file. No code changes, and
the next ingest applies it. Each role is a list of case-insensitive regular
expressions over the full account name, and an account takes every role that
matches:

```json
{
  "roles": {
    "asset": ["^Assets(:|$)"],
    "liability": ["^Liabilities(:|$)"],
    "income": ["^Income(:|$)"],
    "expense": ["^Expenses(:|$)"],
    "cash": ["^Assets:Cash(:|$)", "^Assets:Bank(:|$)"],
    "savings": ["^Assets:[^:]+:Savings(:|$)"],
    "invested": ["^Assets:Invest(:|$)"],
    "tax": ["^Expenses:Taxes(:|$)"]
  }
}
```

The file is validated at startup; an invalid regular expression stops the server
with the role and pattern named. An account that matches no role is still
ingested and shown in account breakdowns, but no formula counts it (for example
`Equity:*`).

The alternative is tags on `account` directives in the journals. It is not used in
this task, because the author's journals do not declare most accounts and the
regular expressions cover undeclared accounts too. The author wants to explore it
later ([tasks/task2/ai/06-domain-input.md](/tasks/task2/ai/06-domain-input.md)).

## Commodities

- A `commodity` directive carries the tag `kind: currency` or `kind: asset`.
  Without the tag, the kind is `asset`.
- The tag is not called `type`, because postings inherit commodity tags and would
  then carry hledger's account `type:` and the commodity's `type:` at the same
  time (spike finding 7).
- Only a `currency` can be the main currency. The first main currency is set
  in `server/config/accounts.json` as `"defaultCurrency"`; after that it is a
  setting.
- **Precision** is the number of decimal places a commodity is displayed with.
  It comes from hledger: the `commodity` directive's format (`1,000.00 UAH` gives 2),
  or, without a directive, the most decimal places seen in the journal. It is read
  from `hledger bal -O json` (`astyle.asprecision`); `print -O json` keeps each
  amount's own style instead. It only affects display: stored amounts stay exact.

## Signs and valuation

- Amounts are stored with hledger's signs: assets and expenses positive, income,
  liabilities and equity negative.
- **Balances** (net worth, invested, liabilities) are valued at the **end** of
  each period, with that day's rate.
- **Flows** (earned, spent) are valued at the **posting date**.
- Pending (`!`) and unmarked transactions count like cleared ones, as in hledger's
  default reports.
- A commodity that has no price path to the main currency has no rate, so it drops
  out of every valued total. Ingest logs it as `ingest.rate_missing` with the
  commodity and the currency.

## Formulas

All in the main currency.

| Name             | Definition                                                         |
| ---------------- | ------------------------------------------------------------------ |
| assets(t)        | Σ value of `asset` accounts at t                                   |
| owed(t)          | −Σ value of `liability` accounts at t (a positive number)          |
| net worth(t)     | assets(t) − owed(t)                                                |
| invested(t)      | Σ value of `invested` accounts at t (market value)                 |
| earned(p)        | −Σ value of `income` postings in period p                          |
| spent(p)         | Σ value of `expense` postings in p, taxes included                 |
| saved(p)         | earned(p) − spent(p): what was saved or invested                   |
| savings rate(p)  | saved(p) / earned(p); empty if earned(p) = 0                       |
| expense rate(p)  | spent(p) / earned(p); empty if earned(p) = 0                       |
| invested flow(p) | Σ value of postings to `invested` accounts in p (net transfers in) |
| unspent(p)       | saved(p) − invested flow(p); negative when savings were drawn down |

Consequences that are accepted for now:

- Savings rate and expense rate add up to 100%.
- Unrealised gains change net worth and invested, but they are not earned.
- A ratio over a window is the sum of each part over the window, divided:
  Σ saved / Σ earned. It is not an average of the per-period ratios.
- An empty ratio is `NULL` in SQL, never a division error, and a tile shows it as `—`.

**Where the signs are shown:**

- In the net-worth chart, owed is plotted as a positive red line, so that net worth
  plus owed equals assets.
- In account breakdowns (pie, tree), liabilities keep their negative sign.

## Time

- **Global controls:** the date range `$from`–`$to` (inclusive) and the interval
  `$interval`: `day`, `week`, `month`, `quarter` or `year`.
- **Period ends:** a period ends on its last day, or on `$to` if that is earlier.
- **A widget's own window:**
  - `inherit` (the default);
  - `{ last: "<n><D|W|M|Y>" }`, counted back from `$to`;
  - `ytd`, from 1 January of `$to`'s year.
- **A local window selector:** a widget may list `windowChoices` to get one in its
  tile. The choice is local to the browser and is not saved.

**The rate explorer** uses `windowChoices: ["inherit", "1W", "1M", "1Y", "ytd", "5Y"]`.
It follows the dashboard by default. It shows the rates of the selected commodities
against the main currency:

- several commodities are indexed to 100 at the start of the window, so their
  changes are comparable;
- one commodity is shown as its actual rate. The widget has a `commodity`
  parameter: empty means all commodities, indexed; a symbol means that one, actual.
  It is set in the widget editor.

## Schema

**Widgets read the cache only.** It goes through read-only views in a schema
`w1`, so a future incompatible change can ship as `w2` while saved widgets
keep working. The cache is rebuilt per revision. Amounts are exact decimals;
rates are floating point, as hledger computes them.

| Table       | Columns                                                                                                                                                                                              |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `revision`  | `sha` PK, `ingested_at`                                                                                                                                                                              |
| `txn`       | `id` PK (hledger index), `date`, `date2`, `status` (`unmarked`, `pending`, `cleared`), `code`, `description`, `comment`, `source_file`, `source_line`                                                |
| `posting`   | `id` PK, `txn_id` FK, `date` (posting date or the transaction's), `account` FK, `commodity` FK, `amount` DECIMAL(38,10), `cost_commodity`, `cost_amount`, `status`, `tags` (list of `{name, value}`) |
| `account`   | `name` PK, `parent`, `leaf`, `depth`, `type` (hledger: `A L E R X C V`), `roles` (list, from the config)                                                                                             |
| `commodity` | `symbol` PK, `kind` (`currency`, `asset`), `precision`                                                                                                                                               |
| `price`     | `date`, `base`, `quote`, `rate`, `origin` (`journal`, `pending`); stage B only                                                                                                                       |
| `rate`      | `date`, `commodity`, `currency`, `rate`; PK (`date`, `commodity`, `currency`); one row per day from the first posting to today                                                                       |

Stage A has no `price` table. `hledger prices` has no JSON output, and widgets
need only `rate`. The table arrives in stage B, together with the persisted
pending prices.

A table macro saves every widget the same join:
`valued_postings(currency)` returns each posting with `value` (amount × the rate on
the posting date) and the account's `type` and `roles`.

**State is the app's own data.** It lives in memory in stage A and in
`state.duckdb` in stage B:

| Table           | Columns                                                                                                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setting`       | `key` PK, `value` JSON, `version`, `updated_at`                                                                                                                                             |
| `widget`        | `id` PK (UUIDv7), `definition` JSON (ADR 0013), `grid` JSON, `origin` (`preset`, `user`, `llm`), `version`, `updated_at`                                                                    |
| `pending_price` | `date`, `base`, `quote`, `rate`, `source`, `fetched_at`; PK (`date`, `base`, `quote`)                                                                                                       |
| `sync_run`      | `process_id` PK (UUIDv7), `trigger` (`webhook`, `poll`, `manual`, `save`), `caused_by` (list), `started_at`, `finished_at`, `outcome` (`ok`, `skipped`, `failed`), `revision`, `error_code` |

## Validation

| Rule                                                                                        | Error                     |
| ------------------------------------------------------------------------------------------- | ------------------------- |
| Main currency is a known commodity with `kind = currency`                                   | `Validation`              |
| A widget definition matches the zod schema for ADR 0013                                     | `Validation`              |
| Widget SQL is one statement, a `SELECT` or `WITH … SELECT`, and runs with `LIMIT 0` on `w1` | `QueryFailed`             |
| A widget's grid fits the 12-column grid                                                     | `Validation`              |
| A write to `widget` or `setting` carries the current `version`                              | `Conflict`                |
| A journal save carries the current revision in `If-Match`, and `hledger check` passes       | `Conflict` / `Validation` |

## Test journal

`server/fixtures/journal/` follows the author's structure, with generated
amounts and no real data:

- `Assets:Bank:Checking`, `Assets:Bank:Savings`, `Assets:Cash`,
  `Assets:Invest:Broker`;
- `Liabilities:Card`;
- `Income:Salary`;
- `Expenses:*`, including `Expenses:Taxes:Income`;
- commodities UAH, USD and EUR (`kind: currency`) and one asset;
- some pending transactions;
- split into several files with `include`.
