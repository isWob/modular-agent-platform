export type RunStatus =
  | "queued"
  | "running"
  | "waiting_approval"
  | "retrying"
  | "completed"
  | "failed"
  | "cancelled";

export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired";
export type OperationStatus =
  | "created"
  | "awaiting_approval"
  | "executing"
  | "succeeded"
  | "failed"
  | "unknown";

export interface Tenant {
  id: string;
  name: string;
  createdAt: string;
}

export interface UserPrincipal {
  userId: string;
  tenantId: string;
  roles: string[];
}

export interface PluginRelease {
  id: string;
  pluginId: string;
  version: string;
  sdkApiVersion: string;
  imageDigest: string;
  signature: string;
  publishedAt: string;
}

export interface PluginSelection {
  pluginReleaseId: string;
  enabled: boolean;
  config: Record<string, unknown>;
}

export interface Preset {
  id: string;
  tenantId: string;
  name: string;
  systemPrompt: string;
  plugins: PluginSelection[];
  modelId: string;
  budgets: RunBudgets;
  revision: number;
}

export interface Session {
  id: string;
  tenantId: string;
  userId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface RunBudgets {
  maxModelCalls: number;
  maxToolCalls: number;
  maxTokens?: number;
  maxCostUsd?: number;
  deadlineAt: string;
}

export interface Run {
  id: string;
  tenantId: string;
  userId: string;
  sessionId: string;
  presetId: string;
  presetRevision: number;
  status: RunStatus;
  stateVersion: number;
  input: string;
  answer?: string;
  stopReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ToolOperation {
  id: string;
  runId: string;
  toolCallId: string;
  pluginReleaseId: string;
  toolName: string;
  argumentsHash: string;
  status: OperationStatus;
  result?: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface Approval {
  id: string;
  tenantId: string;
  runId: string;
  operationId: string;
  status: ApprovalStatus;
  requestedBy: string;
  decidedBy?: string;
  decisionNote?: string;
  expiresAt: string;
  createdAt: string;
  decidedAt?: string;
}

export interface Checkpoint<TState = unknown> {
  runId: string;
  stateVersion: number;
  presetRevision: number;
  state: TState;
  savedAt: string;
}

export interface RunEventBase {
  id: string;
  runId: string;
  tenantId: string;
  sequence: number;
  occurredAt: string;
}

export type RunEvent =
  | (RunEventBase & { type: "run.status_changed"; from: RunStatus; to: RunStatus })
  | (RunEventBase & { type: "model.requested"; modelId: string; callNumber: number })
  | (RunEventBase & { type: "model.completed"; modelId: string; durationMs: number; inputTokens?: number; outputTokens?: number })
  | (RunEventBase & { type: "tool.requested"; toolCallId: string; toolName: string; operationId: string })
  | (RunEventBase & { type: "tool.completed"; toolCallId: string; operationId: string; ok: boolean; durationMs: number })
  | (RunEventBase & { type: "approval.requested"; approvalId: string; operationId: string })
  | (RunEventBase & { type: "approval.decided"; approvalId: string; decision: "approved" | "rejected"; decidedBy: string })
  | (RunEventBase & { type: "checkpoint.saved"; stateVersion: number })
  | (RunEventBase & { type: "run.finished"; status: "completed" | "failed" | "cancelled"; stopReason: string });

export class InvalidRunTransitionError extends Error {
  constructor(readonly from: RunStatus, readonly to: RunStatus) {
    super(`Run 状态不能从 ${from} 转换为 ${to}`);
    this.name = "InvalidRunTransitionError";
  }
}

const allowedTransitions: Record<RunStatus, ReadonlySet<RunStatus>> = {
  queued: new Set(["running", "cancelled"]),
  running: new Set(["waiting_approval", "retrying", "completed", "failed", "cancelled"]),
  waiting_approval: new Set(["running", "failed", "cancelled"]),
  retrying: new Set(["running", "failed", "cancelled"]),
  completed: new Set(),
  failed: new Set(),
  cancelled: new Set(),
};

export function canTransitionRun(from: RunStatus, to: RunStatus): boolean {
  return allowedTransitions[from].has(to);
}

export function transitionRun(run: Run, to: RunStatus, now = new Date()): Run {
  if (!canTransitionRun(run.status, to)) {
    throw new InvalidRunTransitionError(run.status, to);
  }

  return {
    ...run,
    status: to,
    stateVersion: run.stateVersion + 1,
    updatedAt: now.toISOString(),
  };
}

export type HealthResponse = {
  status: "ok";
  service: string;
};
