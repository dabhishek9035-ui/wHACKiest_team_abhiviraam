import { useEffect, useState } from "react";

const AGENT_URL = import.meta.env.VITE_AGENT_URL || "http://127.0.0.1:7777";

export default function Dashboard() {
  const [snap, setSnap] = useState(null);
  const [status, setStatus] = useState("connecting");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setStatus("connecting");
    const es = new EventSource(`${AGENT_URL}/metrics/stream`);
    es.onmessage = (e) => {
      try { setSnap(JSON.parse(e.data)); setStatus("live"); } catch { /* ignore bad frame */ }
    };
    es.onerror = () => setStatus("offline");
    return () => es.close();
  }, [attempt]);

  const s = snap;
  const errs = s ? s.totalErrors > 0 : false;
  return (
    <section className="dash-section" id="dashboard">
      <div className="wrap">
        <div className="dash-head">
          <img className="px" src="assets/pengu_idle.gif" alt="" width="48" height="48" />
          <div>
            <h2 className="pixel">Observability Dashboard</h2>
            <p>Live metrics from your local Pengu agent.</p>
          </div>
          <span className={`dash-status ${status}`}>{status === "live" ? "● live" : status === "offline" ? "● offline" : "● connecting"}</span>
        </div>

        {status === "offline" && (
          <div className="dash-banner">
            Can't reach the Pengu agent at <code>{AGENT_URL}</code>. Start it with <code>node services/agent/dist/main.js</code>.{" "}
            <button className="toggle" type="button" onClick={() => setAttempt((n) => n + 1)}>Retry</button>
          </div>
        )}

        <div className="dash-grid">
          <div className="card">
            <h3>Request Traffic</h3>
            <div className="dash-val">{s ? s.requestsPerMinute : "–"} <small>/min</small></div>
            <div className="dash-sub">{s ? `${s.totalRequests} total · ${s.inFlightRequests} in flight` : "waiting for data"}</div>
          </div>
          <div className="card">
            <h3>Error Rate</h3>
            <div className="dash-val" style={errs ? { color: "var(--vermilion)" } : undefined}>{s ? `${(s.errorRate * 100).toFixed(1)}%` : "–"}</div>
            <div className="dash-sub">{s ? `${s.totalErrors} total · ${s.errorsLastMinute} last min` : "waiting for data"}</div>
          </div>
          <div className="card">
            <h3>Latency</h3>
            <div className="dash-val">{s ? s.avgLatencyMs : "–"} <small>ms avg</small></div>
            <div className="dash-sub">{s ? `P95 ${s.p95LatencyMs} ms` : "waiting for data"}</div>
          </div>
          <div className="card">
            <h3>Active Users</h3>
            <div className="dash-val">{s ? s.activeUsers : "–"}</div>
            <div className="dash-sub">{s ? `connected devices · up ${s.uptimeSec}s` : "waiting for data"}</div>
          </div>
        </div>

        <div className="card dash-log">
          <h3>Recent Requests</h3>
          {s && s.recentRequests.length ? (
            <table className="dash-table">
              <thead><tr><th>Time</th><th>Action</th><th>Status</th><th>Latency</th><th>Detail</th></tr></thead>
              <tbody>
                {s.recentRequests.map((r) => (
                  <tr key={r.id}>
                    <td>{new Date(r.timestamp).toLocaleTimeString()}</td>
                    <td>{r.action}</td>
                    <td><span className={`dash-pill ${r.ok ? "ok" : "err"}`}>{r.ok ? "ok" : "error"}</span></td>
                    <td>{r.latencyMs} ms</td>
                    <td>{r.detail ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="dash-sub">No requests recorded yet — real activity will appear here as Pengu handles requests.</p>
          )}
        </div>
      </div>
    </section>
  );
}
