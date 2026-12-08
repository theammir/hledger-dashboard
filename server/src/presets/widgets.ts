// The preset dashboard (tasks/task2/spec.md). These are ordinary widget
// definitions (ADR 0013): the author can edit or delete them like any other.
import type { Grid, WidgetDefinitionInput } from "../domain/widget.ts";

// Buckets of $bucket covering $from..$to. The first starts at $from, not at the
// calendar boundary before it, so it never counts days outside the range.
const periods = `
  periods AS (
    SELECT greatest(b::DATE, $from::DATE) AS start,
           least((b + ('1 ' || $bucket)::INTERVAL - INTERVAL 1 DAY)::DATE, $to::DATE) AS end
    FROM generate_series(date_trunc($bucket, $from::DATE), $to::DATE, ('1 ' || $bucket)::INTERVAL) AS g(b)
  )`;

/**
 * Net worth, invested and owed at the end of each bucket, valued that day.
 * Holdings are running sums per commodity, picked at each bucket end with an
 * ASOF join, so daily buckets over years stay cheap.
 */
const balances = `
  WITH ${periods},
  deltas AS (
    SELECT p.date, p.commodity,
           list_contains(a.roles, 'invested') AS invested,
           list_contains(a.roles, 'liability') AS liability,
           sum(p.amount) AS d
    FROM posting p JOIN account a ON a.name = p.account
    WHERE list_has_any(a.roles, ['asset', 'liability']) AND p.date <= $to
    GROUP BY ALL
  ),
  running AS (
    SELECT *, sum(d) OVER (PARTITION BY commodity, invested, liability ORDER BY date) AS qty
    FROM deltas
  ),
  holdings AS (
    SELECT pe.end, k.commodity, k.invested, k.liability, r.qty
    FROM periods pe
    CROSS JOIN (SELECT DISTINCT commodity, invested, liability FROM deltas) k
    ASOF JOIN running r
      ON r.commodity = k.commodity AND r.invested = k.invested AND r.liability = k.liability
     AND r.date <= pe.end
  ),
  valued AS (
    SELECT h.end, h.invested, h.liability, h.qty * x.rate AS v
    FROM holdings h
    JOIN rate x ON x.date = h.end AND x.commodity = h.commodity AND x.currency = $currency
  )
  SELECT strftime(pe.end, '%Y-%m-%d') AS date,
         round(coalesce(sum(v), 0), 2) AS net_worth,
         round(coalesce(sum(v) FILTER (WHERE invested), 0), 2) AS invested,
         round(coalesce(-sum(v) FILTER (WHERE liability), 0), 2) AS owed
  FROM periods pe LEFT JOIN valued ON valued.end = pe.end
  GROUP BY pe.end ORDER BY pe.end`;

/** earned, spent, invested flow per bucket, valued on the posting date. */
const flows = `
  WITH ${periods},
  v AS (SELECT * FROM valued_postings($currency) WHERE date BETWEEN $from AND $to),
  per AS (
    SELECT pe.start, pe.end,
      coalesce(-sum(v.value) FILTER (WHERE list_contains(v.roles, 'income')), 0) AS earned,
      coalesce(sum(v.value) FILTER (WHERE list_contains(v.roles, 'expense')), 0) AS spent,
      coalesce(sum(v.value) FILTER (WHERE list_contains(v.roles, 'invested')), 0) AS invested
    FROM periods pe LEFT JOIN v ON v.date BETWEEN pe.start AND pe.end
    GROUP BY ALL
  )`;

const axisMoney = { type: "value", axisLabel: { formatter: "$fmt:compact" } };

function bigNumber(
  title: string,
  column: "net_worth" | "invested",
  color: string,
): WidgetDefinitionInput {
  return {
    title,
    window: { last: "12M" },
    bucket: "day",
    query: { sql: balances },
    view: {
      echarts: {
        grid: { left: 0, right: 0, top: "55%", bottom: 0 },
        xAxis: { type: "category", show: false, boundaryGap: false },
        yAxis: { type: "value", show: false, scale: true },
        graphic: [
          {
            type: "text",
            left: 8,
            top: 4,
            style: {
              text: `{{last.${column}|money}}`,
              fontSize: 28,
              fontWeight: "bold",
              fill: "#eee",
            },
          },
        ],
        series: [
          {
            type: "line",
            encode: { x: "date", y: column },
            symbol: "none",
            smooth: true,
            lineStyle: { color },
            areaStyle: { color, opacity: 0.25 },
          },
        ],
      },
    },
  };
}

/** The sections a new dashboard starts with (ADR 0019), in page order. */
export const PRESET_SECTIONS = [
  { key: "overview", title: "Overview", collapsed: false },
  { key: "cashflow", title: "Cash flow", collapsed: false },
  // One chart per commodity can be many; they stay folded until asked for.
  { key: "rates", title: "Exchange rates", collapsed: true },
] as const;

