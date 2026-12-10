// ADR 0027: runs the request set in server/evals/requests.json through the
// assistant and records, per request, the outcome, the check ids of every
// rejection, the rounds and the cost. Run by hand only (`pnpm eval`), never in
// hooks or CI: it calls a model and takes minutes.
//
// Every request runs the assistant's own loop (app/assist.ts) against the test
// journal and the presets, in memory, so runs compare with each other and no
// personal data goes to a provider. Nothing is saved: a prompt only drafts.
//
//   pnpm eval                       # Claude Haiku through the author's seat
//   pnpm eval --via assistant       # the model in AI_MODEL / AI_API_KEY / AI_BASE_URL
//   pnpm eval --only heatmap,sankey --repeat 3
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createOpenAiCompatibleInference } from "../src/adapters/openai/inference.ts";
import type { AssistResult } from "../src/app/assist.ts";
import { createUseCases } from "../src/app/use-cases.ts";
import { AppError } from "../src/domain/errors.ts";
import { setLogSink } from "../src/platform/log.ts";
import type { Inference } from "../src/ports/inference.ts";
import { createTestDeps } from "../test/support/deps.ts";
import { createSeatInference } from "./seat-inference.ts";

interface EvalRequest {
  id: string;
  feature: string;
  section: string;
  widget?: string;
  prompt: string;
  expect: string;
}

const { values } = parseArgs({
  options: {
    via: { type: "string", default: "seat" },
    model: { type: "string" },
    provider: { type: "string", default: "claude" },
    only: { type: "string" },
    repeat: { type: "string", default: "1" },
  },
});

function inference(): Inference {
  if (values.via === "seat") {
    return createSeatInference({
      provider: values.provider,
      model: values.model ?? "claude-haiku-5-5",
    });
  }
  if (values.via === "assistant") {
    const apiKey = process.env.AI_API_KEY;
    const model = values.model ?? process.env.AI_MODEL;
    if (!apiKey || !model) throw new Error("--via assistant needs AI_API_KEY and AI_MODEL");
    return createOpenAiCompatibleInference({
      baseUrl: process.env.AI_BASE_URL ?? "https://openrouter.ai/api/v1",
      apiKey,
      model,
    });
  }
  throw new Error(`--via must be seat or assistant, not ${values.via}`);
}

const set = JSON.parse(readFileSync(new URL("requests.json", import.meta.url), "utf8")) as {
  requests: EvalRequest[];
};
const only = values.only?.split(",");
const requests = set.requests.filter((r) => !only || only.includes(r.id));
const model = inference();

const dataDir = process.env.DATA_DIR ?? fileURLToPath(new URL("../.data/", import.meta.url));
const outDir = join(dataDir, "evals");
mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replaceAll(":", "-").slice(0, 19);
const out = join(
  outDir,
  `${stamp}-${values.via}-${model.model.replaceAll(/[^\w.-]+/g, "_")}.jsonl`,
);
// The assistant's log (every round's messages, ADR 0022) goes next to the results,
// not to the terminal.
setLogSink({ write: (line) => appendFileSync(out.replace(/\.jsonl$/, ".log"), line) });

const deps = { ...(await createTestDeps()), inference: model };
const { assistant } = createUseCases(deps);
if (!assistant) throw new Error("no assistant: the model was not set");
const sections = await deps.state.listSections();
const widgets = await deps.state.listWidgets();

/** The JSON of every definition the draft adds or replaces, to look for the expected feature. */
const drafted = (result: AssistResult | null) =>
  (result?.draft ?? []).flatMap((c) =>
    c.op === "add" || c.op === "replace" ? [JSON.stringify(c.definition)] : [],
  );

const totals: Record<string, number> = {};
for (let pass = 1; pass <= Number(values.repeat); pass++) {
  for (const request of requests) {
    const section = sections.find((s) => s.title === request.section);
    if (!section) throw new Error(`${request.id}: no section "${request.section}"`);
    const widget = request.widget
      ? widgets.find((w) => w.sectionId === section.id && w.definition.title === request.widget)
      : undefined;
    let result: AssistResult | null = null;
    let error: string | null = null;
    try {
      result = await assistant.ask({
        sectionId: section.id,
        widgetId: widget?.id,
        prompt: request.prompt,
        draft: [],
      });
    } catch (failure) {
      // Caught: recovers — one failed request is a result of the run, not its end.
      error = failure instanceof AppError ? `${failure.code}: ${failure.message}` : String(failure);
    }
    const [run] = await deps.state.assistRuns(1);
    const definitions = drafted(result);
    const line = {
      at: new Date().toISOString(),
      via: values.via,
      model: model.model,
      pass,
      id: request.id,
      feature: request.feature,
      outcome: run?.outcome ?? "failed",
      used: definitions.some((d) => d.includes(request.expect)),
      rejectedChecks: run?.rejectedChecks ?? {},
      rounds: run?.rounds ?? 0,
      failedProposals: run?.failedProposals ?? 0,
      promptTokens: run?.promptTokens ?? 0,
      completionTokens: run?.completionTokens ?? 0,
      cost: run?.cost ?? null,
      durationMs: run?.durationMs ?? 0,
      error,
      reply: result ? (result.outcome === "proposed" ? result.summary : result.message) : null,
      definitions,
    };
    appendFileSync(out, `${JSON.stringify(line)}\n`);
    for (const [check, count] of Object.entries(line.rejectedChecks)) {
      totals[check] = (totals[check] ?? 0) + count;
    }
    const checks = Object.entries(line.rejectedChecks).map(([c, n]) => `${c}×${n}`);
    console.log(
      [
        request.id.padEnd(20),
        line.outcome.padEnd(9),
        (line.used ? "used" : "NOT USED").padEnd(9),
        `rounds ${line.rounds}`,
        `rejected ${line.failedProposals}`,
        line.cost === null ? "" : `cost ${line.cost.toFixed(4)}`,
        checks.join(" "),
        error ?? "",
      ]
        .filter(Boolean)
        .join("  "),
    );
  }
}
console.log("\nRejections by check:");
for (const [check, count] of Object.entries(totals).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(count).padStart(3)}  ${check}`);
}
console.log(`\nWritten to ${out}`);
