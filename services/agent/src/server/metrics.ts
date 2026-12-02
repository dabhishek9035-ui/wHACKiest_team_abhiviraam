/**
 * purpose: Real in-process request metrics (rpm, errors, avg/P95 latency, active clients) and the standalone live dashboard page.
 * Every number comes from requests the agent actually handled; nothing is seeded or simulated.
 */

import type { MetricRequestEntry, MetricsSnapshot } from "@pengu/contracts";

const WINDOW_MS = 60_000;
const MAX_LATENCIES = 500;
const MAX_RECENT = 50;

export class MetricsCollector {
  private readonly startedAtMs: number;
  private nextId = 1;
  private totalRequests = 0;
  private totalErrors = 0;
  private windowEvents: Array<{ at: number; ok: boolean }> = [];
  private latencies: number[] = [];
  private recentRequests: MetricRequestEntry[] = [];
  private activeUsers = 0;
  private inFlightRequests = 0;
  private readonly listeners = new Set<(snapshot: MetricsSnapshot) => void>();

  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
    this.startedAtMs = now();
  }

  recordRequest(input: { action: string; latencyMs: number; ok: boolean; detail?: string }): void {
    const at = this.now();
    this.totalRequests++;
    if (!input.ok) this.totalErrors++;
    this.windowEvents.push({ at, ok: input.ok });
    this.latencies.push(input.latencyMs);
    if (this.latencies.length > MAX_LATENCIES) this.latencies.shift();
    this.recentRequests.unshift({
      id: this.nextId++,
      timestamp: new Date(at).toISOString(),
      action: input.action,
      latencyMs: input.latencyMs,
      ok: input.ok,
      detail: input.detail,
    });
    if (this.recentRequests.length > MAX_RECENT) this.recentRequests.length = MAX_RECENT;
    this.notify();
  }

  setActiveUsers(count: number): void {
    if (count === this.activeUsers) return;
    this.activeUsers = count;
    this.notify();
  }

  setInFlight(count: number): void {
    if (count === this.inFlightRequests) return;
    this.inFlightRequests = count;
    this.notify();
  }

  snapshot(): MetricsSnapshot {
    const now = this.now();
    this.windowEvents = this.windowEvents.filter((e) => now - e.at < WINDOW_MS);
    const sorted = [...this.latencies].sort((a, b) => a - b);
    const sum = sorted.reduce((a, b) => a + b, 0);
    const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)]! : 0;
    return {
      startedAt: new Date(this.startedAtMs).toISOString(),
      uptimeSec: Math.floor((now - this.startedAtMs) / 1000),
      requestsPerMinute: this.windowEvents.length,
      totalRequests: this.totalRequests,
      totalErrors: this.totalErrors,
      errorsLastMinute: this.windowEvents.filter((e) => !e.ok).length,
      errorRate: this.totalRequests ? this.totalErrors / this.totalRequests : 0,
      avgLatencyMs: sorted.length ? Math.round((sum / sorted.length) * 10) / 10 : 0,
      p95LatencyMs: p95,
      activeUsers: this.activeUsers,
      inFlightRequests: this.inFlightRequests,
      recentRequests: [...this.recentRequests],
    };
  }

  subscribe(listener: (snapshot: MetricsSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    if (!this.listeners.size) return;
    const snap = this.snapshot();
    for (const l of this.listeners) l(snap);
  }
}