export const PRESETS: ReadonlyArray<{
  key: string;
  section: (typeof PRESET_SECTIONS)[number]["key"];
  definition: WidgetDefinitionInput;
  /** Inside the section's grid. */
  grid: Grid;
}> = [
  {
    key: "stats",
    section: "overview",
    grid: { x: 0, y: 0, w: 3, h: 4 },
    definition: {
      title: "Journal",
      follows: { range: "focus" },
      query: {
        sql: `SELECT count(*) AS txns,
                     count(*) FILTER (WHERE status = 'pending') AS unresolved,
                     strftime(min(date), '%Y-%m-%d') AS first,
                     strftime(max(date), '%Y-%m-%d') AS last
              FROM txn WHERE date BETWEEN $from AND $to`,
      },
      view: {
        echarts: {
          graphic: [
            {
              type: "text",
              left: 8,
              top: 4,
              style: { text: "Transactions", fill: "#888", fontSize: 12 },
            },
            {
              type: "text",
              left: 8,
              top: 20,
              style: { text: "{{last.txns}}", fill: "#eee", fontSize: 26, fontWeight: "bold" },
            },
            {
              type: "text",
              left: 8,
              top: 60,
              style: { text: "Unresolved (!)", fill: "#888", fontSize: 12 },
            },
            {
              type: "text",
              left: 8,
              top: 76,
              style: {
                text: "{{last.unresolved}}",
                fill: "#f5a623",
                fontSize: 26,
                fontWeight: "bold",
              },
            },
            {
              type: "text",
              left: 8,
              top: 116,
              style: { text: "First / last", fill: "#888", fontSize: 12 },
            },
            {
              type: "text",
              left: 8,
              top: 132,
              style: {
                text: "{{last.first}}\n{{last.last}}",
                fill: "#eee",
                fontSize: 14,
                lineHeight: 18,
              },
            },
          ],
        },
      },
    },
  },
  {
    key: "netWorth",
    section: "overview",
    grid: { x: 3, y: 0, w: 9, h: 4 },
    definition: {
      title: "Net worth",
      bucket: "day",
      bucketChoices: ["day", "week", "month"],
      query: { sql: balances },
      view: {
        echarts: {
          tooltip: { trigger: "axis", valueFormatter: "$fmt:money" },
          legend: { top: 0 },
          grid: { left: 60, right: 16, top: 32, bottom: 24 },
          xAxis: { type: "time" },
          yAxis: axisMoney,
          series: [
            {
              type: "line",
              name: "Net worth",
              encode: { x: "date", y: "net_worth" },
              showSymbol: false,
              lineStyle: { width: 3 },
              color: "#4caf50",
            },
            {
              type: "line",
              name: "Invested",
              encode: { x: "date", y: "invested" },
              showSymbol: false,
              areaStyle: { opacity: 0.2 },
              color: "#2196f3",
            },
            {
              type: "line",
              name: "Owed",
              encode: { x: "date", y: "owed" },
              showSymbol: false,
              color: "#e53935",
            },
          ],
        },
      },
    },
  },
  {
    key: "bigNetWorth",
    section: "overview",
    grid: { x: 0, y: 4, w: 4, h: 2 },
    definition: bigNumber("Net worth", "net_worth", "#4caf50"),
  },
  {
    key: "bigInvested",
    section: "overview",
    grid: { x: 4, y: 4, w: 4, h: 2 },
    definition: bigNumber("Invested", "invested", "#2196f3"),
  },
  {
    key: "savingsRate",
    section: "overview",
    grid: { x: 8, y: 4, w: 4, h: 2 },
    definition: {
      title: "Savings rate",
      window: { last: "12M" },
      bucket: "day",
      query: {
        // A running rate: saved / earned from the start of the range to each day,
        // so the last point is the rate of the whole range. A rate per bucket
        // swings wildly in buckets without a salary (ADR 0016).
        sql: `${flows},
          running AS (
            SELECT start, sum(earned) OVER w AS earned, sum(earned - spent) OVER w AS saved
            FROM per WINDOW w AS (ORDER BY start)
          )
          SELECT strftime(start, '%Y-%m-%d') AS date,
                 CASE WHEN earned = 0 THEN NULL ELSE round(saved / earned, 4) END AS rate
          FROM running ORDER BY start`,
      },
      view: {
        echarts: {
          grid: { left: 0, right: 0, top: "55%", bottom: 0 },
          xAxis: { type: "category", show: false, boundaryGap: false },
          yAxis: { type: "value", show: false },
          graphic: [
            {
              type: "text",
              left: 8,
              top: 4,
              style: {
                text: "{{last.rate|percent}}",
                fontSize: 28,
                fontWeight: "bold",
                fill: "#eee",
              },
            },
          ],
          series: [
            {
              type: "line",
              encode: { x: "date", y: "rate" },
              symbol: "none",
              lineStyle: { color: "#ab47bc" },
              areaStyle: { color: "#ab47bc", opacity: 0.25 },
            },
          ],
        },
      },
    },
  },
  {
    key: "cashflow",
    section: "cashflow",
    grid: { x: 0, y: 0, w: 12, h: 4 },
    definition: {
      title: "Cash flow",
      bucket: "month",
      bucketChoices: ["month", "quarter", "year"],
      query: {
        sql: `${flows}
          SELECT strftime(start, '%Y-%m-%d') AS start,
                 strftime("end", '%Y-%m-%d') AS "end",
                 round(spent, 0) AS spent,
                 round(invested, 0) AS invested,
                 round(earned - spent - invested, 0) AS unspent,
                 CASE WHEN earned = 0 THEN NULL ELSE round(spent / earned, 3) END AS expense_rate
          FROM per ORDER BY start`,
      },
      interactions: { select: { set: { focus: { from: "start", to: "end" } } } },
      view: {
        echarts: {
          tooltip: { trigger: "axis" },
          legend: { top: 0 },
          grid: { left: 60, right: 50, top: 32, bottom: 24 },
          xAxis: { type: "category" },
          yAxis: [
            axisMoney,
            {
              type: "value",
              min: 0,
              max: 1,
              axisLabel: { formatter: "$fmt:percent" },
              splitLine: { show: false },
            },
          ],
          series: [
            {
              type: "bar",
              stack: "flow",
              name: "Spent",
              encode: { x: "start", y: "spent" },
              color: "#ef5350",
            },
            {
              type: "bar",
              stack: "flow",
              name: "Invested",
              encode: { x: "start", y: "invested" },
              color: "#2196f3",
            },
            {
              type: "bar",
              stack: "flow",
              name: "Unspent",
              encode: { x: "start", y: "unspent" },
              color: "#66bb6a",
            },
            {
              type: "line",
              name: "Expense rate",
              yAxisIndex: 1,
              encode: { x: "start", y: "expense_rate" },
              color: "#ffca28",
            },
          ],
        },
      },
    },
  },
  {
    key: "spending",
    section: "cashflow",
    grid: { x: 0, y: 4, w: 12, h: 5 },
    definition: {
      title: "Spending",
      follows: { range: "focus" },
      query: {
        params: { prefix: "Expenses" },
        sql: `WITH lvl AS (SELECT len(string_split($prefix, ':')) + 1 AS d),
          v AS (
            SELECT * FROM valued_postings($currency)
            WHERE list_contains(roles, 'expense') AND date BETWEEN $from AND $to
              AND (account = $prefix OR starts_with(account, $prefix || ':'))
          )
          SELECT array_to_string(string_split(account, ':')[1:(SELECT d FROM lvl)], ':') AS account,
                 coalesce(string_split(account, ':')[(SELECT d FROM lvl)], '(direct)') AS leaf,
                 round(sum(value), 0) AS amount,
                 bool_or(len(string_split(account, ':')) > (SELECT d FROM lvl)) AS has_children
          FROM v GROUP BY 1, 2 ORDER BY amount DESC`,
      },
      interactions: { drilldown: { param: "prefix", from: "account", when: "has_children" } },
      view: {
        // The pie on the left; on the right the same rows as bars, largest first,
        // in the same colours (`colorBy: "data"` follows the pie's palette order).
        echarts: {
          tooltip: { trigger: "item", valueFormatter: "$fmt:money" },
          grid: { left: "52%", right: 120, top: 16, bottom: 16, containLabel: true },
          xAxis: { type: "value", show: false },
          yAxis: {
            type: "category",
            inverse: true,
            axisTick: { show: false },
            axisLine: { show: false },
          },
          series: [
            {
              type: "pie",
              center: ["26%", "50%"],
              radius: ["30%", "60%"],
              encode: { itemName: "account", value: "amount" },
              label: { formatter: "{@leaf}\n{d}%" },
            },
            {
              type: "bar",
              colorBy: "data",
              barMaxWidth: 28,
              encode: { y: "leaf", x: "amount" },
              label: { show: true, position: "right", formatter: "$fmt:money" },
            },
          ],
        },
      },
    },
  },
  {
    key: "rates",
    section: "rates",
    grid: { x: 0, y: 0, w: 4, h: 4 },
    definition: {
      title: "{{repeat}} in {{last.currency}}",
      windowChoices: ["inherit", "1W", "1M", "1Y", "ytd", "5Y"],
      query: {
        // One chart per commodity (ADR 0018): the rows of all commodities but the
        // main currency, split into one tile each by `repeat`.
        sql: `SELECT strftime(date, '%Y-%m-%d') AS date, commodity, currency, rate
          FROM rate
          WHERE currency = $currency AND commodity <> $currency AND date BETWEEN $from AND $to
          ORDER BY commodity, date`,
      },
      view: {
        repeat: { column: "commodity" },
        echarts: {
          tooltip: { trigger: "axis" },
          grid: { left: 60, right: 16, top: 16, bottom: 56 },
          xAxis: { type: "time" },
          yAxis: { type: "value", scale: true },
          dataZoom: [{ type: "inside" }, { type: "slider", height: 18, bottom: 8 }],
          series: [{ type: "line", showSymbol: false, encode: { x: "date", y: "rate" } }],
        },
      },
    },
  },
];
