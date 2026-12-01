import type { ServerEvent } from "./wsClient";

export function pendingApproval(events: ServerEvent[], now: number): ServerEvent | undefined {
  const closedIds = new Set<unknown>();
  const seenTasks = new Set<unknown>();
  for (const event of [...events].reverse()) {
    if (event.type === "approval.invalidated" || event.type === "approval.decision") {
      closedIds.add(event.approvalId);
    } else if (event.type === "task.finished") {
      seenTasks.add(event.taskId);
    } else if (event.type === "approval.requested" && !seenTasks.has(event.taskId)) {
      seenTasks.add(event.taskId);
      if (event.approvalId && !closedIds.has(event.approvalId) && Date.parse(String(event.expiresAt)) > now) {
        return event;
      }
    }
  }
}
