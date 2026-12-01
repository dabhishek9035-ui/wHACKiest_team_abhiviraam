// owner: M2
// purpose: Pengu Meets Pengu walks (Part 4). Pure state machine: which way the pet and a
// visiting Pengu are walking. Only real peer moments start a walk:
//   left     -> our Pengu walks out (the friend's Pengu acknowledged the request)
//   visitor  -> a friend's Pengu walks in (a real capsule reached us)
//   answered -> our Pengu walks home carrying the answer
// Timers live in the hook (PetWindow); this file stays pure so it can be tested.
import type { PeerMoment } from "./peers";

export type PetStage = "home" | "leaving" | "away" | "returning";
export type VisitorStage = "none" | "arriving" | "here" | "leaving";

export interface WalkState {
  pet: PetStage;
  /** Outgoing request the pet is out delivering. */
  errand?: { id: string; to: string; since: number };
  /** Shown above the pet for a short while after it gets home. */
  news?: { line: string; until: number };
  visitor: VisitorStage;
  guest?: { requestId: string; from: string };
}

export type WalkAction =
  | { type: "moment"; moment: PeerMoment }
  /** A walk animation finished (timer in the hook). */
  | { type: "walked"; who: "pet" | "visitor"; now?: number }
  /** Ids of the cards still open; the visitor leaves when its card closes. */
  | { type: "cards"; open: string[] }
  | { type: "tick"; now: number };

export const WALK_MS = 1600;
/** The pet does not wait at a friend's forever. It comes home without news. */
export const AWAY_MAX_MS = 5_000;
export const NEWS_MS = 6000;

export const HOME: WalkState = { pet: "home", visitor: "none" };

export function walkReduce(state: WalkState, action: WalkAction): WalkState {
  switch (action.type) {
    case "moment": {
      const m = action.moment;
      if (m.kind === "left") {
        if (state.pet !== "home") return state; // already out; one errand at a time
        return { ...state, pet: "leaving", errand: { id: m.id, to: m.to || "a friend", since: m.at }, news: undefined };
      }
      if (m.kind === "visitor") {
        if (state.visitor === "arriving" || state.visitor === "here") return state; // one guest at a time
        return { ...state, visitor: "arriving", guest: { requestId: m.requestId, from: m.from } };
      }
      // answered
      const from = m.from || "Your friend";
      const line = m.line ?? (m.answer ? `${from} answered: ${m.answer}` : `${from} answered`);
      const news = { line, until: m.at + WALK_MS + NEWS_MS };
      if (state.pet === "away" || state.pet === "leaving") return { ...state, pet: "returning", news };
      return { ...state, news }; // already home (or on the way): just show the answer
    }
    case "walked":
      if (action.who === "pet") {
        if (state.pet === "leaving") {
          return {
            ...state,
            pet: "away",
            errand: state.errand ? { ...state.errand, since: action.now ?? state.errand.since } : undefined,
          };
        }
        if (state.pet === "returning") return { ...state, pet: "home", errand: undefined };
        return state;
      }
      if (state.visitor === "arriving") return { ...state, visitor: "here" };
      if (state.visitor === "leaving") return { ...state, visitor: "none", guest: undefined };
      return state;
    case "cards":
      if (state.guest && (state.visitor === "arriving" || state.visitor === "here") && !action.open.includes(state.guest.requestId)) {
        return { ...state, visitor: "leaving" };
      }
      return state;
    case "tick": {
      let next = state;
      if (next.pet === "away" && next.errand && action.now - next.errand.since > AWAY_MAX_MS) next = { ...next, pet: "returning" };
      if (next.news && action.now > next.news.until && next.pet === "home") next = { ...next, news: undefined };
      return next;
    }
  }
}

/** Short line for the sign at home while the pet is out. */
export function awayLine(state: WalkState): string | null {
  if (!state.errand) return null;
  if (state.pet === "leaving" || state.pet === "away") return `Pengu went to ${state.errand.to}'s Pengu…`;
  return null;
}

export function newsLine(state: WalkState): string | null {
  return state.news?.line ?? null;
}
