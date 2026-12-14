// Prints the branch coverage gaps of the last `pnpm test` (ADR 0031): the totals,
// and the files below the target, lowest first. It never fails the run: coverage is
// reported to be fixed, not gated. Reads coverage/lcov.info, which `pnpm test` writes.
import { readFileSync } from "node:fs";

const TARGET = 80;
const file = new URL("../coverage/lcov.info", import.meta.url);

interface FileCoverage {
  path: string;
  branches: { found: number; hit: number };
  lines: { found: number; hit: number };
}

function parse(lcov: string): FileCoverage[] {
  return lcov
    .split("end_of_record")
    .map((record) => {
      const value = (key: string) =>
        Number(new RegExp(`^${key}:(\\d+)$`, "m").exec(record)?.[1] ?? 0);
      return {
        path: /^SF:(.*)$/m.exec(record)?.[1] ?? "",
        branches: { found: value("BRF"), hit: value("BRH") },
        lines: { found: value("LF"), hit: value("LH") },
      };
    })
    .filter((f) => f.path !== "");
}

const percent = (hit: number, found: number) => (found === 0 ? 100 : (hit / found) * 100);
const sum = (files: FileCoverage[], key: "branches" | "lines") =>
  files.reduce((total, f) => ({ found: total.found + f[key].found, hit: total.hit + f[key].hit }), {
    found: 0,
    hit: 0,
  });

const files = parse(readFileSync(file, "utf8"));
const branches = sum(files, "branches");
const lines = sum(files, "lines");
const gaps = files
  .map((f) => ({ ...f, branch: percent(f.branches.hit, f.branches.found) }))
  .filter((f) => f.branch < TARGET)
  .sort((a, b) => a.branch - b.branch);

console.log(
  `\nCoverage of ${files.length} files: ${percent(branches.hit, branches.found).toFixed(1)}% of branches, ${percent(lines.hit, lines.found).toFixed(1)}% of lines (report: coverage/lcov.info).`,
);
if (gaps.length === 0) {
  console.log(`Every file covers at least ${TARGET}% of its branches.`);
} else {
  console.log(`To fix: files below ${TARGET}% of branches, lowest first (ADR 0031, not a gate):`);
  for (const gap of gaps) {
    console.log(
      `  ${gap.branch.toFixed(1).padStart(5)}%  ${gap.path} (${gap.branches.hit}/${gap.branches.found} branches)`,
    );
  }
}
