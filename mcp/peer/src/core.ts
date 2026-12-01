import { EventEmitter } from "node:events";
import { randomBytes } from "node:crypto";
import {
  aad,
  decrypt,
  deriveKeys,
  encrypt,
  newSecret,
  type PairKeys,
  type Role,
} from "./crypto.js";
import {
  checkEnvelope,
  decodeEnvelope,
  DEFAULT_TTL_MS,
  EnvelopeError,
  isSendableKind,
  serializeEnvelope,
  cardText,
  replyFits,
  type Envelope,
  type Kind,
} from "./envelope.js";
import { decodeInvite, encodeInvite, InviteError, validRelayUrl } from "./invite.js";
import { RelayClient, RelayError } from "./relay-client.js";
import {
  PlainProtector,
  StateStore,
  type IncomingRecord,
  type PeerRecord,
  type Protector,
} from "./store.js";

export type PeerErrorCode =
  | "unknown_peer"
  | "relay_offline"
  | "invalid_message"
  | "unknown_request"
  | "already_answered"
  | "request_expired"
  | "bad_choice"
  | "bad_relay_url"
  | "duplicate_pairing"
  | "invite_invalid"
  | "rejected_by_relay";

export class PeerError extends Error {
  constructor(
    public code: PeerErrorCode,
    detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
  }
}

/** What we sent, echoed back in our own events so the UI can show it. Local, trusted text. */
export interface OwnRequest {
  question?: string;
  options?: string[];
}

/**
 * Events the agent polls. Content inside `incoming` and `answered` envelopes is
 * untrusted DATA from another person.
 *
 * delivery.status:
 *   sent     the relay forwarded it to the other laptop
 *   queued   the relay holds it until the other laptop connects
 *   received the other mcp/peer accepted it (a real end-to-end receipt)
 *   failed   it never left this laptop
 */
export type PeerEvent =
  | { type: "incoming"; peerId: string; envelope: Envelope }
  | { type: "answered"; peerId: string; replyTo: string; envelope: Envelope; request?: OwnRequest }
  | {
      type: "delivery";
      peerId: string;
      id: string;
      status: "sent" | "queued" | "received" | "failed";
      kind?: Kind;
      replyTo?: string;
      request?: OwnRequest;
      reason?: string;
    }
  | { type: "rejected"; peerId: string; reason: string }
  | { type: "presence"; peerId: string; online: boolean }
  | { type: "relay"; peerId: string; status: "auth_failed" };

/** An open request someone sent us, for rebuilding cards after a restart. Untrusted text. */
export interface InboxItem {
  id: string;
  peerId: string;
  peerLabel: string;
  kind: Kind;
  question?: string;
  options?: string[];
  expiresAt: number;
}

export interface PeerSummary {
  peerId: string;
  label: string;
  role: Role;
  relayConnected: boolean;
  online: boolean;
  pendingIncoming: number;
}

export interface SendInput {
  peerId: string;
  kind: string;
  replyTo?: string;
  payload: unknown;
  ttlMs?: number;
}

export interface SendPreview {
  peerId: string;
  peerLabel: string;
  kind: Kind;
  replyTo?: string;
  payload: unknown;
  ttlMs: number;
  replyContext?: { question?: string | undefined; options?: string[] | undefined };
}

export interface PeerCoreOptions {
  dir: string;
  protector?: Protector;
  now?: () => number;
  /** Never log message content. */
  log?: (line: string) => void;
}

const MAX_PENDING_PER_PEER = 20;
const MAX_REQUESTS_PER_MIN = 10;
const SEEN_RING = 256;
const MAX_EVENTS = 500;

interface Runtime {
  client: RelayClient;
  keys: PairKeys;
  recvTimes: number[];
}

export class PeerCore extends EventEmitter {
  private readonly store: StateStore;
  private readonly rt = new Map<string, Runtime>();
  private readonly events: PeerEvent[] = [];
  private readonly now: () => number;
  private readonly log: (l: string) => void;
  private started = false;

  constructor(opts: PeerCoreOptions) {
    super();
    this.now = opts.now ?? Date.now;
    this.log = opts.log ?? (() => {});
    this.store = new StateStore(opts.dir, opts.protector ?? new PlainProtector());
    this.prune();
  }

  // ---- lifecycle -----------------------------------------------------------

  start(): void {
    this.started = true;
    for (const p of Object.values(this.store.state.peers)) this.connect(p);
  }

  close(): void {
    this.started = false;
    for (const r of this.rt.values()) r.client.stop();
    this.rt.clear();
    this.store.save();
  }

  // ---- pairing -------------------------------------------------------------

