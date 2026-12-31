import { describe, expect, it } from "vitest";
import { runAgent } from "./agent.js";
import type { ModelProvider, RuntimeMessage, ToolCall } from "./types.js";

class FakeModel implements ModelProvider {
  readonly requests: RuntimeMessage[][] = [];
  private turn = 0;

  async complete(input: { messages: RuntimeMessage[] }): Promise<{ content: string | null; toolCalls: ToolCall[]; usage: { totalTokens: number } }> {
    this.requests.push(input.messages);
    this.turn += 1;
    if (this.turn === 1) {
      return {
        content: null,
        toolCalls: [{ id: "call-1", name: "add_numbers", arguments: { left: 3, right: 4 } }],
        usage: { totalTokens: 8 },
      };
    }
    return { content: "结果是 7", toolCalls: [], usage: { totalTokens: 5 } };
  }
}

const budgets = {
  maxModelCalls: 4,
  maxToolCalls: 4,
  maxTokens: 100,
  maxCostUsd: 1,
  deadlineMs: 5_000,
};

describe("Agent Runtime", () => {
  it("executes a tool, correlates its result, and continues to an answer", async () => {
    const model = new FakeModel();
    const run = await runAgent({
      runId: "run-1",
      tenantId: "tenant-1",
      task: "计算 3 + 4",
      systemPrompt: "使用工具完成计算。",
      provider: model,
      budgets,
      tools: [{
        name: "add_numbers",
        description: "相加两个数",
        inputSchema: {
          type: "object",
          properties: { left: { type: "number" }, right: { type: "number" } },
          required: ["left", "right"],
          additionalProperties: false,
        },
        execute: ({ left, right }: { left: number; right: number }) => left + right,
      }],
    });

    expect(run.status).toBe("completed");
    expect(run.answer).toBe("结果是 7");
    expect(run.modelCalls).toBe(2);
    expect(run.toolCalls).toBe(1);
    expect(run.messages).toContainEqual({ role: "tool", toolCallId: "call-1", content: JSON.stringify({ ok: true, result: 7 }) });
    expect(model.requests[1]).toContainEqual(expect.objectContaining({ role: "tool", toolCallId: "call-1" }));
  });

  it("returns a tool error to the model when schema validation fails", async () => {
    const model = new FakeModel();
    model.complete = async () => ({
      content: null,
      toolCalls: [{ id: "call-1", name: "add_numbers", arguments: { left: "3", right: 4 } }],
      usage: { totalTokens: 8 },
    });
    const run = await runAgent({
      runId: "run-2",
      tenantId: "tenant-1",
      task: "测试错误参数",
      systemPrompt: "",
      provider: model,
      budgets,
      tools: [{
        name: "add_numbers",
        description: "相加两个数",
        inputSchema: { type: "object", properties: { left: { type: "number" }, right: { type: "number" } }, required: ["left", "right"], additionalProperties: false },
        execute: () => 7,
      }],
    });

    expect(run.status).toBe("model_call_limit");
    expect(run.messages.some((message) => message.role === "tool" && message.content.includes("工具参数无效"))).toBe(true);
  });

  it("stops after the configured model-call budget is exhausted", async () => {
    const model = new FakeModel();
    const run = await runAgent({
      runId: "run-3",
      tenantId: "tenant-1",
      task: "任务",
      systemPrompt: "",
      provider: model,
      tools: [],
      budgets: { ...budgets, maxModelCalls: 1 },
    });

    expect(run.modelCalls).toBe(1);
    expect(run.status).toBe("model_call_limit");
  });

  it("does not execute calls beyond the remaining tool budget and returns a result for each call", async () => {
    const model = new FakeModel();
    model.complete = async () => ({
      content: null,
      toolCalls: [
        { id: "call-1", name: "safe_tool", arguments: {} },
        { id: "call-2", name: "safe_tool", arguments: {} },
      ],
      usage: { totalTokens: 8 },
    });
    let executions = 0;
    const run = await runAgent({
      runId: "run-batch-budget",
      tenantId: "tenant-1",
      task: "运行两个工具",
      systemPrompt: "",
      provider: model,
      budgets: { ...budgets, maxModelCalls: 2, maxToolCalls: 1 },
      tools: [{
        name: "safe_tool",
        description: "测试工具",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        execute: () => { executions += 1; return "ok"; },
      }],
    });

    expect(run.status).toBe("tool_call_limit");
    expect(executions).toBe(1);
    expect(run.messages.filter((message) => message.role === "tool").map((message) => message.role === "tool" ? message.toolCallId : "")).toEqual(["call-1", "call-2"]);
    expect(run.messages.at(-1)).toMatchObject({ role: "tool", toolCallId: "call-2" });
    expect(run.messages.at(-1)?.role === "tool" && run.messages.at(-1)?.content).toContain("tool_call_budget_exhausted_not_executed");
  });

  it("does not execute tools when the tool-call budget is zero", async () => {
    const model = new FakeModel();
    let executions = 0;
    const run = await runAgent({
      runId: "run-zero-tool-budget",
      tenantId: "tenant-1",
      task: "运行工具",
      systemPrompt: "",
      provider: model,
      budgets: { ...budgets, maxToolCalls: 0 },
      tools: [{
        name: "add_numbers",
        description: "相加两个数",
        inputSchema: { type: "object", properties: { left: { type: "number" }, right: { type: "number" } }, required: ["left", "right"], additionalProperties: false },
        execute: () => { executions += 1; return 7; },
      }],
    });

    expect(run.status).toBe("tool_call_limit");
    expect(run.toolCalls).toBe(0);
    expect(executions).toBe(0);
    expect(run.messages.at(-1)).toMatchObject({ role: "tool", toolCallId: "call-1" });
  });

  it("rejects duplicate tool call IDs before dispatch", async () => {
    const model = new FakeModel();
    model.complete = async () => ({
      content: null,
      toolCalls: [
        { id: "same-id", name: "safe_tool", arguments: {} },
        { id: "same-id", name: "safe_tool", arguments: {} },
      ],
      usage: { totalTokens: 8 },
    });
    const run = await runAgent({
      runId: "run-duplicate-id",
      tenantId: "tenant-1",
      task: "检查工具调用",
      systemPrompt: "",
      provider: model,
      budgets,
      tools: [{
        name: "safe_tool",
        description: "测试工具",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        execute: () => "ok",
      }],
    });

    expect(run.status).toBe("failed");
    expect(run.toolCalls).toBe(0);
    expect(run.stopReason).toContain("缺失或重复");
  });

  it("returns a bounded failed result when the provider throws", async () => {
    const model = new FakeModel();
    model.complete = async () => { throw new Error("provider unavailable"); };
    const run = await runAgent({
      runId: "run-4",
      tenantId: "tenant-1",
      task: "任务",
      systemPrompt: "",
      provider: model,
      tools: [],
      budgets,
    });

    expect(run.status).toBe("failed");
    expect(run.stopReason).toBe("provider unavailable");
  });

  it("aborts a model request at the run deadline", async () => {
    const model: ModelProvider = {
      complete: ({ signal }) => new Promise((_, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      }),
    };
    const run = await runAgent({
      runId: "run-5",
      tenantId: "tenant-1",
      task: "任务",
      systemPrompt: "",
      provider: model,
      tools: [],
      budgets: { ...budgets, deadlineMs: 10 },
    });

    expect(run.status).toBe("deadline_exceeded");
  });
});
