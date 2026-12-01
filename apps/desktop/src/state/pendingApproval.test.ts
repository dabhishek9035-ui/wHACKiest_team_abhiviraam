import { describe, expect, it } from "vitest";
import { pendingApproval } from "./pendingApproval";

const now = Date.UTC(2026, 0, 1);
function request(taskId: string, approvalId: string, ttl: number) {
  return { type: "approval.requested", taskId, approvalId, expiresAt: new Date(now + ttl).toISOString() };
}

describe("approval selection on workspace reopen", () => {
  const live = request("one", "a", 1000);
  it("removes a request at its deadline even without a server event", () => {
    expect(pendingApproval([live], now)).toBe(live);
    expect(pendingApproval([live], now + 1000)).toBeUndefined();
  });
  it.each(["approval.decision", "approval.invalidated", "task.finished"])(
    "keeps a closed request out after %s and preserves other pending tasks", type => {
      const other = request("two", "b", 5000);
      expect(pendingApproval([other, live, { type, taskId: "one", approvalId: "a" }], now)).toBe(other);
    }
  );
  it("never revives a superseded preview after its replacement expires", () => {
    expect(pendingApproval([live, request("one", "replacement", 0)], now)).toBeUndefined();
  });
});
