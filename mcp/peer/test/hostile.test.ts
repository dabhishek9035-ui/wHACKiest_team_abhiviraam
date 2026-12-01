import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { aad, decodeInvite, deriveKeys, encrypt, type PeerEvent } from "../src/index.js";
import { rig, until } from "./helpers.js";

/**
 * Simulates a malicious relay operator or a peer that knows the shared key
 * but breaks the rules. We craft frames and feed them to the receiver.
 */
async function setup() {
  const r = await rig();
  const A = r.mk("A");
  const B = r.mk("B");
  const { invite, peerId } = A.core.createInvite({ relayUrl: r.url, label: "Riya" });
  B.core.acceptInvite({ invite, label: "Dev" });
  await until(() => B.core.list()[0]?.online);
  const secret = decodeInvite(invite).secret;
  const aKeys = deriveKeys(secret, "a"); // A's send key is what B accepts
  const now = Date.now();
  const hex = () => randomBytes(16).toString("hex");
  const frame = (over: Record<string, unknown> = {}, key = aKeys.sendKey) => {
    const env = {
      v: 1,
      id: hex(),
      seq: 1,
      kind: "ask",
      sentAt: now,
      expiresAt: now + 60_000,
      payload: { question: "Hi?", options: ["a", "b"] },
      ...over,
    };
    return encrypt(key, aad(aKeys.roomId, aKeys.sendDir), Buffer.from(JSON.stringify(env)));
  };
  const reasons = () =>
    B.events.filter((e): e is Extract<PeerEvent, { type: "rejected" }> => e.type === "rejected").map((e) => e.reason);
  const incoming = () => B.events.filter((e) => e.type === "incoming").length;
  return { r, A, B, peerId, frame, reasons, incoming, aKeys, hex, secret };
}

test("forged ciphertext is rejected", async () => {
  const h = await setup();
  try {
    const good = h.frame();
    const buf = Buffer.from(good, "base64");
    buf[20]! ^= 0xff;
    h.B.core.ingest(h.peerId, buf.toString("base64"));
    h.B.core.ingest(h.peerId, "not base64 at all !!!");
    h.B.core.ingest(h.peerId, "");
    h.B.core.ingest(h.peerId, h.frame({}, randomBytes(32)));
    assert.deepEqual(h.reasons(), Array(4).fill("forged_or_corrupt"));
    assert.equal(h.incoming(), 0);
  } finally {
    await h.r.cleanup();
  }
});

test("reflected message (our own direction key) is rejected", async () => {
  const h = await setup();
  try {
    // A message B itself would send (b2a key + b2a AAD), bounced back to B.
    const bKeys = deriveKeys(h.secret, "b");
    const now = Date.now();
    const env = {
      v: 1, id: h.hex(), seq: 1, kind: "ask", sentAt: now, expiresAt: now + 60_000,
      payload: { question: "Hi?", options: ["a", "b"] },
    };
    const reflected = encrypt(bKeys.sendKey, aad(bKeys.roomId, bKeys.sendDir), Buffer.from(JSON.stringify(env)));
    h.B.core.ingest(h.peerId, reflected);
    assert.deepEqual(h.reasons(), ["forged_or_corrupt"]);
    assert.equal(h.incoming(), 0);
  } finally {
    await h.r.cleanup();
  }
});

test("replayed message and seq regression are rejected", async () => {
  const h = await setup();
  try {
    const f = h.frame({ seq: 5 });
    h.B.core.ingest(h.peerId, f);
    h.B.core.ingest(h.peerId, f); // exact replay
    h.B.core.ingest(h.peerId, h.frame({ seq: 5 })); // same seq, new id
    h.B.core.ingest(h.peerId, h.frame({ seq: 3 })); // regression
    assert.equal(h.incoming(), 1);
    assert.deepEqual(h.reasons(), ["replay", "replay", "replay"]);
    h.B.core.ingest(h.peerId, h.frame({ seq: 6 })); // forward still works
    assert.equal(h.incoming(), 2);
  } finally {
    await h.r.cleanup();
  }
});

test("unknown kind, extra fields, bad payloads are rejected", async () => {
  const h = await setup();
  try {
    let s = 1;
    const go = (over: Record<string, unknown>) => h.B.core.ingest(h.peerId, h.frame({ seq: s++, ...over }));
    go({ kind: "command" });
    go({ kind: "__proto__" });
    go({ kind: "link" }); // not shipped yet
    go({ extra: "field" });
    go({ v: 2 });
    go({ payload: { question: "x", options: ["a", "b"], run: "rm -rf /" } });
    go({ payload: { question: "x", options: ["only"] } });
    go({ payload: { question: "x".repeat(500), options: ["a", "b"] } });
    go({ payload: "just a string" });
    assert.equal(h.incoming(), 0);
    assert.deepEqual(h.reasons(), [
      "unknown_kind",
      "unknown_kind",
      "unknown_kind",
      "bad_envelope",
      "bad_envelope",
      "bad_payload",
      "bad_payload",
      "bad_payload",
      "bad_payload",
    ]);
  } finally {
    await h.r.cleanup();
  }
});

test("oversized message is rejected", async () => {
  const h = await setup();
  try {
    h.B.core.ingest(h.peerId, h.frame({ seq: 1, padding: "x".repeat(5000) }));
    assert.deepEqual(h.reasons(), ["too_large"]);
    assert.equal(h.incoming(), 0);
  } finally {
    await h.r.cleanup();
  }
});

test("expired, future-dated and absurd-TTL messages are rejected", async () => {
  const h = await setup();
  try {
    const now = Date.now();
    h.B.core.ingest(h.peerId, h.frame({ seq: 1, sentAt: now - 120_000, expiresAt: now - 60_000 }));
    h.B.core.ingest(h.peerId, h.frame({ seq: 2, sentAt: now + 3600_000, expiresAt: now + 7200_000 }));
    h.B.core.ingest(h.peerId, h.frame({ seq: 3, sentAt: now, expiresAt: now + 3 * 24 * 3600_000 }));
    h.B.core.ingest(h.peerId, h.frame({ seq: 4, sentAt: now, expiresAt: now - 1 }));
    assert.deepEqual(h.reasons(), ["expired", "from_the_future", "bad_ttl", "bad_ttl"]);
    assert.equal(h.incoming(), 0);
  } finally {
    await h.r.cleanup();
  }
});

test("unsolicited and duplicate replies are rejected", async () => {
  const h = await setup();
  try {
    h.B.core.ingest(h.peerId, h.frame({ seq: 1, replyTo: h.hex(), payload: { choice: 0 } }));
    assert.deepEqual(h.reasons(), ["unsolicited_reply"]);
  } finally {
    await h.r.cleanup();
  }
});

test("request flood is rate limited and capped", async () => {
  const h = await setup();
  try {
    for (let i = 1; i <= 15; i++) h.B.core.ingest(h.peerId, h.frame({ seq: i }));
    assert.equal(h.incoming(), 10);
    assert.equal(h.reasons().filter((r) => r === "rate_limited").length, 5);
  } finally {
    await h.r.cleanup();
  }
});
