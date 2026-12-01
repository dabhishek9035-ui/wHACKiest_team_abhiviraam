import { describe, expect, it } from "vitest";
import { getQuickNudgeMention, parseQuickNudge } from "./quickNudge";

const friends = [
  { peerId: "p1", label: "Riya", online: true, relayConnected: true },
  { peerId: "p2", label: "Riya Shah", online: true, relayConnected: true },
];

describe("quick chat friend nudges", () => {
  it("offers a mention while the cursor is in the leading @friend token", () => {
    expect(getQuickNudgeMention("@ri", 3)).toEqual({ start: 0, end: 3, query: "ri" });
    expect(getQuickNudgeMention("ping @ri please", 8)).toEqual({ start: 5, end: 8, query: "ri" });
    expect(getQuickNudgeMention("@Riya Please nudge", 7)).toBeNull();
  });

  it("keeps ordinary requests on the normal Pengu path", () => {
    expect(parseQuickNudge("Help me plan lunch", friends)).toEqual({ type: "request" });
  });

  it("resolves @Friend and sends only the nudge text", () => {
    expect(parseQuickNudge("@riya Please review the slides", friends)).toEqual({
      type: "nudge",
      peerId: "p1",
      friendLabel: "Riya",
      text: "Please review the slides",
    });
  });

  it("supports a friend mention within the typed nudge", () => {
    expect(parseQuickNudge("Please @Riya review the slides", friends)).toMatchObject({
      type: "nudge",
      peerId: "p1",
      text: "Please review the slides",
    });
  });

  it("matches the longest friend name when labels share a prefix", () => {
    expect(parseQuickNudge("@Riya Shah Free for a quick call?", friends)).toMatchObject({
      type: "nudge",
      peerId: "p2",
      text: "Free for a quick call?",
    });
  });

  it("does not guess between friends with the same label", () => {
    const duplicated = [friends[0]!, { ...friends[0]!, peerId: "p3" }];
    expect(parseQuickNudge("@Riya Check this", duplicated)).toMatchObject({ type: "error" });
  });

  it("rejects unknown friends, empty nudges, and overlong text", () => {
    expect(parseQuickNudge("@Dev Check this", friends).type).toBe("error");
    expect(parseQuickNudge("@Riya", friends).type).toBe("error");
    expect(parseQuickNudge(`@Riya ${"x".repeat(141)}`, friends)).toMatchObject({ type: "error" });
  });
});
