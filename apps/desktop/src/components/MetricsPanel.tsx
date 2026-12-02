import { useEffect } from "react";
import type { ServerEvent } from "../state/wsClient";

interface Entry { id: number; timestamp: string; action: string; latencyMs: number; ok: boolean; detail?: string }
interface Snapshot {
  requestsPerMinute: number; totalRequests: number; totalErrors: number; errorsLastMinute: number; errorRate: number;
  avgLatencyMs: number; p95LatencyMs: number; activeUsers: number; inFlightRequests: number; uptimeSec: number; recentRequests: Entry[];
}

// Live view of the agent's real request metrics; the same data is served at /dashboard.
export function MetricsPanel({ events, send, status }: { events: ServerEvent[]; send: (event: { type: string }) => void; status: string }) {
  useEffect(() => {
    if (status !== "connected") return;
    send({ type: "metrics.request" });
    const timer = window.setInterval(() => send({ type: "metrics.request" }), 2000);
    return () => window.clearInterval(timer);
  }, [send, status]);
  const s = events.findLast(e => e.type === "metrics.state")?.snapshot as Snapshot | undefined;
  if (!s) return <p role="status">Waiting for metrics from the local Pengu agent.</p>;
  return <section className="metrics-panel" aria-label="Observability metrics">
    <div className="metrics-grid">
      <div className="metric-card"><h4>Request traffic</h4><b>{s.requestsPerMinute}</b><small>per minute · {s.totalRequests} total</small></div>
      <div className="metric-card"><h4>Errors</h4><b>{s.totalErrors}</b><small>{(s.errorRate * 100).toFixed(1)}% rate · {s.errorsLastMinute} in last minute</small></div>
      <div className="metric-card"><h4>Latency</h4><b>{s.avgLatencyMs} ms</b><small>avg · P95 {s.p95LatencyMs} ms</small></div>
      <div className="metric-card"><h4>Active users / devices</h4><b>{s.activeUsers}</b><small>{s.inFlightRequests} in flight · up {s.uptimeSec}s</small></div>
    </div>
    <small>Browser dashboard: http://127.0.0.1:7777/dashboard</small>
    <ul className="metrics-log" aria-label="Recent requests">{s.recentRequests.slice(0, 20).map(r => <li key={r.id}>
      <span className={r.ok ? "metric-ok" : "metric-err"}>{r.ok ? "OK" : "ERR"}</span> {r.action} · {r.latencyMs} ms{r.detail ? ` · ${r.detail}` : ""}
    </li>)}</ul>
  </section>;
}