  /** Person A: make an invite and wait in the room. Share the string directly. */
  createInvite(input: { relayUrl: string; label: string }): { invite: string; peerId: string } {
    if (!validRelayUrl(input.relayUrl)) throw new PeerError("bad_relay_url");
    const secret = newSecret();
    const keys = deriveKeys(secret, "a");
    const rec = this.addPeer("a", input.relayUrl, secret, input.label);
    return {
      invite: encodeInvite({ relayUrl: input.relayUrl, roomId: keys.roomId, secret }),
      peerId: rec.peerId,
    };
  }

  /** Person B: paste the invite string. */
  acceptInvite(input: { invite: string; label: string }): { peerId: string } {
    let inv;
    try {
      inv = decodeInvite(input.invite);
    } catch (e) {
      if (e instanceof InviteError) throw new PeerError("invite_invalid", e.message);
      throw e;
    }
    const rec = this.addPeer("b", inv.relayUrl, inv.secret, input.label);
    return { peerId: rec.peerId };
  }

  private addPeer(role: Role, relayUrl: string, secret: Buffer, label: string): PeerRecord {
    const keys = deriveKeys(secret, role);
    const peerId = keys.roomId.slice(0, 12);
    if (this.store.state.peers[peerId]) throw new PeerError("duplicate_pairing");
    const rec: PeerRecord = {
      peerId,
      label: cleanLabel(label),
      role,
      relayUrl,
      roomId: keys.roomId,
      secretB64: secret.toString("base64"),
      createdAt: this.now(),
      sendSeq: 0,
      lastRecvSeq: 0,
      seenIds: [],
    };
    this.store.state.peers[peerId] = rec;
    this.store.save();
    if (this.started) this.connect(rec);
    return rec;
  }

  removePeer(peerId: string): void {
    const rt = this.rt.get(peerId);
    rt?.client.stop();
    this.rt.delete(peerId);
    delete this.store.state.peers[peerId];
    for (const [k, v] of Object.entries(this.store.state.outbox)) if (v.peerId === peerId) delete this.store.state.outbox[k];
    for (const [k, v] of Object.entries(this.store.state.incoming)) if (v.peerId === peerId) delete this.store.state.incoming[k];
    this.store.save();
  }

  list(): PeerSummary[] {
    return Object.values(this.store.state.peers).map((p) => {
      const r = this.rt.get(p.peerId);
      return {
        peerId: p.peerId,
        label: p.label,
        role: p.role,
        relayConnected: !!r?.client.connected,
        online: !!r?.client.peerOnline,
        pendingIncoming: Object.values(this.store.state.incoming).filter(
          (i) => i.peerId === p.peerId && !i.answered,
        ).length,
      };
    });
  }

  // ---- sending -------------------------------------------------------------

  /**
   * Runs every check `send` would run, without sending or changing anything.
   * The approval card (peer_preview) is built from this, so what the user
   * approves is exactly what would be validated and sent.
   */
  previewSend(input: SendInput): SendPreview {
    const { rec, kind, incomingRec, now } = this.checkSend(input);
    const { env, ttl } = this.buildEnvelope(input, kind, 1, now);
    return {
      peerId: rec.peerId,
      peerLabel: rec.label,
      kind,
      ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      payload: env.payload,
      ttlMs: ttl,
      ...(incomingRec
        ? { replyContext: { question: incomingRec.question, options: incomingRec.options } }
        : {}),
    };
  }

  private checkSend(input: SendInput) {
    const rec = this.store.state.peers[input.peerId];
    const rt = this.rt.get(input.peerId);
    if (!rec || !rt) throw new PeerError("unknown_peer");
    if (!isSendableKind(input.kind)) throw new PeerError("invalid_message", "unknown kind");
    const kind: Kind = input.kind;
    const now = this.now();

    // Reply rules: must answer a real, open, unexpired request from this peer.
    let incomingRec: IncomingRecord | undefined;
    if (input.replyTo) {
      incomingRec = this.store.state.incoming[input.replyTo];
      if (!incomingRec || incomingRec.peerId !== rec.peerId || incomingRec.kind !== kind)
        throw new PeerError("unknown_request");
      if (incomingRec.answered) throw new PeerError("already_answered");
      if (incomingRec.expiresAt <= now) throw new PeerError("request_expired");
      if (!replyFits(kind, input.payload, incomingRec.options)) throw new PeerError("bad_choice");
    }
    return { rec, rt, kind, incomingRec, now };
  }

  /** Validates with the exact receiver rules. Throws PeerError("invalid_message"). */
  private buildEnvelope(input: SendInput, kind: Kind, seq: number, now: number) {
    const ttl = Math.min(Math.max(input.ttlMs ?? DEFAULT_TTL_MS, 1000), 24 * 3600 * 1000);
    const id = randomBytes(16).toString("hex");
    const candidate = {
      v: 1 as const,
      id,
      seq,
      kind,
      ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      sentAt: now,
      expiresAt: now + ttl,
      payload: input.payload,
    };
    try {
      const env = checkEnvelope(decodeEnvelope(Buffer.from(JSON.stringify(candidate))), now);
      return { env, bytes: serializeEnvelope(env), id, ttl };
    } catch (e) {
      if (e instanceof EnvelopeError) throw new PeerError("invalid_message", e.message);
      throw e;
    }
  }

