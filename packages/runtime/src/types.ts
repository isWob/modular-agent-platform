export interface JsonSchema {
  type: "object";
  properties?: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: unknown;
}

export interface ModelUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  costUsd?: number;
}

export interface ModelReply {
  content: string | null;
  toolCalls: ToolCall[];
  usage?: ModelUsage;
}

export type RuntimeMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; toolCalls: ToolCall[] }
  | { role: "tool"; toolCallId: string; content: string };

export interface ModelProvider {
  complete(input: {
    messages: RuntimeMessage[];
    tools: Array<{ name: string; description: string; inputSchema: JsonSchema }>;
    signal?: AbortSignal | undefined;
  }): Promise<ModelReply>;
}

export interface ToolContext {
  runId: string;
  tenantId: string;
  signal?: AbortSignal | undefined;
}

export interface ToolDefinition<TArguments = unknown> {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  execute(argumentsValue: TArguments, context: ToolContext): Promise<unknown> | unknown;
}

export interface RuntimeBudgets {
  maxModelCalls: number;
  maxToolCalls: number;
  maxTokens?: number;
  maxCostUsd?: number;
  deadlineMs: number;
}

export interface RunAgentInput {
  runId: string;
  tenantId: string;
  task: string;
  systemPrompt: string;
  provider: ModelProvider;
  tools: ToolDefinition[];
  budgets: RuntimeBudgets;
  signal?: AbortSignal;
}

export interface RunAgentResult {
  status: "completed" | "failed" | "cancelled" | "model_call_limit" | "tool_call_limit" | "token_budget_exceeded" | "cost_budget_exceeded" | "deadline_exceeded";
  answer: string;
  messages: RuntimeMessage[];
  modelCalls: number;
  toolCalls: number;
  usage: Required<Pick<ModelUsage, "inputTokens" | "outputTokens" | "totalTokens" | "costUsd">>;
  stopReason: string;
}
