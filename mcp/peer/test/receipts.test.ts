// Part 3: end-to-end receipts, inbox, dismiss, protocol-only kinds.
import test from "node:test";
import assert from "node:assert/strict";
import { aad, decodeInvite, deriveKeys, encrypt, type PeerEvent } from "../src/index.js";
import { rig, until, sleep } from "./helpers.js";

type Delivery = Extract<PeerEvent, { type: "delivery" }>;
const deliveries = (evs: PeerEvent[], id: string) =>
  evs.filter((e): e is Delivery => e.type === "delivery" && e.id === id).map((e) => e.status);

async function pair(r: Awaited<ReturnType<typeof rig>>) {
  const A = r.mk("A");
  const B = r.mk("B");
  const { invite, peerId } = A.core.createInvite({ relayUrl: r.url, label: "Riya" });
  B.core.acceptInvite({ invite, label: "Dev" });
  await until(() => A.core.list()[0]?.online && B.core.list()[0]?.online);
  return { A, B, invite, peerId };
}

const ASK = { question: "Free Thursday at 4?", options: ["Yes", "No"] };

test("request and reply each get a real 'received' receipt", async () => {
  const r = await rig();
  try {
    const { A, B, peerId } = await pair(r);
    const sent = await A.core.send({ peerId, kind: "ask", payload: ASK });
    await until(() => deliveries(A.events, sent.id).includes("received"));
    assert.deepEqual(deliveries(A.events, sent.id), ["sent", "received"]);

    // our own question is echoed in our own delivery event for the UI
    const first = A.events.find((e): e is Delivery => e.type === "delivery" && e.id === sent.id)!;
    assert.deepEqual(first.request, ASK);
    assert.equal(first.kind, "ask");

    const rep = await B.core.send({ peerId, kind: "ask", replyTo: sent.id, payload: { choice: 0 } });
    await until(() => deliveries(B.events, rep.id).includes("received"));
    const ans = A.events.find((e) => e.type === "answered") as Extract<PeerEvent, { type: "answered" }>;
    assert.deepEqual(ans.request, ASK); // so the UI can say "Riya answered: Yes"
    // receipts never show up as incoming or answered
    assert.equal(B.events.filter((e) => e.type === "incoming").length, 1);
    assert.equal(A.events.filter((e) => e.type === "answered").length, 1);
  } finally {
    await r.cleanup();
  }
});

test("queued while the friend is offline, received when they come back", async () => {
  const r = await rig();
  try {
    const { A, B, peerId } = await pair(r);
    B.core.close();
    await until(() => !A.core.list()[0]?.online);
    const sent = await A.core.send({ peerId, kind: "ask", payload: ASK });
    assert.equal(sent.status, "queued");
    await sleep(150);
    assert.ok(!deliveries(A.events, sent.id).includes("received"));
    B.core.start();
    await until(() => deliveries(A.events, sent.id).includes("received"), 6000);
  } finally {
    await r.cleanup();
  }
});

test("receipt is protocol-only: peer_send cannot send one, and an unsolicited one is rejected", async () => {
  const r = await rig();
  try {
    const { A, B, invite, peerId } = await pair(r);
    assert.throws(() => A.core.previewSend({ peerId, kind: "receipt", replyTo: "0".repeat(32), payload: {} }), /invalid_message/);
    await assert.rejects(A.core.send({ peerId, kind: "receipt", replyTo: "0".repeat(32), payload: {} }), /invalid_message/);

    const keys = deriveKeys(decodeInvite(invite).secret, "a");
    const now = Date.now();
    const frame = (over: Record<string, unknown>) =>
      encrypt(
        keys.sendKey,
        aad(keys.roomId, keys.sendDir),
        Buffer.from(JSON.stringify({ v: 1, id: "1".repeat(32), seq: 900, kind: "receipt", sentAt: now, expiresAt: now + 60_000, payload: {}, ...over })),
      );
    B.core.ingest(peerId, frame({ replyTo: "2".repeat(32) }));
    B.core.ingest(peerId, frame({ id: "3".repeat(32), seq: 901 })); // no replyTo
    B.core.ingest(peerId, frame({ id: "4".repeat(32), seq: 902, replyTo: "2".repeat(32), payload: { note: "hi" } }));
    const reasons = B.events.filter((e): e is Extract<PeerEvent, { type: "rejected" }> => e.type === "rejected").map((e) => e.reason);
    assert.deepEqual(reasons, ["unsolicited_receipt", "bad_payload", "bad_payload"]);
  } finally {
    await r.cleanup();
  }
});

test("inbox lists open requests; dismiss closes one without sending anything", async () => {
  const r = await rig();
  try {
    const { A, B, peerId } = await pair(r);
    const s1 = await A.core.send({ peerId, kind: "ask", payload: ASK });
    const s2 = await A.core.send({ peerId, kind: "ask", payload: { question: "Tea or coffee?", options: ["Tea", "Coffee"] } });
    await until(() => B.core.inbox().length === 2);
    const item = B.core.inbox().find((i) => i.id === s1.id)!;
    assert.equal(item.peerLabel, "Dev");
    assert.equal(item.question, ASK.question);
    assert.deepEqual(item.options, ASK.options);

    const before = A.events.length;
    assert.equal(B.core.dismiss(s1.id), true);
    assert.equal(B.core.dismiss(s1.id), false);
    assert.deepEqual(B.core.inbox().map((i) => i.id), [s2.id]);
    await assert.rejects(B.core.send({ peerId, kind: "ask", replyTo: s1.id, payload: { choice: 0 } }), /already_answered/);
    await sleep(150);
    assert.equal(A.events.slice(before).filter((e) => e.type === "answered").length, 0);
  } finally {
    await r.cleanup();
  }
});
