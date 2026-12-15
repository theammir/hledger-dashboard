// Where perf/ keeps what it fetches, generates and measures. All of it is outside
// git except perf/results/, which holds the reports the audit cites.
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const PERF_ROOT = fileURLToPath(new URL(".", import.meta.url));
export const REPO_ROOT = join(PERF_ROOT, "..");
export const PRICES_DIR = join(PERF_ROOT, ".cache", "prices");
export const JOURNALS_DIR = join(PERF_ROOT, ".data", "journals");
export const RUNS_DIR = join(PERF_ROOT, ".data", "runs");
export const RESULTS_DIR = join(PERF_ROOT, "results");
