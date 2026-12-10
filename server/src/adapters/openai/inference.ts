// Chat Completions over fetch (ADR 0020). Every OpenAI-compatible provider
// (OpenRouter, OpenAI, Ollama, LM Studio, vLLM) takes this request, so this is
// the only adapter; the base URL picks the provider.
import { UnavailableError } from "../../domain/errors.ts";
import type { ChatMessage, Completion, Inference, ToolCall } from "../../ports/inference.ts";

export interface InferenceConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** For tests; the global fetch otherwise. */
  fetch?: typeof fetch | undefined;
}

interface WireToolCall {
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: unknown };
}

interface WireResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: WireToolCall[];
      /** OpenRouter's name for the reasoning text. */
      reasoning?: string | null;
      /** DeepSeek's, vLLM's and LM Studio's name for it. */
      reasoning_content?: string | null;
    };
  }>;
  /** `cost` is OpenRouter's: it reports the charge in every response (ADR 0022). */
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
  error?: { message?: string };
}

function toWire(message: ChatMessage) {
  switch (message.role) {
    case "assistant":
      return {
        role: "assistant",
        content: message.content,
        ...(message.toolCalls.length > 0
          ? {
              tool_calls: message.toolCalls.map((call) => ({
                id: call.id,
                type: "function",
                function: { name: call.name, arguments: JSON.stringify(call.arguments ?? {}) },
              })),
            }
          : {}),
      };
    case "tool":
      return { role: "tool", tool_call_id: message.toolCallId, content: message.content };
    default:
      return message;
  }
}

/** Arguments arrive as a JSON string; a few providers send the object itself. */
function parseCall(call: WireToolCall, index: number): ToolCall {
  const raw = call.function?.arguments;
  const base = { id: call.id ?? `call_${index}`, name: call.function?.name ?? "" };
  if (typeof raw !== "string") return { ...base, arguments: raw ?? {} };
  if (raw.trim() === "") return { ...base, arguments: {} };
  // Caught: recovers — arguments that are not JSON go back to the model as an invalid call.
  try {
    return { ...base, arguments: JSON.parse(raw) };
  } catch (error) {
    return { ...base, arguments: undefined, invalid: `not JSON: ${(error as Error).message}` };
  }
}

export function createOpenAiCompatibleInference(config: InferenceConfig): Inference {
  const url = `${config.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const doFetch = config.fetch ?? fetch;
  return {
    model: config.model,
    async complete({ messages, tools, signal }): Promise<Completion> {
      let response: Response;
      // Caught: translates — a network failure or timeout becomes UnavailableError.
      try {
        response = await doFetch(url, {
          method: "POST",
          signal: signal ?? null,
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${config.apiKey}`,
            // OpenRouter shows this on its activity page; others ignore it.
            "x-title": "hledger dashboard",
          },
          body: JSON.stringify({
            model: config.model,
            messages: messages.map(toWire),
            tools: tools.map((tool) => ({ type: "function", function: tool })),
            tool_choice: "auto",
          }),
        });
      } catch (error) {
        const reason =
          (error as Error).name === "TimeoutError" || (error as Error).name === "AbortError"
            ? "timed out"
            : (error as Error).message;
        throw new UnavailableError(`The model provider is unreachable: ${reason}`);
      }
      const text = await response.text();
      let body: WireResponse = {};
      // Caught: recovers — a body that is not JSON is reported below with the start of the text.
      try {
        body = JSON.parse(text) as WireResponse;
      } catch {}
      if (!response.ok || body.error) {
        const detail = body.error?.message ?? text.slice(0, 300);
        throw new UnavailableError(`The model provider answered ${response.status}: ${detail}`);
      }
      const message = body.choices?.[0]?.message;
      if (!message) throw new UnavailableError("The model provider sent no message");
      return {
        content: message.content ?? null,
        reasoning: message.reasoning || message.reasoning_content || undefined,
        toolCalls: (message.tool_calls ?? []).map(parseCall),
        usage: body.usage
          ? {
              promptTokens: body.usage.prompt_tokens ?? 0,
              completionTokens: body.usage.completion_tokens ?? 0,
              ...(typeof body.usage.cost === "number" ? { cost: body.usage.cost } : {}),
            }
          : undefined,
      };
    },
  };
}
