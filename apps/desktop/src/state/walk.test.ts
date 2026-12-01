import { describe, expect, it } from "vitest";
import { reducePeers, EMPTY_PEERS } from "./peers";
import { AWAY_MAX_MS, HOME, awayLine, newsLine, walkReduce, type WalkAction, type WalkState } from "./walk";

const run = (s: WalkState, ...a: WalkAction[]) => a.reduce(walkReduce, s);

describe("pet walks", () => {
  it("walks out only on a real delivery moment, then waits away", () => {
    const s = run(HOME, { type: "moment", moment: { kind: "left", id: "m1", to: "Riya", at: 0 } });
    expect(s.pet).toBe("leaving");
    expect(awayLine(s)).toContain("Riya");
    expect(run(s, { type: "walked", who: "pet" }).pet).toBe("away");
  });

  it("walks home with the answer", () => {
    let s = run(HOME, { type: "moment", moment: { kind: "left", id: "m1", to: "Riya", at: 0 } }, { type: "walked", who: "pet" });
    s = run(s, { type: "moment", moment: { kind: "answered", id: "m1", from: "Riya", answer: "Dosa", at: 10 } });
    expect(s.pet).toBe("returning");
    expect(newsLine(s)).toBe("Riya answered: Dosa");
    s = run(s, { type: "walked", who: "pet" });
    expect(s.pet).toBe("home");
    expect(awayLine(s)).toBeNull();
    expect(run(s, { type: "tick", now: 60_000 }).news).toBeUndefined();
  });

  it("comes home without news if nobody answers", () => {
    const s = run(HOME, { type: "moment", moment: { kind: "left", id: "m1", to: "Riya", at: 0 } }, { type: "walked", who: "pet" });
    expect(run(s, { type: "tick", now: AWAY_MAX_MS - 1 }).pet).toBe("away");
    const back = run(s, { type: "tick", now: AWAY_MAX_MS + 1 });
    expect(back.pet).toBe("returning");
    expect(back.news).toBeUndefined();
  });

  it("waits five seconds after leaving the screen before walking home", () => {
    let s = run(HOME,
      { type: "moment", moment: { kind: "left", id: "m1", to: "Riya", at: 0 } },
      { type: "walked", who: "pet", now: 1600 });
    expect(s.errand?.since).toBe(1600);
    expect(run(s, { type: "tick", now: 1600 + AWAY_MAX_MS - 1 }).pet).toBe("away");
    expect(run(s, { type: "tick", now: 1600 + AWAY_MAX_MS + 1 }).pet).toBe("returning");
  });

  it("an answer while home shows news without walking", () => {
    const s = run(HOME, { type: "moment", moment: { kind: "answered", id: "x", from: "Riya", at: 0 } });
    expect(s.pet).toBe("home");
    expect(newsLine(s)).toBe("Riya answered");
  });

  it("does not start a second errand while out", () => {
    const s = run(HOME, { type: "moment", moment: { kind: "left", id: "m1", to: "Riya", at: 0 } }, { type: "moment", moment: { kind: "left", id: "m2", to: "Sam", at: 1 } });
    expect(s.errand?.id).toBe("m1");
  });
});

describe("visitor", () => {
  it("walks in on a real capsule and leaves when the card closes", () => {
    let s = run(HOME, { type: "moment", moment: { kind: "visitor", requestId: "r1", from: "Riya", at: 0 } });
    expect(s.visitor).toBe("arriving");
    s = run(s, { type: "walked", who: "visitor" }, { type: "cards", open: ["r1"] });
    expect(s.visitor).toBe("here");
    s = run(s, { type: "cards", open: [] });
    expect(s.visitor).toBe("leaving");
    s = run(s, { type: "walked", who: "visitor" });
    expect(s).toEqual(HOME);
  });
});

describe("only real events move the pet", () => {
  it("'sent' and 'queued' deliveries create no walk; 'received' does", () => {
    const base = { type: "peer.delivery", peerId: "p", to: "Riya", id: "m1", kind: "ask", request: { question: "q?" } };
    let v = reducePeers(EMPTY_PEERS, { ...base, status: "sent" }, 1);
    expect(v.moment).toBeUndefined();
    v = reducePeers(v, { ...base, status: "queued" }, 2);
    expect(v.moment).toBeUndefined();
    v = reducePeers(v, { ...base, status: "received" }, 3);
    expect(v.moment).toMatchObject({ kind: "left", id: "m1", to: "Riya" });
    expect(run(HOME, { type: "moment", moment: v.moment! }).pet).toBe("leaving");
  });

  it("a failed delivery never walks", () => {
    const v = reducePeers(EMPTY_PEERS, { type: "peer.delivery", peerId: "p", to: "Riya", id: "m1", status: "failed", kind: "ask" }, 1);
    expect(v.moment).toBeUndefined();
  });
});
