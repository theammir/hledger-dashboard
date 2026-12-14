// `pnpm test:all` (ADR 0030): one command that runs every test against what a
// deployment would run. It runs the unit and in-process tests with their coverage
// report (ADR 0031), builds the Docker image, then runs the integration and E2E
// suites against containers started from it. Each suite starts its own container on
// a fresh volume and a fresh journal remote, and removes them when it ends.
//
// Every step runs even if an earlier one failed, except those that need the image;
// the summary lists each step's result, and the exit code is 1 if any failed.
import { spawnSync } from "node:child_process";
import { REPO_ROOT } from "./support/paths.ts";
import { IMAGE } from "./support/server.ts";

const docker = { ...process.env, TEST_TARGET: "docker", TEST_IMAGE: IMAGE };

const steps: Array<{
  name: string;
  command: string[];
  env?: NodeJS.ProcessEnv;
  needsImage?: true;
}> = [
  { name: "unit and in-process tests, with coverage", command: ["pnpm", "test"] },
  { name: "Docker image", command: ["docker", "build", "--tag", IMAGE, "."] },
  {
    name: "integration tests against the container",
    command: ["pnpm", "--dir", "tests", "test:integration"],
    env: docker,
    needsImage: true,
  },
  {
    name: "Chromium for Playwright",
    command: ["pnpm", "--dir", "tests", "exec", "playwright", "install", "chromium"],
  },
  {
    name: "E2E tests against the container",
    command: ["pnpm", "--dir", "tests", "test:e2e"],
    env: docker,
    needsImage: true,
  },
];

const results: Array<{ name: string; result: "passed" | "failed" | "skipped"; seconds: number }> =
  [];
let imageBuilt = false;
for (const step of steps) {
  if (step.needsImage && !imageBuilt) {
    results.push({ name: step.name, result: "skipped", seconds: 0 });
    continue;
  }
  console.log(`\n▶ ${step.name}: ${step.command.join(" ")}\n`);
  const started = Date.now();
  const [command = "", ...args] = step.command;
  const run = spawnSync(command, args, {
    cwd: REPO_ROOT,
    env: step.env ?? process.env,
    stdio: "inherit",
  });
  const passed = run.status === 0;
  if (step.name === "Docker image") imageBuilt = passed;
  results.push({
    name: step.name,
    result: passed ? "passed" : "failed",
    seconds: Math.round((Date.now() - started) / 1000),
  });
}

console.log("\nSummary");
for (const r of results) {
  const mark = { passed: "✔", failed: "✖", skipped: "–" }[r.result];
  console.log(
    `  ${mark} ${r.name}: ${r.result}${r.result === "skipped" ? "" : ` (${r.seconds} s)`}`,
  );
}
process.exit(results.every((r) => r.result === "passed") ? 0 : 1);
