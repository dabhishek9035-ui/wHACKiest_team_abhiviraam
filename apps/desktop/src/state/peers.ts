// owner: M2
// purpose: Pengu Meets Pengu slice of the UI state, reduced from peer.* server events.
// Text from a friend (question, options) is untrusted: render it as plain text only.
import type { ServerEvent } from "./wsClient";

export interface Friend {
  peerId: string;
  label: string;
  online: boolean;
  relayConnected: boolean;
}

export interface IncomingCard {
  requestId: string;
  peerId: string;
  from: string;
  kind: string;
  question: string;
  options: string[];
  expiresAt: number;
}

export type OutgoingStatus = "sent" | "queued" | "received" | "failed" | "answered";

export interface Outgoing {
  id: string;
  peerId: string;
  to: string;
  question: string;
  options: string[];
  status: OutgoingStatus;
  answer?: string;
  /** Human line for the result, e.g. "Riya agreed on Thursday 4 PM". */
  result?: string;
  kind?: string;
  at: number;
}

/**
 * The words shown when a friend answers. `answer` is the option or slot text from
 * OUR request, never text from the friend.
 */
export function answerLine(kind: string | undefined, from: string, answer: string | undefined, declined: boolean): string {
  if (kind === "meet") return declined ? `${from} can't make any of those times` : `${from} agreed on ${answer ?? "a time"}`;
  if (kind === "nudge") return declined ? `${from} declined the nudge` : `${from} is on it`;
  return answer ? `${from} answered: ${answer}` : `${from} answered`;
}

/** What the pet should do next. Part 4 turns these into walks. */
export type PeerMoment =
  | { kind: "left"; id: string; to: string; at: number }
  | { kind: "visitor"; requestId: string; from: string; at: number }
  | { kind: "answered"; id: string; from: string; answer?: string; line?: string; at: number };

export interface PeerView {
  enabled: boolean;
  reason?: string;
  friends: Friend[];
  cards: IncomingCard[];
  outgoing: Outgoing[];
  invite?: { peerId: string; label: string; invite?: string };
  moment?: PeerMoment;
}

export const EMPTY_PEERS: PeerView = { enabled: false, reason: "Connecting…", friends: [], cards: [], outgoing: [] };

const s = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 4).map((x) => x.slice(0, 60)) : []);

export function reducePeers(view: PeerView, e: ServerEvent, now = Date.now()): PeerView {
  switch (e.type) {
    case "peer.list": {
      const friends = Array.isArray(e.friends)
        ? (e.friends as Record<string, unknown>[]).map((f) => ({
            peerId: s(f.peerId, 64),
            label: s(f.label, 40),
            online: f.online === true,
            relayConnected: f.relayConnected === true,
          }))
        : [];
      const ids = new Set(friends.map((f) => f.peerId));
      return {
        ...view,
        enabled: e.enabled === true,
        reason: typeof e.reason === "string" ? e.reason : undefined,
        friends,
        cards: e.enabled === true ? view.cards.filter((c) => ids.has(c.peerId)) : view.cards,
      };
    }
    case "peer.invite":
      return { ...view, invite: { peerId: s(e.peerId, 64), label: s(e.label, 40), invite: typeof e.invite === "string" ? e.invite : undefined } };
    case "peer.incoming": {
      const requestId = s(e.requestId, 64);
      if (!requestId || view.cards.some((c) => c.requestId === requestId)) return view;
      const card: IncomingCard = {
        requestId,
        peerId: s(e.peerId, 64),
        from: s(e.from, 40) || "A Pengu friend",
        kind: s(e.kind, 16),
        question: s(e.question),
        options: list(e.options),
        expiresAt: Date.parse(s(e.expiresAt, 40)) || now + 60_000,
      };
      return { ...view, cards: [...view.cards, card], moment: { kind: "visitor", requestId, from: card.from, at: now } };
    }
    case "peer.closed": {
      const cards = view.cards.filter((c) => c.requestId !== e.requestId);
      return cards.length === view.cards.length ? view : { ...view, cards };
    }
    case "peer.delivery": {
      const id = s(e.id, 64);
      if (!id || e.replyTo) return view; // answers we sent are tracked by peer.closed
      const status = e.status as OutgoingStatus;
      const existing = view.outgoing.find((o) => o.id === id);
      const request = (e.request ?? {}) as Record<string, unknown>;
      const next: Outgoing = existing
        ? { ...existing, status: existing.status === "answered" ? "answered" : status }
        : { id, peerId: s(e.peerId, 64), to: s(e.to, 40), question: s(request.question), options: list(request.options), status, kind: s(e.kind, 16) || undefined, at: now };
      const outgoing = existing ? view.outgoing.map((o) => (o.id === id ? next : o)) : [...view.outgoing, next].slice(-20);
      // The pet leaves only on a real delivery: the other Pengu acknowledged it.
      const moment: PeerMoment | undefined =
        status === "received" && existing?.status !== "received" ? { kind: "left", id, to: next.to, at: now } : view.moment;
      return { ...view, outgoing, moment };
    }
    case "peer.answered": {
      const id = s(e.requestId, 64);
      const answer = typeof e.answer === "string" ? e.answer.slice(0, 60) : undefined;
      const from = s(e.from, 40) || "Your friend";
      const result = answerLine(s(e.kind, 16), from, answer, e.declined === true);
      const outgoing = view.outgoing.map((o) => (o.id === id ? { ...o, status: "answered" as const, answer, result } : o));
      if (!outgoing.some((o) => o.id === id)) {
        outgoing.push({ id, peerId: s(e.peerId, 64), to: from, question: s(e.question), options: [], status: "answered", answer, result, kind: s(e.kind, 16), at: now });
      }
      return { ...view, outgoing: outgoing.slice(-20), moment: { kind: "answered", id, from, answer, line: result, at: now } };
    }
    default:
      return view;
  }
}

/** Cards still worth showing. */
export function openCards(view: PeerView, now = Date.now()): IncomingCard[] {
  return view.cards.filter((c) => c.expiresAt > now);
}
