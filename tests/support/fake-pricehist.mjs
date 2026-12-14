#!/usr/bin/env node
// A stand-in for pricehist (ADR 0030): the only dependency the integration and E2E
// tests fake, since real price sources are on the network. It answers the two
// commands the server runs (server/src/adapters/pricehist/feed.ts) with fixed,
// made-up data: `sources`, and `fetch <source> <ticker> --start --end --output json`
// with one price per day, the same for every run.

const [command, ...args] = process.argv.slice(2);

if (command === "sources") {
  process.stdout.write(
    "alphavantage  Alpha Vantage\necb           European Central Bank\nyahoo         Yahoo! Finance\n",
  );
  process.exit(0);
}

if (command === "fetch") {
  const option = (name) => args[args.indexOf(name) + 1];
  const ticker = args[1] ?? "";
  const start = new Date(`${option("--start")}T00:00:00Z`);
  const end = new Date(`${option("--end")}T00:00:00Z`);
  // A rate that depends only on the ticker, so tests can expect it.
  const base = 10 + ([...ticker].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 40);
  const rows = [];
  for (let day = start; day <= end; day = new Date(day.getTime() + 86_400_000)) {
    rows.push({ date: day.toISOString().slice(0, 10), amount: base.toFixed(4) });
  }
  process.stdout.write(JSON.stringify(rows));
  process.exit(0);
}

process.stderr.write(`fake pricehist: unknown command ${command}\n`);
process.exit(2);
