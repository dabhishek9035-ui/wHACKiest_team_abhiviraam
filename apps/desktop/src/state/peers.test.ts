import { describe, expect, it } from "vitest";
import { EMPTY_PEERS, answerLine, openCards, reducePeers, type PeerView } from "./peers";

const run = (events: Record<string, unknown>[], start: PeerView = EMPTY_PEERS, now = 1000) =>
  events.reduce((v, e) => reducePeers(v, e as never, now), start);

const LIST = { type: "peer.list", enabled: true, friends: [{ peerId: "p1", label: "Riya", online: true, relayConnected: true }] };
const CARD = { type: "peer.incoming", untrusted: true, requestId: "r1", peerId: "p1", from: "Riya", kind: "ask",
  question: "Pizza or dosa?", options: ["Pizza", "Dosa"], expiresAt: new Date(60_000).toISOString() };

describe("peer state", () => {
  it("tracks friends and the enabled flag", () => {
    const v = run([LIST]);
    expect(v.enabled).toBe(true);
    expect(v.friends).toEqual(LIST.friends);
    const off = run([{ type: "peer.list", enabled: false, reason: "Pengu friends are off in Privacy Mode.", friends: [] }], v);
    expect(off.enabled).toBe(false);
    expect(off.reason).toMatch(/Privacy/);
  });

  it("adds an incoming card once and closes it", () => {
    const v = run([LIST, CARD, CARD]);
    expect(v.cards).toHaveLength(1);
    expect(v.cards[0]).toMatchObject({ from: "Riya", question: "Pizza or dosa?", options: ["Pizza", "Dosa"] });
    expect(v.chatMessages).toHaveLength(1);
    expect(v.chatMessages[0]).toMatchObject({ direction: "incoming", from: "Riya", question: "Pizza or dosa?" });
    expect(v.moment).toMatchObject({ kind: "visitor", requestId: "r1" });
    expect(run([{ type: "peer.closed", requestId: "r1", reason: "answered" }], v).cards).toHaveLength(0);
  });

  it("caps untrusted text and drops non-string options", () => {
    const v = run([LIST, { ...CARD, question: "x".repeat(5000), options: ["a", 7, { evil: true }, "b".repeat(500)] }]);
    expect(v.cards[0]!.question).toHaveLength(200);
    expect(v.cards[0]!.options).toEqual(["a", "b".repeat(60)]);
  });

  it("hides expired cards", () => {
    const v = run([LIST, CARD]);
    expect(openCards(v, 59_000)).toHaveLength(1);
    expect(openCards(v, 61_000)).toHaveLength(0);
  });

  it("drops cards from a removed friend", () => {
    const v = run([LIST, CARD, { type: "peer.list", enabled: true, friends: [] }]);
    expect(v.cards).toHaveLength(0);
  });

  it("follows an outgoing request: sent, received (pet leaves), answered (pet returns)", () => {
    const sent = { type: "peer.delivery", peerId: "p1", to: "Riya", id: "m1", status: "sent", kind: "ask",
      request: { question: "Free at 4?", options: ["Yes", "No"] } };
    let v = run([LIST, sent]);
    expect(v.outgoing[0]).toMatchObject({ id: "m1", status: "sent", question: "Free at 4?" });
    expect(v.chatMessages[0]).toMatchObject({ direction: "outgoing", to: "Riya", question: "Free at 4?" });
    expect(v.moment).toBeUndefined(); // "sent" means only that the relay took it
    v = run([{ type: "peer.delivery", peerId: "p1", to: "Riya", id: "m1", status: "received" }], v);
    expect(v.outgoing[0]!.status).toBe("received");
    expect(v.moment).toMatchObject({ kind: "left", id: "m1", to: "Riya" });
    v = run([{ type: "peer.answered", untrusted: true, peerId: "p1", from: "Riya", requestId: "m1", kind: "ask", choice: 0, answer: "Yes" }], v);
    expect(v.outgoing[0]).toMatchObject({ status: "answered", answer: "Yes" });
    expect(v.chatMessages[0]).toMatchObject({ status: "answered", answer: "Yes", result: "Riya answered: Yes" });
    expect(v.moment).toMatchObject({ kind: "answered", id: "m1", answer: "Yes" });
    // a late receipt does not undo "answered"
    v = run([{ type: "peer.delivery", peerId: "p1", to: "Riya", id: "m1", status: "received" }], v);
    expect(v.outgoing[0]!.status).toBe("answered");
  });

  it("ignores the delivery of our own answers (cards close via peer.closed)", () => {
    const v = run([
      LIST,
      CARD,
      { type: "peer.delivery", peerId: "p1", to: "Riya", id: "m2", status: "sent", replyTo: "r1", answer: "Dosa" },
      { type: "peer.delivery", peerId: "p1", to: "Riya", id: "m2", status: "received" },
    ]);
    expect(v.outgoing).toHaveLength(0);
    expect(v.chatMessages).toHaveLength(2);
    expect(v.chatMessages[1]).toMatchObject({ direction: "reply", to: "Riya", answer: "Dosa", status: "received" });
    expect(v.moment).toMatchObject({ kind: "left", id: "m2", to: "Riya" });
  });

  it("keeps the invite string only from peer.invite", () => {
    const v = run([{ type: "peer.invite", peerId: "p2", label: "Dev", invite: "pengu1.abc" }]);
    expect(v.invite).toEqual({ peerId: "p2", label: "Dev", invite: "pengu1.abc" });
  });
});

describe("Part 5: meet and nudge wording", () => {
  const ans = (kind: string, extra: Record<string, unknown>) =>
    reducePeers(EMPTY_PEERS, { type: "peer.answered", untrusted: true, peerId: "p", from: "Riya", requestId: "m1", kind, question: "Sync", ...extra }, 1);
  it("meet agreed", () => {
    const v = ans("meet", { choice: 1, answer: "Thursday 4 PM" });
    expect(v.outgoing[0]!.result).toBe("Riya agreed on Thursday 4 PM");
    expect(v.moment).toMatchObject({ kind: "answered", line: "Riya agreed on Thursday 4 PM" });
  });
  it("meet declined", () => expect(ans("meet", { declined: true }).outgoing[0]!.result).toBe("Riya can't make any of those times"));
  it("nudge on it / declined", () => {
    expect(ans("nudge", {}).outgoing[0]!.result).toBe("Riya is on it");
    expect(ans("nudge", { declined: true }).outgoing[0]!.result).toBe("Riya declined the nudge");
  });
  it("ask keeps its wording", () => expect(answerLine("ask", "Riya", "Dosa", false)).toBe("Riya answered: Dosa"));
  it("a nudge card has no options but stays open", () => {
    const v = reducePeers(EMPTY_PEERS, { type: "peer.incoming", untrusted: true, requestId: "r1", peerId: "p", from: "Riya", kind: "nudge",
      question: "Review the slides", options: [], expiresAt: new Date(Date.now() + 60_000).toISOString() });
    expect(openCards(v)).toHaveLength(1);
    expect(v.cards[0]!.kind).toBe("nudge");
  });
});
