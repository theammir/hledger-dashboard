# Web: 10y journal, commit 7ea8fd0

Measured by `perf/web.ts`: the image's page on this machine, 5 runs each, Lighthouse with its desktop preset.

## Lighthouse (page load)

| Metric            | p50      | min      | max      |
| ----------------- | -------- | -------- | -------- |
| Performance score | 100      | 100      | 100      |
| FCP               | 457 ms   | 438 ms   | 473 ms   |
| LCP               | 457 ms   | 438 ms   | 473 ms   |
| TBT               | 30 ms    | 27 ms    | 39 ms    |
| CLS               | 0.000    | 0.000    | 0.000    |
| Speed Index       | 860 ms   | 790 ms   | 874 ms   |
| TTI               | 1950 ms  | 1901 ms  | 1983 ms  |
| Bytes loaded      | 1608 KiB | 1608 KiB | 1608 KiB |

## web-vitals (load, then range, drill and currency switches)

| Metric | p50   | p95   | max   |
| ------ | ----- | ----- | ----- |
| LCP    | 60 ms | 64 ms | 64 ms |
| CLS    | 0.000 | 0.000 | 0.000 |
| INP    | 64 ms | 64 ms | 64 ms |

Slowest interaction (INP) was on: `div.cell.svelte-1ctu6qg>div.svelte-1ctu6qg.tile>div.chart.svelte-17cch6k>div>canvas`.