export function renderDashboardHtml(): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pengu Observability</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Silkscreen&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
:root{--bg:#141a26;--bg-2:#1b2232;--card:#1f2738;--line:rgba(255,255,255,.09);--text:#e8eef8;--muted:#a9b6c9;--scarf:#2f8cff;--scarf-deep:#1a6fe0;--beak:#ffa62b;--ok:#9be6a8;--err:#f47a68;--radius:14px;--t-body:0.9375rem;--t-sm:0.8125rem;--t-kpi:2.25rem}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(ellipse 80% 42% at 50% -8%,rgba(47,140,255,.16),transparent 70%),var(--bg);color:var(--text);font:400 var(--t-body)/1.6 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased;min-height:100vh}
.pixel{font-family:Silkscreen,ui-monospace,monospace;letter-spacing:.02em}
:focus-visible{outline:3px solid var(--beak);outline-offset:3px}
.wrap{max-width:1120px;margin:0 auto;padding:20px 24px 48px}
header{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px;padding-bottom:18px;border-bottom:1px solid var(--line);margin-bottom:24px}
.brand{display:flex;align-items:center;gap:12px}
.brand svg{width:34px;height:34px;flex:none;image-rendering:pixelated}
h1{margin:0;font-size:1.35rem;font-weight:400;line-height:1.2}
h1 span{color:var(--scarf)}
.meta{display:flex;gap:18px;align-items:center;font-size:var(--t-sm);color:var(--muted)}
.state-ok{color:var(--ok);font-weight:600}.state-err{color:var(--err);font-weight:600}
.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin-bottom:28px}
.kpi{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:18px 20px;box-shadow:0 4px 0 rgba(0,0,0,.18)}
.kpi h2{margin:0 0 8px;font-size:var(--t-sm);font-weight:600;color:var(--muted)}
.kpi-val{font-size:var(--t-kpi);font-weight:700;letter-spacing:-0.03em;line-height:1.1;color:var(--text)}
.kpi-sub{margin-top:8px;font-size:var(--t-sm);color:var(--muted)}
.section{margin-bottom:28px}
.section-head{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:12px}
.section-head h2{margin:0;font-size:var(--t-body);font-weight:600}
.controls{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.seg{display:inline-flex;background:var(--bg-2);border:1px solid var(--line);border-radius:10px;padding:3px}
.seg label{cursor:pointer;padding:5px 12px;border-radius:7px;font-size:var(--t-sm);color:var(--muted);transition:background-color 160ms cubic-bezier(.22,1,.36,1),color 160ms cubic-bezier(.22,1,.36,1)}
.seg input{position:absolute;opacity:0;pointer-events:none}
.seg label:has(input:checked){background:var(--scarf);color:#fff;font-weight:600;box-shadow:0 2px 0 var(--scarf-deep)}
.search{background:var(--bg-2);border:1px solid var(--line);border-radius:10px;padding:7px 12px;color:var(--text);font:inherit;font-size:var(--t-sm);min-width:200px;transition:border-color 160ms cubic-bezier(.22,1,.36,1)}
.search::placeholder{color:var(--muted)}
.search:focus{outline:none;border-color:var(--scarf)}
.chart-box{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:16px 18px}
svg#chart{width:100%;height:96px;display:block}
.table-wrap{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:var(--t-body)}
th,td{text-align:left;padding:11px 16px;border-bottom:1px solid var(--line);white-space:nowrap}
th{font-size:var(--t-sm);font-weight:600;color:var(--muted);background:var(--bg-2)}
tbody tr:last-child td{border-bottom:0}
tbody tr:hover{background:rgba(47,140,255,.06)}
td.detail{white-space:normal;color:var(--muted);max-width:360px}
.empty{padding:26px 16px;text-align:center;color:var(--muted);font-size:var(--t-sm)}
@media (max-width:860px){.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:520px){.kpis{grid-template-columns:1fr}.wrap{padding:16px 14px 32px}}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
</style></head><body>
<div class="wrap">
<header>
  <div class="brand">
    <svg viewBox="0 0 16 16" aria-hidden="true" shape-rendering="crispEdges">
      <rect x="4" y="2" width="8" height="12" fill="#233044"/>
      <rect x="3" y="4" width="10" height="8" fill="#233044"/>
      <rect x="5" y="4" width="6" height="8" fill="#e8eef8"/>
      <rect x="6" y="5" width="1" height="1" fill="#141a26"/>
      <rect x="9" y="5" width="1" height="1" fill="#141a26"/>
      <rect x="7" y="6" width="2" height="1" fill="#ffa62b"/>
      <rect x="4" y="8" width="8" height="2" fill="#2f8cff"/>
      <rect x="9" y="10" width="2" height="2" fill="#2f8cff"/>
      <rect x="5" y="14" width="2" height="1" fill="#ffa62b"/>
      <rect x="9" y="14" width="2" height="1" fill="#ffa62b"/>
    </svg>
    <h1 class="pixel">Pengu <span>Observability</span></h1>
  </div>
  <div class="meta"><span id="conn" class="state-err">Connecting</span><span>Uptime <strong id="uptime">0s</strong></span></div>
</header>
<section class="kpis" aria-label="Key metrics">
  <div class="kpi"><h2>Request traffic</h2><div class="kpi-val" id="rpm">0</div><div class="kpi-sub"><span id="total">0</span> total requests · per minute</div></div>
  <div class="kpi"><h2>Error monitoring</h2><div class="kpi-val" id="errors">0</div><div class="kpi-sub"><span id="rate">0.0%</span> error rate · <span id="errmin">0</span> in last minute</div></div>
  <div class="kpi"><h2>Latency</h2><div class="kpi-val"><span id="avg">0</span> ms</div><div class="kpi-sub">Average · P95 <span id="p95">0</span> ms</div></div>
  <div class="kpi"><h2>Active users</h2><div class="kpi-val" id="active">0</div><div class="kpi-sub"><span id="inflight">0</span> in-flight requests</div></div>
</section>
<section class="section">
  <div class="section-head"><h2>Recent request latency</h2><span class="meta">Mint = OK, vermilion = error (hover bars for detail)</span></div>
  <div class="chart-box"><svg id="chart" viewBox="0 0 600 96" preserveAspectRatio="none" role="img" aria-label="Latency bar chart"></svg></div>
</section>
<section class="section">
  <div class="section-head">
    <h2>Live activity log</h2>
    <div class="controls">
      <div class="seg" role="radiogroup" aria-label="Filter requests">
        <label><input type="radio" name="flt" value="all" checked>All</label>
        <label><input type="radio" name="flt" value="err">Errors only</label>
      </div>
      <input id="q" class="search" type="search" placeholder="Filter by action or detail" aria-label="Filter by action or detail">
    </div>
  </div>
  <div class="table-wrap">
    <table><thead><tr><th>Time</th><th>Action</th><th>Status</th><th>Latency</th><th>Detail</th></tr></thead><tbody id="log"></tbody></table>
    <div id="empty" class="empty">Waiting for application activity. Trigger an action in Pengu to see live metrics.</div>
  </div>
</section>
</div>
<script>
const $=id=>document.getElementById(id);
let latest=null;
function cell(tr,text,cls){const td=document.createElement("td");td.textContent=text;if(cls)td.className=cls;tr.appendChild(td)}
function render(s){
  latest=s;
  $("rpm").textContent=s.requestsPerMinute;$("total").textContent=s.totalRequests;
  $("errors").textContent=s.totalErrors;$("rate").textContent=(s.errorRate*100).toFixed(1)+"%";$("errmin").textContent=s.errorsLastMinute;
  $("avg").textContent=s.avgLatencyMs;$("p95").textContent=s.p95LatencyMs;
  $("active").textContent=s.activeUsers;$("inflight").textContent=s.inFlightRequests;$("uptime").textContent=s.uptimeSec+"s";
  const rows=s.recentRequests;
  const max=Math.max(1,...rows.map(r=>r.latencyMs));
  const svg=$("chart");svg.replaceChildren();
  const w=600/Math.max(rows.length,1);
  rows.slice().reverse().forEach((r,i)=>{
    const h=Math.max(3,(r.latencyMs/max)*88);
    const rect=document.createElementNS("http://www.w3.org/2000/svg","rect");
    rect.setAttribute("x",i*w+1);rect.setAttribute("y",96-h);
    rect.setAttribute("width",Math.max(2,w-2));rect.setAttribute("height",h);
    rect.setAttribute("rx","2");rect.setAttribute("fill",r.ok?"#9be6a8":"#f47a68");
    const t=document.createElementNS("http://www.w3.org/2000/svg","title");
    t.textContent=r.action+" ("+r.latencyMs+" ms) "+(r.ok?"OK":r.detail||"Error");
    rect.appendChild(t);svg.appendChild(rect);
  });
  const onlyErr=document.querySelector('input[name="flt"]:checked')?.value==="err";
  const q=$("q").value.trim().toLowerCase();
  const filtered=rows.filter(r=>(!onlyErr||!r.ok)&&(!q||r.action.toLowerCase().includes(q)||(r.detail||"").toLowerCase().includes(q)));
  const body=$("log");body.replaceChildren();
  $("empty").style.display=filtered.length?"none":"block";
  for(const r of filtered){
    const tr=document.createElement("tr");
    cell(tr,new Date(r.timestamp).toLocaleTimeString());
    cell(tr,r.action);
    cell(tr,r.ok?"OK":"Error",r.ok?"state-ok":"state-err");
    cell(tr,r.latencyMs+" ms");
    cell(tr,r.detail||"","detail");
    body.appendChild(tr);
  }
}
for(const el of document.querySelectorAll('input[name="flt"]'))el.addEventListener("change",()=>{if(latest)render(latest)});
$("q").addEventListener("input",()=>{if(latest)render(latest)});
function setConn(live){const c=$("conn");c.textContent=live?"Streaming":"Reconnecting";c.className=live?"state-ok":"state-err"}
async function poll(){try{const r=await fetch("/metrics",{cache:"no-store"});render(await r.json());setConn(true)}catch{setConn(false)}}
let timer=0;
const es=new EventSource("/metrics/stream");
es.onmessage=e=>{clearInterval(timer);timer=0;render(JSON.parse(e.data));setConn(true)};
es.onerror=()=>{setConn(false);if(!timer)timer=setInterval(poll,2000)};
</script></body></html>`;
}
