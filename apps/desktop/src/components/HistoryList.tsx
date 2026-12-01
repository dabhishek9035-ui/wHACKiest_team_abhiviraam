import { FormattedReply } from "./FormattedReply";
import type { ServerEvent } from "../state/wsClient";
const terminal = new Set(["completed", "partial", "failed", "paused", "cancelled"]);
export function HistoryList({ events }: { events: ServerEvent[] }) {
  const tasks = new Map<string, Record<string, unknown>>();
  for (const event of events) {
    if (event.type === "task.list" && Array.isArray(event.tasks)) {
      for (const task of event.tasks) tasks.set(String(task.taskId), task);
    } else if (event.type === "task.created") {
      tasks.set(String(event.taskId), { ...event, status: "running" });
    } else if (event.type === "task.finished") {
      const id = String(event.taskId);
      tasks.set(id, { ...tasks.get(id), ...event });
    }
  }
  const history = [...tasks.values()].reverse().filter(task => terminal.has(String(task.status)));
  return <section className="history-list">{history.length ? history.map((task) => <article className="task-card" key={String(task.taskId)}><h3>{String(task.request ?? "Task")}</h3><b className={`outcome outcome-${task.status}`}>{String(task.status)}</b><FormattedReply text={String(task.summary ?? "")}/>{task.unresolved && Array.isArray(task.unresolved) && task.unresolved.some(reason => reason !== task.summary) ? <p>Unresolved: {task.unresolved.filter(reason => reason !== task.summary).join(", ")}</p> : null}</article>) : <p>Finished tasks will appear here when the agent reports their outcomes.</p>}</section>;
}