  /**
   * Builds, validates, encrypts and sends one capsule.
   * Approval is NOT checked here. The MCP tool wrapper (server.ts) verifies
   * the approval token before calling this.
   */
  async send(input: SendInput): Promise<{ id: string; status: "sent" | "queued" }> {
    const { rec, rt, kind, incomingRec, now } = this.checkSend(input);
    const seq = rec.sendSeq + 1;
    const { env, bytes, id } = this.buildEnvelope(input, kind, seq, now);

    rec.sendSeq = seq; // burn the seq before the network call
    this.store.save();

    const wire = encrypt(rt.keys.sendKey, aad(rt.keys.roomId, rt.keys.sendDir), bytes);
    let ack;
    try {
      ack = await rt.client.send(wire);
    } catch (e) {
      const reason = e instanceof RelayError ? e.code : "send_failed";
      this.emitEvent({ type: "delivery", peerId: rec.peerId, id, status: "failed", reason });
      throw new PeerError(reason === "relay_offline" ? "relay_offline" : "rejected_by_relay", reason);
    }

    let request: OwnRequest | undefined;
    if (input.replyTo && incomingRec) {
      incomingRec.answered = true;
    } else {
      const p = cardText(kind, env.payload);
      request = { question: p.question, options: p.options };
      this.store.state.outbox[id] = {
        id,
        peerId: rec.peerId,
        kind,
        question: p.question,
        options: p.options,
        expiresAt: env.expiresAt,
        answered: false,
      };
    }
    this.awaiting()[id] = { peerId: rec.peerId, expiresAt: env.expiresAt };
    this.store.save();

    const status = ack === "forwarded" ? "sent" : "queued";
    this.emitEvent({
      type: "delivery",
      peerId: rec.peerId,
      id,
      status,
      kind,
      ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      ...(request ? { request } : {}),
    });
    return { id, status };
  }

  /** Open requests from friends. Used to rebuild cards after a restart. Untrusted text. */
  inbox(): InboxItem[] {
    this.prune();
    const now = this.now();
    return Object.values(this.store.state.incoming)
      .filter((i) => !i.answered && i.expiresAt > now && this.store.state.peers[i.peerId])
      .map((i) => ({
        id: i.id,
        peerId: i.peerId,
        peerLabel: this.store.state.peers[i.peerId]!.label,
        kind: i.kind,
        ...(i.question !== undefined ? { question: i.question } : {}),
        ...(i.options !== undefined ? { options: i.options } : {}),
        expiresAt: i.expiresAt,
      }));
  }

  /** The user closed a card without answering. Nothing is sent. */
  dismiss(requestId: string): boolean {
    const rec = this.store.state.incoming[requestId];
    if (!rec || rec.answered) return false;
    rec.answered = true;
    this.store.save();
    return true;
  }

  // ---- receiving -----------------------------------------------------------

  /** Drain and return queued events. This is what the agent will call every 2 s. */
  poll(): PeerEvent[] {
    this.prune();
    return this.events.splice(0, this.events.length);
  }

