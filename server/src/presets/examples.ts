// ADR 0029: one small, working widget per chart kind, for the assistant's
// `get_example` tool. Each draws on any journal: the queries read only the cache's
// tables, and server/test/examples.test.ts runs every example through every check.
// `parts` names the sections of ECharts' option reference the example uses; the
// tool sends their top-level keys with the example.
import type { WidgetDefinitionInput } from "../domain/widget.ts";

export interface Example {
  kind: string;
  /** One line for the guide: when to use this kind. */
  use: string;
  /** Parts of ECharts' option reference, e.g. `series-heatmap`, `calendar`. */
  parts: string[];
  definition: WidgetDefinitionInput;
}

/** Spending per expense category (the second part of the account name) in the range. */
const byCategory = `
  SELECT split_part(account, ':', 2) AS category, round(sum(value), 0) AS amount
  FROM valued_postings($currency)
  WHERE list_contains(roles, 'expense') AND date BETWEEN $from AND $to
  GROUP BY 1 HAVING sum(value) > 0 ORDER BY amount DESC`;

/** Spending per bucket ($bucket) in the range. */
const perBucket = `
  SELECT strftime(date_trunc($bucket, date), '%Y-%m-%d') AS date, round(sum(value), 0) AS spent
  FROM valued_postings($currency)
  WHERE list_contains(roles, 'expense') AND date BETWEEN $from AND $to
  GROUP BY 1 ORDER BY 1`;

/** Spending per full expense account, e.g. `Expenses:Food:Groceries`. */
const byAccount = `
  SELECT account, round(sum(value), 0) AS amount
  FROM valued_postings($currency)
  WHERE list_contains(roles, 'expense') AND date BETWEEN $from AND $to
  GROUP BY 1 HAVING sum(value) > 0`;

const money = { type: "value", axisLabel: { formatter: "$fmt:compact" } };
const tooltip = { trigger: "item", valueFormatter: "$fmt:money" };

