// A chat model with tool calling, reached through an OpenAI-compatible API
// (ADR 0020). The assistant's loop in app/assist.ts is the only user.
/** A tool the model may call; `parameters` is a JSON schema. */
export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolCall {
  id: string;
  name: string;
  /** The parsed arguments; undefined when the model sent text that is not JSON. */
  arguments: unknown;
  /** Why the arguments could not be parsed, to send back to the model. */
  invalid?: string | undefined;
}

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; toolCalls: ToolCall[] }
  | { role: "tool"; toolCallId: string; content: string };

export interface Completion {
  content: string | null;
  toolCalls: ToolCall[];
  usage?: { promptTokens: number; completionTokens: number } | undefined;
}

export interface Inference {
  /** The model the requests go to, for logs and the UI. */
  readonly model: string;
  /** One round. Throws UnavailableError when the provider fails or times out. */
  complete(request: {
    messages: readonly ChatMessage[];
    tools: readonly ToolSpec[];
    signal?: AbortSignal | undefined;
  }): Promise<Completion>;
}
