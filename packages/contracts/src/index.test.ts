import { describe, expect, it } from "vitest";
import { InvalidRunTransitionError, canTransitionRun, transitionRun, type Run } from "./index.js";

const run: Run = {
  id: "run-1",
  tenantId: "tenant-1",
  userId: "user-1",
  sessionId: "session-1",
  presetId: "preset-1",
  presetRevision: 1,
  status: "queued",
  stateVersion: 0,
  input: "测试任务",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("Run state machine", () => {
  it("allows the normal execution and approval path", () => {
    expect(canTransitionRun("queued", "running")).toBe(true);
    expect(canTransitionRun("running", "waiting_approval")).toBe(true);
    expect(canTransitionRun("waiting_approval", "running")).toBe(true);
  });

  it("increments the state version on a valid transition", () => {
    const next = transitionRun(run, "running", new Date("2026-01-01T00:01:00.000Z"));

    expect(next.status).toBe("running");
    expect(next.stateVersion).toBe(1);
    expect(next.updatedAt).toBe("2026-01-01T00:01:00.000Z");
    expect(run.status).toBe("queued");
  });

  it("rejects transitions from a terminal state", () => {
    const completed = { ...run, status: "completed" as const };

    expect(() => transitionRun(completed, "running")).toThrow(InvalidRunTransitionError);
  });

  it("keeps public event data JSON serializable", () => {
    const event = {
      id: "event-1",
      runId: run.id,
      tenantId: run.tenantId,
      sequence: 1,
      occurredAt: "2026-01-01T00:00:01.000Z",
      type: "run.status_changed" as const,
      from: "queued" as const,
      to: "running" as const,
    };

    expect(JSON.parse(JSON.stringify(event))).toEqual(event);
  });
});