export const EXAMPLES: readonly Example[] = [
  {
    kind: "line",
    use: "a value over time; areaStyle fills under it",
    parts: ["series-line", "xAxis", "yAxis"],
    definition: {
      title: "Spending per month",
      bucket: "month",
      query: { sql: perBucket },
      view: {
        echarts: {
          tooltip: { trigger: "axis", valueFormatter: "$fmt:money" },
          xAxis: { type: "time" },
          yAxis: money,
          series: [
            {
              type: "line",
              name: "Spent",
              encode: { x: "date", y: "spent" },
              smooth: true,
              areaStyle: { opacity: 0.2 },
            },
          ],
        },
      },
    },
  },
  {
    kind: "bar",
    use: "values per category or per period",
    parts: ["series-bar", "xAxis", "yAxis"],
    definition: {
      title: "Spending by category",
      query: { sql: byCategory },
      view: {
        echarts: {
          tooltip,
          xAxis: { type: "category", axisLabel: { rotate: 30 } },
          yAxis: money,
          series: [{ type: "bar", encode: { x: "category", y: "amount" } }],
        },
      },
    },
  },
  {
    kind: "bar-horizontal",
    use: "a ranking with long names: the names go on the y axis",
    parts: ["series-bar", "xAxis", "yAxis"],
    definition: {
      title: "Top categories",
      query: { sql: `${byCategory} LIMIT 8` },
      view: {
        echarts: {
          tooltip,
          grid: { left: 100 },
          xAxis: money,
          yAxis: { type: "category", inverse: true },
          series: [{ type: "bar", encode: { x: "amount", y: "category" } }],
        },
      },
    },
  },
  {
    kind: "bar-stacked",
    use: "parts of a total per period; rows in long format, one series per value",
    parts: ["series-bar", "xAxis", "yAxis", "legend"],
    definition: {
      title: "Spending per month by category",
      bucket: "month",
      query: {
        sql: `
          SELECT strftime(date_trunc($bucket, date), '%Y-%m-%d') AS date,
                 split_part(account, ':', 2) AS category, round(sum(value), 0) AS amount
          FROM valued_postings($currency)
          WHERE list_contains(roles, 'expense') AND date BETWEEN $from AND $to
          GROUP BY 1, 2 ORDER BY 1, 2`,
      },
      view: {
        echarts: {
          tooltip: { trigger: "axis", valueFormatter: "$fmt:money" },
          legend: { type: "scroll", top: 0 },
          grid: { top: 40 },
          xAxis: { type: "category" },
          yAxis: money,
        },
        seriesFor: {
          column: "category",
          template: { type: "bar", stack: "total", encode: { x: "date", y: "amount" } },
        },
      },
    },
  },
  {
    kind: "scatter",
    use: "single items over time or against each other, e.g. each expense",
    parts: ["series-scatter", "xAxis", "yAxis"],
    definition: {
      title: "Expenses by day",
      query: {
        sql: `
          SELECT strftime(date, '%Y-%m-%d') AS date, round(value, 0) AS amount
          FROM valued_postings($currency)
          WHERE list_contains(roles, 'expense') AND date BETWEEN $from AND $to AND value > 0`,
      },
      view: {
        echarts: {
          tooltip,
          xAxis: { type: "time" },
          yAxis: money,
          series: [{ type: "scatter", symbolSize: 6, encode: { x: "date", y: "amount" } }],
        },
      },
    },
  },
  {
    kind: "pie",
    use: "shares of a whole, few slices; one row per slice",
    parts: ["series-pie", "legend"],
    definition: {
      title: "Spending shares",
      query: { sql: byCategory },
      view: {
        echarts: {
          tooltip,
          series: [
            {
              type: "pie",
              radius: ["30%", "55%"],
              encode: { itemName: "category", value: "amount" },
              label: { formatter: "{b}\n{d}%", fontSize: 11 },
              labelLine: { length: 6, length2: 6 },
            },
          ],
        },
      },
    },
  },
  {
    kind: "heatmap",
    use: "a value over two categories, e.g. weekday by month; color shows the size",
    parts: ["series-heatmap", "xAxis", "yAxis", "visualMap-continuous"],
    definition: {
      title: "Spending by weekday and month",
      query: {
        sql: `
          WITH d AS (
            SELECT strftime(date, '%Y-%m') AS month, strftime(date, '%a') AS weekday,
                   isodow(date) AS dow, sum(value) AS amount
            FROM valued_postings($currency)
            WHERE list_contains(roles, 'expense') AND date BETWEEN $from AND $to
            GROUP BY ALL
          )
          SELECT month, weekday, round(amount, 0) AS amount,
                 round(amount / max(amount) OVER (), 3) AS share
          FROM d ORDER BY month, dow`,
      },
      view: {
        echarts: {
          tooltip: { trigger: "item", formatter: "{@weekday} {@month}: {@amount|money}" },
          grid: { bottom: 50 },
          xAxis: { type: "category" },
          yAxis: { type: "category", data: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] },
          visualMap: { min: 0, max: 1, show: false },
          series: [{ type: "heatmap", encode: { x: "month", y: "weekday", value: "share" } }],
        },
      },
    },
  },
  // FEEDBACK(task2): the first calendar example drew the whole range, two years in a
  // 3-column tile, with one-transaction days almost black; the model copied it as is.
  // See tasks/task2/ai/42-feedback-calendar-unreadable.md
  {
    kind: "calendar",
    use: "one cell per day of one month (the range's last); color and label show the size; to change month, follow the dashboard's focus",
    parts: ["series-heatmap", "calendar", "visualMap-continuous"],
    definition: {
      title: "Transactions in {{last.month}}",
      query: {
        sql: `
          WITH d AS (
            SELECT date, count(*) AS txns FROM txn
            WHERE date BETWEEN $from AND $to
              AND date_trunc('month', date) = (
                SELECT date_trunc('month', max(date)) FROM txn WHERE date BETWEEN $from AND $to)
            GROUP BY date
          )
          SELECT strftime(date, '%Y-%m-%d') AS day, strftime(date, '%Y-%m') AS month, txns,
                 round(txns / max(txns) OVER (), 3) AS share
          FROM d ORDER BY day`,
      },
      view: {
        echarts: {
          tooltip: { trigger: "item", formatter: "{@day}: {@txns} transactions" },
          calendar: {
            range: "{{last.month}}",
            orient: "vertical",
            cellSize: "auto",
            top: 36,
            bottom: 8,
            left: 28,
            right: 8,
            dayLabel: { firstDay: 1, nameMap: "en", margin: 4 },
            monthLabel: { show: false },
            yearLabel: { show: false },
            itemStyle: { color: "transparent", borderColor: "#333" },
            splitLine: { show: false },
          },
          visualMap: {
            min: 0,
            max: 1,
            show: false,
            inRange: { color: ["#1f3b6e", "#5b8ff9", "#a8c5ff"] },
          },
          series: [
            {
              type: "heatmap",
              coordinateSystem: "calendar",
              encode: { time: "day", value: "share" },
              label: { show: true, formatter: "{@txns}", color: "#eee" },
            },
          ],
        },
      },
    },
  },
  {
    kind: "sankey",
    use: "flows from sources to targets; one row per link, no cycles",
    parts: ["series-sankey"],
    definition: {
      title: "Income to spending",
      query: {
        sql: `
          WITH v AS (
            SELECT * FROM valued_postings($currency) WHERE date BETWEEN $from AND $to
          )
          SELECT split_part(account, ':', 2) AS source, 'Budget' AS target,
                 round(-sum(value), 0) AS amount
          FROM v WHERE list_contains(roles, 'income') GROUP BY 1 HAVING sum(value) < 0
          UNION ALL
          SELECT 'Budget', split_part(account, ':', 2), round(sum(value), 0)
          FROM v WHERE list_contains(roles, 'expense') GROUP BY 2 HAVING sum(value) > 0`,
      },
      view: {
        echarts: {
          tooltip,
          series: [
            {
              type: "sankey",
              encode: { source: "source", target: "target", value: "amount" },
              emphasis: { focus: "adjacency" },
            },
          ],
        },
      },
    },
  },
  {
    kind: "graph",
    use: "links between named things; needs a layout",
    parts: ["series-graph"],
    definition: {
      title: "Account tree",
      query: {
        sql: `
          SELECT parent AS source, name AS target, 1 AS value
          FROM account WHERE parent IS NOT NULL AND depth <= 2`,
      },
      view: {
        echarts: {
          series: [
            {
              type: "graph",
              layout: "circular",
              circular: { rotateLabel: true },
              // Room around the circle for the labels.
              left: "22%",
              right: "22%",
              top: "26%",
              bottom: "26%",
              label: { show: true, position: "right", fontSize: 10 },
              lineStyle: { color: "source", curveness: 0.2 },
              encode: { source: "source", target: "target", value: "value" },
            },
          ],
        },
      },
    },
  },
  {
    kind: "treemap",
    use: "nested shares; one row per leaf, its path split on ':'",
    parts: ["series-treemap"],
    definition: {
      title: "Spending tree",
      query: { sql: byAccount },
      view: {
        echarts: {
          tooltip,
          series: [
            {
              type: "treemap",
              encode: { path: "account", value: "amount" },
              leafDepth: 2,
              breadcrumb: { show: false },
            },
          ],
        },
      },
    },
  },
  {
    kind: "sunburst",
    use: "nested shares as rings; one row per leaf, its path split on ':'",
    parts: ["series-sunburst"],
    definition: {
      title: "Spending rings",
      query: { sql: byAccount },
      view: {
        echarts: {
          tooltip,
          series: [
            {
              type: "sunburst",
              radius: ["15%", "90%"],
              encode: { path: "account", value: "amount" },
              label: { minAngle: 10 },
            },
          ],
        },
      },
    },
  },
  {
    kind: "radar",
    use: "a few values on their own axes; the indicators are listed in the option",
    parts: ["series-radar", "radar"],
    definition: {
      title: "Weekday spending",
      query: {
        sql: `
          SELECT round(sum(value) FILTER (WHERE isodow(date) = 1), 0) AS mon,
                 round(sum(value) FILTER (WHERE isodow(date) = 2), 0) AS tue,
                 round(sum(value) FILTER (WHERE isodow(date) = 3), 0) AS wed,
                 round(sum(value) FILTER (WHERE isodow(date) = 4), 0) AS thu,
                 round(sum(value) FILTER (WHERE isodow(date) = 5), 0) AS fri,
                 round(sum(value) FILTER (WHERE isodow(date) = 6), 0) AS sat,
                 round(sum(value) FILTER (WHERE isodow(date) = 7), 0) AS sun
          FROM valued_postings($currency)
          WHERE list_contains(roles, 'expense') AND date BETWEEN $from AND $to`,
      },
      view: {
        echarts: {
          tooltip: { valueFormatter: "$fmt:money" },
          radar: {
            indicator: [
              { name: "Mon" },
              { name: "Tue" },
              { name: "Wed" },
              { name: "Thu" },
              { name: "Fri" },
              { name: "Sat" },
              { name: "Sun" },
            ],
          },
          series: [
            {
              type: "radar",
              areaStyle: { opacity: 0.2 },
              data: [
                {
                  name: "Spent",
                  value: [
                    "{{last.mon}}",
                    "{{last.tue}}",
                    "{{last.wed}}",
                    "{{last.thu}}",
                    "{{last.fri}}",
                    "{{last.sat}}",
                    "{{last.sun}}",
                  ],
                },
              ],
            },
          ],
        },
      },
    },
  },
  {
    kind: "gauge",
    use: "one value against a scale, e.g. a rate; the value comes from a template",
    parts: ["series-gauge"],
    definition: {
      title: "Savings rate",
      query: {
        sql: `
          SELECT round(100 * (1 - sum(value) FILTER (WHERE list_contains(roles, 'expense'))
                 / nullif(-sum(value) FILTER (WHERE list_contains(roles, 'income')), 0)), 1)
                 AS rate
          FROM valued_postings($currency) WHERE date BETWEEN $from AND $to`,
      },
      view: {
        echarts: {
          series: [
            {
              type: "gauge",
              min: 0,
              max: 100,
              progress: { show: true },
              detail: { formatter: "{value}%", fontSize: 20 },
              data: [{ name: "saved", value: "{{last.rate}}" }],
            },
          ],
        },
      },
    },
  },
  {
    kind: "funnel",
    use: "values sorted from largest to smallest, as stages",
    parts: ["series-funnel"],
    definition: {
      title: "Spending funnel",
      query: { sql: `${byCategory} LIMIT 6` },
      view: {
        echarts: {
          tooltip,
          series: [
            {
              type: "funnel",
              sort: "descending",
              encode: { itemName: "category", value: "amount" },
              label: { position: "inside" },
            },
          ],
        },
      },
    },
  },
  {
    kind: "boxplot",
    use: "the spread of values per category: min, quartiles, max computed in SQL",
    parts: ["series-boxplot", "xAxis", "yAxis"],
    definition: {
      title: "Expense sizes by category",
      query: {
        sql: `
          SELECT split_part(account, ':', 2) AS category,
                 round(min(value), 0) AS low, round(quantile_cont(value, 0.25), 0) AS q1,
                 round(median(value), 0) AS mid, round(quantile_cont(value, 0.75), 0) AS q3,
                 round(max(value), 0) AS high
          FROM valued_postings($currency)
          WHERE list_contains(roles, 'expense') AND date BETWEEN $from AND $to AND value > 0
          GROUP BY 1 ORDER BY 1`,
      },
      view: {
        echarts: {
          tooltip: { trigger: "item" },
          xAxis: { type: "category", axisLabel: { rotate: 30 } },
          yAxis: money,
          series: [
            {
              type: "boxplot",
              encode: { x: "category", y: ["low", "q1", "mid", "q3", "high"] },
              itemStyle: { color: "transparent", borderColor: "#5b8ff9" },
            },
          ],
        },
      },
    },
  },
  {
    kind: "big-number",
    use: "one figure with a label; text drawn with graphic, values from templates",
    parts: ["graphic"],
    definition: {
      title: "Spent",
      query: {
        sql: `
          SELECT round(sum(value), 0) AS spent, count(DISTINCT txn_id) AS txns
          FROM valued_postings($currency)
          WHERE list_contains(roles, 'expense') AND date BETWEEN $from AND $to`,
      },
      view: {
        echarts: {
          graphic: [
            {
              type: "text",
              left: 8,
              top: 8,
              style: {
                text: "{{last.spent|money}}",
                fill: "#eee",
                fontSize: 28,
                fontWeight: "bold",
              },
            },
            {
              type: "text",
              left: 8,
              top: 48,
              style: { text: "in {{last.txns}} transactions", fill: "#888", fontSize: 12 },
            },
          ],
        },
      },
    },
  },
];
