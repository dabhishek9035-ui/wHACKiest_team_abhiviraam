// Part 6: the venue network check, run against a local relay.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { startRelay } from "../../../relay/src/server.js";
import { formatReport, venueCheck } from "../scripts/venue-check.js";

test("venue check passes against a working relay and warns about ws://", async () => {
  const relay = await startRelay({ port: 0 });
  try {
    const url = `ws://127.0.0.1:${relay.port}`;
    const r = await venueCheck(url, { timeoutMs: 4000 });
    assert.equal(r.ok, true, formatReport(url, r));
    assert.deepEqual(r.steps.map((s) => s.name), ["dns", "connect", "frame a->b", "frame b->a"]);
    assert.ok(r.warnings.some((w) => w.includes("ws://")));
    assert.match(formatReport(url, r), /Result: OK/);
  } finally {
    await relay.close();
  }
});

test("venue check fails clearly when the port is closed", async () => {
  const srv = createServer().listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  const port = (srv.address() as { port: number }).port;
  srv.close(); // now nothing listens there
  const r = await venueCheck(`ws://127.0.0.1:${port}`, { timeoutMs: 1500 });
  assert.equal(r.ok, false);
  assert.equal(r.steps.at(-1)?.name, "connect");
  assert.match(r.steps.at(-1)?.note ?? "", /443/);
});

test("venue check rejects bad URLs and warns on non-443 hosts", async () => {
  assert.equal((await venueCheck("not a url")).steps[0]?.name, "url");
  assert.equal((await venueCheck("https://example.com")).ok, false);
  const r = await venueCheck("wss://relay.invalid:8443", { timeoutMs: 1000 });
  assert.equal(r.ok, false);
  assert.ok(r.warnings.some((w) => w.includes("8443")));
});
