# Web: test journal, commit 7ea8fd0

Measured by `perf/web.ts`: the image's page on this machine, 5 runs each, Lighthouse with its desktop preset.

## Lighthouse (page load)

| Metric            | p50      | min      | max      |
| ----------------- | -------- | -------- | -------- |
| Performance score | 100      | 100      | 100      |
| FCP               | 390 ms   | 389 ms   | 406 ms   |
| LCP               | 390 ms   | 389 ms   | 406 ms   |
| TBT               | 0 ms     | 0 ms     | 0 ms     |
| CLS               | 0.000    | 0.000    | 0.000    |
| Speed Index       | 672 ms   | 644 ms   | 724 ms   |
| TTI               | 390 ms   | 389 ms   | 406 ms   |
| Bytes loaded      | 1340 KiB | 1340 KiB | 1340 KiB |

## web-vitals (load, then range, drill and currency switches)

| Metric | p50   | p95   | max   |
| ------ | ----- | ----- | ----- |
| LCP    | 32 ms | 36 ms | 36 ms |
| CLS    | 0.000 | 0.000 | 0.000 |
| INP    | 48 ms | 48 ms | 48 ms |

Slowest interaction (INP) was on: `div.cell.svelte-1ctu6qg>div.svelte-1ctu6qg.tile>div.chart.svelte-17cch6k>div>canvas`.
