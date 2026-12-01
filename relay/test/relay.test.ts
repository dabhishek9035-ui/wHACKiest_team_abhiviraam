import test from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { startRelay } from "../src/server.js";

const room = "a".repeat(32);
const token = "b".repeat(64);
const mid = () => Math.random().toString(16).slice(2).padEnd(32, "0").slice(0, 32);

function client(port: number, role: "a" | "b", tok = token, r = room) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  const frames: any[] = [];
  let closed: number | undefined;
  ws.on("message", (m) => frames.push(JSON.parse(m.toString())));
  ws.on("close", (c) => (closed = c));
  const opened = new Promise<void>((res) =>
    ws.on("open", () => {
      ws.send(JSON.stringify({ t: "hello", room: r, role, token: tok }));
      res();
    }),
  );
  const wait = async (fn: () => any, ms = 2000) => {
    const end = Date.now() + ms;
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() > end) throw new Error("timeout");
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  return { ws, frames, opened, wait, closed: () => closed };
}

test("forwards opaque data between members and acks", async () => {
  const h = await startRelay({ port: 0 });
  try {
    const a = client(h.port, "a");
    const b = client(h.port, "b");
    await a.wait(() => a.frames.find((f) => f.t === "ready"));
    await b.wait(() => b.frames.find((f) => f.t === "ready" && f.peerOnline));
    await a.wait(() => a.frames.find((f) => f.t === "peer" && f.online));
    const m = mid();
    a.ws.send(JSON.stringify({ t: "msg", mid: m, d: "QUJD" }));
    const got = await b.wait(() => b.frames.find((f) => f.t === "msg"));
    assert.equal(got.d, "QUJD");
    const ack = await a.wait(() => a.frames.find((f) => f.t === "ack"));
    assert.deepEqual([ack.mid, ack.status], [m, "forwarded"]);
    a.ws.close();
    b.ws.close();
  } finally {
    await h.close();
  }
});

test("wrong token is refused with 4401; room is not hijacked", async () => {
  const h = await startRelay({ port: 0 });
  try {
    const a = client(h.port, "a");
    await a.wait(() => a.frames.find((f) => f.t === "ready"));
    const evil = client(h.port, "b", "c".repeat(64));
    await evil.wait(() => evil.closed() !== undefined);
    assert.equal(evil.closed(), 4401);
    assert.equal(a.closed(), undefined);
    a.ws.close();
  } finally {
    await h.close();
  }
});

test("bad hello, oversize, binary and rate limit", async () => {
  const h = await startRelay({ port: 0 });
  try {
    const bad = new WebSocket(`ws://127.0.0.1:${h.port}`);
    const code = await new Promise<number>((res) => {
      bad.on("open", () => bad.send(JSON.stringify({ t: "hello", room: "x", role: "a", token: "y" })));
      bad.on("close", res);
    });
    assert.equal(code, 4400);

    const a = client(h.port, "a");
    await a.wait(() => a.frames.find((f) => f.t === "ready"));
    a.ws.send(JSON.stringify({ t: "msg", mid: mid(), d: "x".repeat(13_000) }));
    const big = await a.wait(() => a.frames.find((f) => f.t === "ack" && f.status === "rejected"));
    assert.equal(big.reason, "too_large");

    for (let i = 0; i < 40; i++) a.ws.send(JSON.stringify({ t: "msg", mid: mid(), d: "QUJD" }));
    await a.wait(() => a.frames.some((f) => f.reason === "rate_limited"));
    a.ws.close();
  } finally {
    await h.close();
  }
});

test("offline queue is bounded and flushed in order on connect", async () => {
  const h = await startRelay({ port: 0 });
  try {
    const a = client(h.port, "a");
    await a.wait(() => a.frames.find((f) => f.t === "ready"));
    // stay under the rate limit: 20 queue slots == burst
    for (let i = 0; i < 20; i++) a.ws.send(JSON.stringify({ t: "msg", mid: mid(), d: String(i) }));
    await a.wait(() => a.frames.filter((f) => f.t === "ack" && f.status === "queued").length === 20);
    const b = client(h.port, "b");
    await b.wait(() => b.frames.filter((f) => f.t === "msg").length === 20);
    assert.deepEqual(
      b.frames.filter((f) => f.t === "msg").map((f) => f.d),
      Array.from({ length: 20 }, (_, i) => String(i)),
    );
    a.ws.close();
    b.ws.close();
  } finally {
    await h.close();
  }
});

test("a second connection with the same role replaces the first", async () => {
  const h = await startRelay({ port: 0 });
  try {
    const a1 = client(h.port, "a");
    await a1.wait(() => a1.frames.find((f) => f.t === "ready"));
    const a2 = client(h.port, "a");
    await a1.wait(() => a1.closed() !== undefined);
    assert.equal(a1.closed(), 4000);
    await a2.wait(() => a2.frames.find((f) => f.t === "ready"));
    a2.ws.close();
  } finally {
    await h.close();
  }
});

test("room cap", async () => {
  const h = await startRelay({ port: 0, maxRooms: 1 });
  try {
    const a = client(h.port, "a");
    await a.wait(() => a.frames.find((f) => f.t === "ready"));
    const x = client(h.port, "a", token, "d".repeat(32));
    await x.wait(() => x.closed() !== undefined);
    assert.equal(x.closed(), 4503);
    a.ws.close();
  } finally {
    await h.close();
  }
});
