import test from "node:test";
import assert from "node:assert/strict";
import { MetricsCollector, renderDashboardHtml } from "../src/server/metrics.js";

test("metrics derive from recorded requests only, with a sliding one-minute window", () => {
  let t = 1_000_000;
  const m = new MetricsCollector(() => t);
  assert.deepEqual(
    [m.snapshot().requestsPerMinute, m.snapshot().avgLatencyMs, m.snapshot().p95LatencyMs, m.snapshot().errorRate],
    [0, 0, 0, 0],
  );
  for (let i = 1; i <= 20; i++) m.recordRequest({ action: "a", latencyMs: i, ok: i !== 20, detail: i === 20 ? "X" : undefined });
  let s = m.snapshot();
  assert.equal(s.requestsPerMinute, 20);
  assert.equal(s.totalRequests, 20);
  assert.equal(s.totalErrors, 1);
  assert.equal(s.errorsLastMinute, 1);
  assert.equal(s.errorRate, 0.05);
  assert.equal(s.avgLatencyMs, 10.5);
  assert.equal(s.p95LatencyMs, 19);
  assert.equal(s.recentRequests[0]!.latencyMs, 20); // newest first
  t += 61_000;
  s = m.snapshot();
  assert.equal(s.requestsPerMinute, 0);
  assert.equal(s.errorsLastMinute, 0);
  assert.equal(s.totalRequests, 20);
  assert.equal(s.uptimeSec, 61);
});

test("recent log is capped, gauges notify subscribers", () => {
  const m = new MetricsCollector();
  const seen: number[] = [];
  const off = m.subscribe((s) => seen.push(s.activeUsers));
  m.setActiveUsers(2);
  m.setActiveUsers(2); // unchanged: no notification
  m.setInFlight(1);
  off();
  m.setActiveUsers(3);
  assert.deepEqual(seen, [2, 2]);
  for (let i = 0; i < 60; i++) m.recordRequest({ action: "a", latencyMs: 1, ok: true });
  const s = m.snapshot();
  assert.equal(s.recentRequests.length, 50);
  assert.equal(s.inFlightRequests, 1);
  assert.equal(s.activeUsers, 3);
});

test("dashboard page reads the live stream and shows every required metric", () => {
  const html = renderDashboardHtml();
  for (const needle of ["/metrics/stream", "/metrics", "Request traffic", "Error monitoring", "Latency", "P95", "Active users"]) {
    assert.ok(html.includes(needle), needle);
  }
});