  /**
   * Handle one ciphertext frame from the relay. Public so tests can inject
   * frames; production code only reaches it through the relay client.
   * Never throws: bad input becomes a "rejected" event.
   */
  ingest(peerId: string, wire: string): void {
    const rec = this.store.state.peers[peerId];
    const rt = this.rt.get(peerId);
    if (!rec || !rt) return;
    const reject = (reason: string) => this.emitEvent({ type: "rejected", peerId, reason });
    const now = this.now();

    let plain: Buffer;
    try {
      plain = decrypt(rt.keys.recvKey, aad(rt.keys.roomId, rt.keys.recvDir), wire);
    } catch {
      return reject("forged_or_corrupt");
    }

    let base;
    try {
      base = decodeEnvelope(plain);
    } catch (e) {
      return reject(e instanceof EnvelopeError ? e.code : "bad_envelope");
    }

    // Replay protection: strictly increasing seq, unseen id. Applies to any
    // authenticated message, even ones we later reject for content.
    if (base.seq <= rec.lastRecvSeq || rec.seenIds.includes(base.id)) return reject("replay");
    rec.lastRecvSeq = base.seq;
    rec.seenIds.push(base.id);
    if (rec.seenIds.length > SEEN_RING) rec.seenIds.splice(0, rec.seenIds.length - SEEN_RING);
    this.store.save();

    let env: Envelope;
    try {
      env = checkEnvelope(base, now);
    } catch (e) {
      return reject(e instanceof EnvelopeError ? e.code : "bad_envelope");
    }

    if (env.kind === "receipt") {
      const waiting = env.replyTo ? this.awaiting()[env.replyTo] : undefined;
      if (!env.replyTo || !waiting || waiting.peerId !== peerId) return reject("unsolicited_receipt");
      delete this.awaiting()[env.replyTo];
      this.store.save();
      this.emitEvent({ type: "delivery", peerId, id: env.replyTo, status: "received" });
      return;
    }

    if (env.replyTo) {
      const out = this.store.state.outbox[env.replyTo];
      if (!out || out.peerId !== peerId || out.kind !== env.kind) return reject("unsolicited_reply");
      if (out.answered) return reject("duplicate_reply");
      if (out.expiresAt <= now) return reject("reply_after_expiry");
      if (!replyFits(env.kind, env.payload, out.options)) return reject("bad_choice");
      out.answered = true;
      this.store.save();
      this.emitEvent({
        type: "answered",
        peerId,
        replyTo: env.replyTo,
        envelope: env,
        ...(out.question !== undefined ? { request: { question: out.question, options: out.options } } : {}),
      });
      this.sendReceipt(peerId, env.id);
      return;
    }

    // New request from the peer: rate limit and cap, then hand to the UI.
    rt.recvTimes = rt.recvTimes.filter((t) => now - t < 60_000);
    if (rt.recvTimes.length >= MAX_REQUESTS_PER_MIN) return reject("rate_limited");
    const pending = Object.values(this.store.state.incoming).filter(
      (i) => i.peerId === peerId && !i.answered,
    ).length;
    if (pending >= MAX_PENDING_PER_PEER) return reject("too_many_pending");
    rt.recvTimes.push(now);

    this.store.state.incoming[env.id] = {
      id: env.id,
      peerId,
      kind: env.kind,
      ...cardText(env.kind, env.payload),
      expiresAt: env.expiresAt,
      answered: false,
    };
    this.store.save();
    this.emitEvent({ type: "incoming", peerId, envelope: env });
    this.sendReceipt(peerId, env.id);
  }

  /**
   * Automatic, content-free acknowledgement. Not a peer_send: it carries no
   * user text and needs no approval. Best effort: if it is lost, the sender
   * simply never sees "received".
   */
  private sendReceipt(peerId: string, ackId: string): void {
    const rec = this.store.state.peers[peerId];
    const rt = this.rt.get(peerId);
    if (!rec || !rt) return;
    const now = this.now();
    const seq = rec.sendSeq + 1;
    let bytes: Buffer;
    try {
      ({ bytes } = this.buildEnvelope(
        { peerId, kind: "receipt", replyTo: ackId, payload: {}, ttlMs: 10 * 60_000 },
        "receipt",
        seq,
        now,
      ));
    } catch {
      return;
    }
    rec.sendSeq = seq;
    this.store.save();
    const wire = encrypt(rt.keys.sendKey, aad(rt.keys.roomId, rt.keys.sendDir), bytes);
    rt.client.send(wire).catch(() => {
      /* best effort */
    });
  }

  private awaiting(): Record<string, { peerId: string; expiresAt: number }> {
    return (this.store.state.awaitingReceipt ??= {});
  }

  // ---- internals -----------------------------------------------------------

  private connect(rec: PeerRecord): void {
    if (this.rt.has(rec.peerId)) return;
    const keys = deriveKeys(Buffer.from(rec.secretB64, "base64"), rec.role);
    const client = new RelayClient({
      url: rec.relayUrl,
      roomId: keys.roomId,
      role: rec.role,
      token: keys.relayToken,
    });
    client.on("frame", (_mid: string, d: string) => this.ingest(rec.peerId, d));
    client.on("state", (s: { peerOnline: boolean }) =>
      this.emitEvent({ type: "presence", peerId: rec.peerId, online: s.peerOnline }),
    );
    client.on("fatal", () => this.emitEvent({ type: "relay", peerId: rec.peerId, status: "auth_failed" }));
    this.rt.set(rec.peerId, { client, keys, recvTimes: [] });
    client.start();
  }

  private emitEvent(e: PeerEvent): void {
    this.events.push(e);
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    this.emit("event", e);
  }

  /** Drop expired request records. Keeps the state file small. */
  private prune(): void {
    const now = this.now();
    let changed = false;
    for (const tbl of [this.store.state.outbox, this.store.state.incoming, this.awaiting()]) {
      for (const [k, v] of Object.entries(tbl)) {
        if (v.expiresAt + 60_000 < now) {
          delete tbl[k];
          changed = true;
        }
      }
    }
    if (changed) this.store.save();
  }
}

function cleanLabel(l: string): string {
  const s = l.replace(/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g, "").trim().slice(0, 40);
  return s || "Pengu friend";
}

