// Replays one recorded scenario (perf/lib/record.ts) against the server. One
// iteration is one user action: the first request alone (the page asks for the
// dashboard first), then the rest in parallel, six at a time, as a browser does.
//
// Run by perf/load.ts:
//   k6 run -e BASE_URL=… -e STEP=open -e RECORDING=rec.json -e SUMMARY=out.json \
//     -e VUS=1 -e ITERATIONS=20 perf/k6/replay.js
import { check } from "k6";
import http from "k6/http";
import { Trend } from "k6/metrics";

const recording = JSON.parse(open(__ENV.RECORDING));
const requests = recording[__ENV.STEP];
const base = __ENV.BASE_URL;
/** The user action alone: without the dashboard fetch the currency step adds. */
const action = new Trend("action_duration", true);

export const options = {
  scenarios: {
    replay: {
      executor: "shared-iterations",
      vus: Number(__ENV.VUS ?? 1),
      iterations: Number(__ENV.ITERATIONS ?? 10),
      maxDuration: "30m",
    },
  },
  batchPerHost: 6,
  summaryTrendStats: ["min", "med", "avg", "p(95)", "p(99)", "max", "count"],
  // One sub-metric per request name, so every widget gets its own percentiles.
  thresholds: Object.fromEntries(
    [...new Set(requests.map((r) => r.name))].map((name) => [
      `http_req_duration{name:${name}}`,
      ["max>=0"],
    ]),
  ),
};

const params = (r) => ({
  headers: { "content-type": "application/json" },
  tags: { name: r.name },
  timeout: "120s",
});

let currency = "USD";

/** The switch saves the next currency with the version the dashboard just returned. */
function bodyOf(r, dashboard) {
  if (r.method === "PUT" && r.path === "/api/settings/main-currency") {
    const version = dashboard?.json("settings.version");
    const body = JSON.stringify({ currency, version });
    currency = currency === "USD" ? "UAH" : "USD";
    return body;
  }
  return r.body;
}

export default function () {
  let dashboard = null;
  const [first, ...rest] = requests;
  if (__ENV.STEP === "currency") {
    // The page has the dashboard already when the user switches; fetch it for the version.
    dashboard = http.get(`${base}/api/dashboard`, { tags: { name: "GET /api/dashboard" } });
  }
  const started = Date.now();
  const head = http.request(
    first.method,
    `${base}${first.path}`,
    bodyOf(first, dashboard),
    params(first),
  );
  check(head, { ok: (r) => r.status < 400 });
  if (rest.length > 0) {
    const responses = http.batch(
      rest.map((r) => [r.method, `${base}${r.path}`, bodyOf(r, dashboard), params(r)]),
    );
    for (const r of responses) check(r, { ok: (x) => x.status < 400 });
  }
  action.add(Date.now() - started);
}

export function handleSummary(data) {
  return { [__ENV.SUMMARY]: JSON.stringify(data) };
}
