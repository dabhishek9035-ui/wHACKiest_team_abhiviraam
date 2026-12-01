// Part 5: meet (up to 3 slots) and nudge, with decline for both.
import test from "node:test";
import assert from "node:assert/strict";
import { checkEnvelope, PeerError, renderPreview, type PeerEvent } from "../src/index.js";
import { rig, until } from "./helpers.js";

type Answered = Extract<PeerEvent, { type: "answered" }>;
type Incoming = Extract<PeerEvent, { type: "incoming" }>;

async function pair(r: Awaited<ReturnType<typeof rig>>) {
  const A = r.mk("A");
  const B = r.mk("B");
  const { invite, peerId } = A.core.createInvite({ relayUrl: r.url, label: "Riya" });
  B.core.acceptInvite({ invite, label: "Dev" });
  await until(() => A.core.list()[0]?.online && B.core.list()[0]?.online);
  return { A, B, peerId };
}

const MEET = { title: "Project sync", slots: ["Wednesday 11 AM", "Thursday 4 PM", "Friday 2 PM"] };

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof PeerError ? e.code : "other";
  }
  return "ok";
};
const asyncCode = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof PeerError ? e.code : "other";
  }
  return "ok";
};

test("meet: slot agreed end to end", async () => {
  const r = await rig();
  try {
    const { A, B, peerId } = await pair(r);
    const sent = await A.core.send({ peerId, kind: "meet", payload: MEET });
    const inc = await until(() => B.events.find((e): e is Incoming => e.type === "incoming"));
    assert.equal(inc.envelope.kind, "meet");
    assert.deepEqual(B.core.inbox()[0]!.options, MEET.slots); // slots become card options
    assert.equal(B.core.inbox()[0]!.question, MEET.title);

    const preview = renderPreview(B.core.previewSend({ peerId, kind: "meet", replyTo: sent.id, payload: { choice: 1 } }));
    assert.equal(preview.args.answer, "Agree on Thursday 4 PM");
    assert.deepEqual(Object.keys(preview).sort(), ["args", "impact", "reversible", "title"]);

    await B.core.send({ peerId, kind: "meet", replyTo: sent.id, payload: { choice: 1 } });
    const ans = await until(() => A.events.find((e): e is Answered => e.type === "answered"));
    assert.deepEqual(ans.envelope.payload, { choice: 1 });
    assert.deepEqual(ans.request?.options, MEET.slots); // answer text comes from OUR slots
  } finally {
    await r.cleanup();
  }
});

test("meet and nudge can be declined", async () => {
  const r = await rig();
  try {
    const { A, B, peerId } = await pair(r);
    const m = await A.core.send({ peerId, kind: "meet", payload: MEET });
    const n = await A.core.send({ peerId, kind: "nudge", payload: { text: "Please review the slides" } });
    await until(() => B.core.inbox().length === 2);
    const nudgeCard = B.core.inbox().find((i) => i.kind === "nudge")!;
    assert.equal(nudgeCard.question, "Please review the slides");
    assert.deepEqual(nudgeCard.options, []);

    assert.equal(renderPreview(B.core.previewSend({ peerId, kind: "meet", replyTo: m.id, payload: { decline: true } })).args.answer,
      "Decline (none of these times work)");
    await B.core.send({ peerId, kind: "meet", replyTo: m.id, payload: { decline: true } });
    await B.core.send({ peerId, kind: "nudge", replyTo: n.id, payload: { decline: true } });
    await until(() => A.events.filter((e) => e.type === "answered").length === 2);
    const payloads = A.events.filter((e): e is Answered => e.type === "answered").map((e) => e.envelope.payload);
    assert.deepEqual(payloads, [{ decline: true }, { decline: true }]);
  } finally {
    await r.cleanup();
  }
});

test("nudge acknowledged with 'on it'", async () => {
  const r = await rig();
  try {
    const { A, B, peerId } = await pair(r);
    const n = await A.core.send({ peerId, kind: "nudge", payload: { text: "Stand-up in 5" } });
    await until(() => B.core.inbox().length === 1);
    assert.equal(renderPreview(B.core.previewSend({ peerId, kind: "nudge", replyTo: n.id, payload: { ack: true } })).args.answer, "On it");
    await B.core.send({ peerId, kind: "nudge", replyTo: n.id, payload: { ack: true } });
    const ans = await until(() => A.events.find((e): e is Answered => e.type === "answered"));
    assert.deepEqual(ans.envelope.payload, { ack: true });
  } finally {
    await r.cleanup();
  }
});

test("bad meet, nudge and reply shapes are refused before anything is sent", async () => {
  const r = await rig();
  try {
    const { A, B, peerId } = await pair(r);
    const bad = (payload: unknown, kind = "meet") => code(() => A.core.previewSend({ peerId, kind, payload }));
    assert.equal(bad({ title: "x", slots: [] }), "invalid_message");
    assert.equal(bad({ title: "x", slots: ["a", "b", "c", "d"] }), "invalid_message"); // max 3
    assert.equal(bad({ title: "x", slots: ["Thu 4", "thu 4"] }), "invalid_message"); // duplicates
    assert.equal(bad({ title: "x", slots: ["a"], extra: 1 }), "invalid_message");
    assert.equal(bad({ text: "x".repeat(141) }, "nudge"), "invalid_message");
    assert.equal(bad({ text: "hi‮evil" }, "nudge"), "invalid_message");

    const m = await A.core.send({ peerId, kind: "meet", payload: { title: "Sync", slots: ["Mon 9", "Tue 9"] } });
    const q = await A.core.send({ peerId, kind: "ask", payload: { question: "Tea?", options: ["Yes", "No"] } });
    await until(() => B.core.inbox().length === 2);
    const rep = (kind: string, replyTo: string, payload: unknown) => B.core.send({ peerId, kind, replyTo, payload });
    assert.equal(await asyncCode(rep("meet", m.id, { choice: 2 })), "bad_choice"); // only 2 slots
    assert.equal(await asyncCode(rep("ask", q.id, { decline: true })), "bad_choice"); // ask has no decline
    assert.equal(await asyncCode(rep("meet", m.id, { choice: 0, decline: true })), "invalid_message"); // caught by the strict schema
    assert.equal(await asyncCode(rep("nudge", m.id, { ack: true })), "unknown_request"); // kind must match
  } finally {
    await r.cleanup();
  }
});

test("receiver rejects a forged meet reply pointing past our slots", () => {
  const now = Date.now();
  const env = checkEnvelope(
    { v: 1, id: "a".repeat(32), seq: 1, kind: "meet", replyTo: "b".repeat(32), sentAt: now, expiresAt: now + 60_000, payload: { choice: 2 } },
    now,
  );
  assert.deepEqual(env.payload, { choice: 2 }); // schema allows 0-2; core checks it against the real slot count (above)
  assert.throws(() =>
    checkEnvelope({ v: 1, id: "a".repeat(32), seq: 1, kind: "meet", replyTo: "b".repeat(32), sentAt: now, expiresAt: now + 60_000, payload: { choice: 3 } }, now),
  );
});
