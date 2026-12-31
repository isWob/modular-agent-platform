import type { ModelUsage, RuntimeMessage, RunAgentInput, RunAgentResult, ToolCall } from "./types.js";
import { ToolRegistry } from "./tools.js";

function emptyUsage(): RunAgentResult["usage"] {
  return { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 };
}

function addUsage(target: RunAgentResult["usage"], source: ModelUsage): void {
  target.inputTokens += source.inputTokens ?? 0;
  target.outputTokens += source.outputTokens ?? 0;
  target.totalTokens += source.totalTokens ?? 0;
  target.costUsd += source.costUsd ?? 0;
}

function validateToolCalls(calls: ToolCall[]): void {
  const ids = calls.map((call) => call.id);
  if (ids.some((id) => typeof id !== "string" || id.length === 0) || new Set(ids).size !== ids.length) {
    throw new Error("模型工具调用 ID 缺失或重复");
  }
  if (calls.some((call) => typeof call.name !== "string" || call.name.length === 0)) {
    throw new Error("模型工具调用名称无效");
  }
}

function result(
  messages: RuntimeMessage[],
  modelCalls: number,
  toolCalls: number,
  usage: RunAgentResult["usage"],
  status: RunAgentResult["status"],
  answer = "",
  stopReason: string = status,
): RunAgentResult {
  return { status, answer, messages, modelCalls, toolCalls, usage, stopReason };
}

export async function runAgent(input: RunAgentInput): Promise<RunAgentResult> {
  if (!input.task.trim()) throw new Error("任务内容不能为空");
  if (input.budgets.maxModelCalls < 1 || input.budgets.maxToolCalls < 0 || input.budgets.deadlineMs < 1) {
    throw new Error("运行预算必须为有效的非负数");
  }

  const registry = new ToolRegistry();
  for (const tool of input.tools) registry.register(tool);

  const messages: RuntimeMessage[] = [
    { role: "system", content: input.systemPrompt },
    { role: "user", content: input.task },
  ];
  const usage = emptyUsage();
  const startedAt = Date.now();
  const deadlineSignal = AbortSignal.timeout(input.budgets.deadlineMs);
  const signal = input.signal
    ? AbortSignal.any([input.signal, deadlineSignal])
    : deadlineSignal;
  let modelCalls = 0;
  let toolCalls = 0;

  while (true) {
    if (signal.aborted) {
      const status = input.signal?.aborted ? "cancelled" : "deadline_exceeded";
      const reason = status === "cancelled" ? "运行被取消" : "运行超过 deadline";
      return result(messages, modelCalls, toolCalls, usage, status, "", reason);
    }
    if (Date.now() - startedAt >= input.budgets.deadlineMs) {
      return result(messages, modelCalls, toolCalls, usage, "deadline_exceeded", "", "运行超过 deadline");
    }
    if (modelCalls >= input.budgets.maxModelCalls) {
      return result(messages, modelCalls, toolCalls, usage, "model_call_limit", "", "达到模型调用上限");
    }

    let reply;
    try {
      modelCalls += 1;
      reply = await input.provider.complete({
        messages: [...messages],
        tools: registry.definitions(),
        signal,
      });
    } catch (error) {
      if (signal.aborted) {
        const status = input.signal?.aborted ? "cancelled" : "deadline_exceeded";
        const reason = status === "cancelled" ? "运行被取消" : "运行超过 deadline";
        return result(messages, modelCalls, toolCalls, usage, status, "", reason);
      }
      return result(messages, modelCalls, toolCalls, usage, "failed", "",
        error instanceof Error ? error.message : "模型调用失败");
    }

    addUsage(usage, reply.usage ?? {});
    if (input.budgets.maxTokens !== undefined && usage.totalTokens > input.budgets.maxTokens) {
      return result(messages, modelCalls, toolCalls, usage, "token_budget_exceeded", "", "模型响应超过 token 预算");
    }
    if (input.budgets.maxCostUsd !== undefined && usage.costUsd > input.budgets.maxCostUsd) {
      return result(messages, modelCalls, toolCalls, usage, "cost_budget_exceeded", "", "模型响应超过费用预算");
    }

    try {
      validateToolCalls(reply.toolCalls);
    } catch (error) {
      return result(messages, modelCalls, toolCalls, usage, "failed", "",
        error instanceof Error ? error.message : "模型工具调用无效");
    }

    messages.push({ role: "assistant", content: reply.content, toolCalls: reply.toolCalls });
    if (reply.toolCalls.length === 0) {
      if (reply.content?.trim()) return result(messages, modelCalls, toolCalls, usage, "completed", reply.content.trim(), "模型完成回答");
      return result(messages, modelCalls, toolCalls, usage, "failed", "", "模型没有回答内容或工具调用");
    }

    let budgetRejected = false;
    for (const call of reply.toolCalls) {
      if (toolCalls >= input.budgets.maxToolCalls) {
        budgetRejected = true;
        messages.push({
          role: "tool",
          toolCallId: call.id,
          content: JSON.stringify({ ok: false, error: "tool_call_budget_exhausted_not_executed" }),
        });
        continue;
      }
      toolCalls += 1;
      try {
        const value = await registry.invoke(call.name, call.arguments, {
          runId: input.runId,
          tenantId: input.tenantId,
          signal,
        });
        messages.push({ role: "tool", toolCallId: call.id, content: JSON.stringify({ ok: true, result: value }) });
      } catch (error) {
        if (signal.aborted) {
          const status = input.signal?.aborted ? "cancelled" : "deadline_exceeded";
          const reason = status === "cancelled" ? "运行被取消" : "运行超过 deadline";
          return result(messages, modelCalls, toolCalls, usage, status, "", reason);
        }
        messages.push({
          role: "tool",
          toolCallId: call.id,
          content: JSON.stringify({ ok: false, error: error instanceof Error ? error.message : "工具执行失败" }),
        });
      }
    }
    if (budgetRejected) {
      return result(messages, modelCalls, toolCalls, usage, "tool_call_limit", "", "达到工具调用上限");
    }
  }
}
