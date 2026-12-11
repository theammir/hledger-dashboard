// ADR 0027: the assistant's model, reached through the author's Anthropic seat
// with `jcode run` instead of an OpenAI-compatible API. `jcode run` has no tool
// calling of its own that we can hand our tools to, so each round sends the whole
// conversation as text and asks for a tool call back as text. The
// assistant's loop in server/src/app/assist.ts runs unchanged on top of it.
//
// It runs in a scratch directory outside the repository, so the model sees what the
// dashboard's model sees and not the source (the same reason as
// .agents/skills/ai-trace/review.sh).
import { execFile } from "node:child_process";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { UnavailableError } from "../src/domain/errors.ts";
import type { ChatMessage, Completion, Inference, ToolSpec } from "../src/ports/inference.ts";

const run = promisify(execFile);

// The tool's arguments are sent on their own, not wrapped in an envelope: in a
// first run Haiku closed the extra nesting of {"tool_calls": [{"arguments": …}]}
// wrongly in 4 of 14 replies, which the API's tool calls never ask of it.
const FORMAT = `You are the model behind a dashboard assistant, called through a plain text
interface. Do not use any tools of your own environment and do not read or write
files. Reply in one of two ways:

- To call one of the dashboard's tools: a line "CALL <tool name>", then the
  tool's arguments as one JSON object, and nothing after it.
- To answer the user in text without a tool: only the text.`;

function toolsText(tools: readonly ToolSpec[]): string {
  return tools
    .map(
      (t) =>
        `## ${t.name}\n${t.description}\nArguments (JSON schema): ${JSON.stringify(t.parameters)}`,
    )
    .join("\n\n");
}

function messageText(message: ChatMessage): string {
  switch (message.role) {
    case "system":
      return `===== SYSTEM =====\n${message.content}`;
    case "user":
      return `===== USER =====\n${message.content}`;
    case "assistant":
      return [
        "===== YOU =====",
        ...(message.content ? [message.content] : []),
        ...message.toolCalls.map((c) => `CALL ${c.name}\n${JSON.stringify(c.arguments)}`),
      ].join("\n");
    case "tool":
      return `===== TOOL RESULT =====\n${message.content}`;
  }
}

const CALL = /^CALL[ \t]+([\w-]+)[ \t]*$/m;

/** A "CALL <name>" line with JSON after it, or a text answer. */
function parseReply(text: string, round: number): Completion {
  const call = CALL.exec(text);
  if (!call) return { content: text.trim(), toolCalls: [] };
  const before = text.slice(0, call.index).trim();
  // Models sometimes put the JSON in a code fence.
  const body = text
    .slice(call.index + call[0].length)
    .trim()
    .replace(/^```(?:json)?\s*/, "")
    .replace(/\s*```$/, "");
  const base = { id: `seat-${round}`, name: call[1] ?? "" };
  let args: unknown;
  try {
    args = JSON.parse(body);
  } catch (error) {
    // Caught: recovers — arguments that are not JSON go back to the model as an
    // invalid call, as adapters/openai/inference.ts does.
    return {
      content: before || null,
      toolCalls: [
        { ...base, arguments: undefined, invalid: `not JSON: ${(error as Error).message}` },
      ],
    };
  }
  return { content: before || null, toolCalls: [{ ...base, arguments: args }] };
}

export function createSeatInference(config: { provider: string; model: string }): Inference {
  const cwd = join(tmpdir(), "hledger-dashboard-evals");
  mkdirSync(cwd, { recursive: true });
  let round = 0;
  return {
    model: `seat:${config.model}`,
    async complete({ messages, tools, signal }) {
      round += 1;
      const prompt = [
        FORMAT,
        `# The dashboard's tools\n\n${toolsText(tools)}`,
        `# The conversation so far\n\n${messages.map(messageText).join("\n\n")}`,
        "Reply now.",
      ].join("\n\n");
      const args = ["run", "--no-update", "--quiet", "--json"];
      args.push("-C", cwd, "-p", config.provider, "-m", config.model, prompt);
      let stdout: string;
      try {
        ({ stdout } = await run("jcode", args, { cwd, signal, maxBuffer: 16 * 1024 * 1024 }));
      } catch (error) {
        // Caught: translates — a failed or timed-out call is the provider being
        // unavailable, as the assistant's loop expects from any Inference.
        throw new UnavailableError(`jcode run failed: ${(error as Error).message.slice(0, 500)}`);
      }
      const result = JSON.parse(stdout) as {
        text?: string;
        usage?: {
          input_tokens?: number;
          output_tokens?: number;
          cache_read_input_tokens?: number;
          cache_creation_input_tokens?: number;
        };
      };
      const usage = result.usage ?? {};
      return {
        ...parseReply(result.text ?? "", round),
        // jcode's own instructions are part of every prompt here, so the counts are
        // higher than the same request through the API.
        usage: {
          promptTokens:
            (usage.input_tokens ?? 0) +
            (usage.cache_read_input_tokens ?? 0) +
            (usage.cache_creation_input_tokens ?? 0),
          completionTokens: usage.output_tokens ?? 0,
        },
      };
    },
  };
}
