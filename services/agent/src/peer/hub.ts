/**
 * owner: M1 (agent wiring) with M4 (mcp/peer)
 * purpose: Pengu Meets Pengu bridge between mcp/peer and the desktop UI.
 *
 * - Polls peer_poll every 2 s directly. This never goes through the model.
 * - Turns peer events into peer.* UI events. Text from a friend is copied field by
 *   field, length-capped, and marked untrusted. It never enters a prompt.
 * - Answers and user-typed requests go through runtime.handleDirectToolCall:
 *   same gate, same exact preview, same approval token, no model.
 */

import type {
  PeerDeliveryStatus,
  PeerFriend,
  PeerIncomingServerEvent,
  PeerKind,
  ServerEvent,
  ToolCallResult,
} from "@pengu/contracts";
import type { McpToolRegistry } from "../mcp/registry.js";
import type { AgentRuntimeLoop } from "../runtime/loop.js";

export interface PeerHubOptions {
  registry: McpToolRegistry;
  runtime: Pick<AgentRuntimeLoop, "handleDirectToolCall">;
  emit: (event: ServerEvent) => void;
  /** Privacy Mode turns every peer feature off. */
  privacy: () => boolean;
  intervalMs?: number;
  now?: () => number;
}

export class PeerUserError extends Error {}

const KINDS: readonly PeerKind[] = ["ask", "meet", "nudge"];
const isKind = (k: unknown): k is PeerKind => typeof k === "string" && (KINDS as readonly string[]).includes(k);
const str = (v: unknown, max: number): string | undefined =>
  typeof v === "string" ? v.slice(0, max) : undefined;
const strs = (v: unknown, max: number, n: number): string[] | undefined =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, n).map((x) => x.slice(0, max)) : undefined;
/** One card shape for every kind: ask question/options, meet title/slots, nudge text. */
function cardOf(kind: PeerKind, payload: Record<string, unknown>): { question?: string; options?: string[] } {
  if (kind === "meet") return { question: str(payload.title, 100), options: strs(payload.slots, 60, 3) };
  if (kind === "nudge") return { question: str(payload.text, 140), options: [] };
  return { question: str(payload.question, 200), options: strs(payload.options, 60, 4) };
}
const iso = (ms: unknown): string =>
  typeof ms === "number" && Number.isFinite(ms) ? new Date(ms).toISOString() : new Date(0).toISOString();

/** Friendly text for mcp/peer error codes. Never includes peer content. */
const ERROR_TEXT: Record<string, string> = {
  bad_relay_url: "That relay address is not valid. Use ws://host:port or wss://host.",
  invite_invalid: "That invite is not valid. Ask your friend to copy it again.",
  duplicate_pairing: "You are already paired with this friend.",
  unknown_peer: "That friend is not paired any more.",
  relay_offline: "The relay is not reachable right now. Try again in a moment.",
  disabled_in_privacy_mode: "Pengu friends are off in Privacy Mode.",
  invalid_message: "That message is not allowed. Use a short question with 2 to 4 different options, 1 to 3 different times, or a short nudge.",
  already_answered: "That request was already answered.",
  request_expired: "That request has expired.",
};

function toolError(res: ToolCallResult): string {
  const raw = res.error?.message ?? "";
  try {
    const code = (JSON.parse(raw) as { error?: string }).error ?? "";
    return ERROR_TEXT[code] ?? "Pengu friends could not do that.";
  } catch {
    return "Pengu friends could not do that.";
  }
}

export class PeerHub {
  private readonly registry: McpToolRegistry;
  private readonly runtime: PeerHubOptions["runtime"];
  private readonly emit: (event: ServerEvent) => void;
  private readonly privacy: () => boolean;
  private readonly intervalMs: number;
  private readonly now: () => number;
  private timer: NodeJS.Timeout | null = null;
  private polling = false;
  private friends: PeerFriend[] = [];
  private readonly open = new Map<string, PeerIncomingServerEvent>();
  private readonly pendingReplies = new Map<string, string>();

  constructor(o: PeerHubOptions) {
    this.registry = o.registry;
    this.runtime = o.runtime;
    this.emit = o.emit;
    this.privacy = o.privacy;
    this.intervalMs = o.intervalMs ?? 2000;
    this.now = o.now ?? Date.now;
  }

  /** True when the peer MCP server is running and registered. */
  available(): boolean {
    return this.registry.isServerConnected("peer") && this.registry.getTool("peer_poll") !== undefined;
  }

  async start(): Promise<void> {
    if (!this.available() || this.timer) return;
    await this.refreshFriends(false);
    await this.loadInbox();
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Current friends and open cards, for a client that just connected. */
  snapshot(): ServerEvent[] {
    return [this.listEvent(), ...[...this.open.values()].filter((c) => Date.parse(c.expiresAt) > this.now())];
  }

  // ---- polling --------------------------------------------------------------

  async tick(): Promise<void> {
    if (this.polling || !this.available()) return;
    if (this.privacy()) return; // events wait in mcp/peer until Privacy Mode is off
    this.polling = true;
    try {
      this.expireCards();
      const res = await this.registry.invokeTool("peer_poll", {});
      if (!res.ok) return;
      const events = (res.data as { events?: unknown } | undefined)?.events;
      if (!Array.isArray(events)) return;
      let listChanged = false;
      for (const e of events) {
        if (!e || typeof e !== "object") continue;
        listChanged = this.handle(e as Record<string, unknown>) || listChanged;
      }
      if (listChanged) await this.refreshFriends(true);
    } finally {
      this.polling = false;
    }
  }

  /** Returns true when the friends list should be refreshed. */
  private handle(e: Record<string, unknown>): boolean {
    const peerId = str(e.peerId, 64) ?? "";
    const from = this.label(peerId);
    switch (e.type) {
      case "incoming": {
        const env = (e.envelope ?? {}) as Record<string, unknown>;
        const payload = (env.payload ?? {}) as Record<string, unknown>;
        const requestId = str(env.id, 64);
        if (!requestId || !isKind(env.kind)) return false;
        const card: PeerIncomingServerEvent = {
          type: "peer.incoming",
          untrusted: true,
          requestId,
          peerId,
          from,
          kind: env.kind,
          ...cardOf(env.kind, payload),
          expiresAt: iso(env.expiresAt),
        };
        this.open.set(requestId, card);
        this.emit(card);
        return false;
      }
      case "answered": {
        const env = (e.envelope ?? {}) as Record<string, unknown>;
        const payload = (env.payload ?? {}) as Record<string, unknown>;
        const request = (e.request ?? {}) as Record<string, unknown>;
        const requestId = str(e.replyTo, 64);
        if (!requestId || !isKind(env.kind)) return false;
        const choice = typeof payload.choice === "number" ? payload.choice : undefined;
        const declined = payload.decline === true;
        // The answer text comes from OUR request's options, not from the peer.
        const options = strs(request.options, 60, 4) ?? [];
        this.emit({
          type: "peer.answered",
          untrusted: true,
          peerId,
          from,
          requestId,
          kind: env.kind,
          choice,
          answer: choice !== undefined ? options[choice] : undefined,
          ...(declined ? { declined } : {}),
          question: str(request.question, 200),
        });
        return false;
      }
      case "delivery": {
        const id = str(e.id, 64);
        const status = e.status as PeerDeliveryStatus;
        if (!id || !["sent", "queued", "received", "failed"].includes(status)) return false;
        const replyTo = str(e.replyTo, 64);
        const request = e.request as Record<string, unknown> | undefined;
        const answer = replyTo ? this.pendingReplies.get(replyTo) : undefined;
        this.emit({
          type: "peer.delivery",
          peerId,
          to: from,
          id,
          status,
          kind: isKind(e.kind) ? e.kind : undefined,
          replyTo,
          request: request ? { question: str(request.question, 200), options: strs(request.options, 60, 4) } : undefined,
          answer,
          reason: str(e.reason, 40),
        });
        if (replyTo) this.pendingReplies.delete(replyTo);
        if (replyTo && (status === "sent" || status === "queued") && this.open.delete(replyTo)) {
          this.emit({ type: "peer.closed", requestId: replyTo, reason: "answered" });
        }
        return false;
      }
      case "rejected":
        this.emit({ type: "peer.rejected", peerId, from, reason: str(e.reason, 40) ?? "rejected" });
        return false;
      case "presence":
      case "relay":
        return true;
      default:
        return false;
    }
  }

  private expireCards(): void {
    const now = this.now();
    for (const [id, card] of this.open) {
      if (Date.parse(card.expiresAt) <= now) {
        this.open.delete(id);
        this.pendingReplies.delete(id);
        this.emit({ type: "peer.closed", requestId: id, reason: "expired" });
      }
    }
  }

  private async loadInbox(): Promise<void> {
    const res = await this.registry.invokeTool("peer_inbox", {});
    const items = res.ok ? (res.data as { items?: unknown } | undefined)?.items : undefined;
    if (!Array.isArray(items)) return;
    for (const raw of items) {
      const i = (raw ?? {}) as Record<string, unknown>;
      const requestId = str(i.id, 64);
      const peerId = str(i.peerId, 64) ?? "";
      if (!requestId || !isKind(i.kind)) continue;
      this.open.set(requestId, {
        type: "peer.incoming",
        untrusted: true,
        requestId,
        peerId,
        from: this.label(peerId),
        kind: i.kind,
        question: str(i.question, 200),
        options: strs(i.options, 60, 4) ?? [],
        expiresAt: iso(i.expiresAt),
      });
    }
  }

  // ---- friends --------------------------------------------------------------

  private label(peerId: string): string {
    return this.friends.find((f) => f.peerId === peerId)?.label ?? "A Pengu friend";
  }

  private listEvent(): ServerEvent {
    if (!this.available()) {
      return { type: "peer.list", enabled: false, reason: "The Pengu friends service is not running.", friends: [] };
    }
    if (this.privacy()) {
      return { type: "peer.list", enabled: false, reason: "Pengu friends are off in Privacy Mode.", friends: [] };
    }
    return { type: "peer.list", enabled: true, friends: this.friends };
  }

  async refreshFriends(broadcast: boolean): Promise<ServerEvent> {
    if (this.available() && !this.privacy()) {
      const res = await this.registry.invokeTool("peer_list", {});
      const peers = res.ok ? (res.data as { peers?: unknown } | undefined)?.peers : undefined;
      if (Array.isArray(peers)) {
        this.friends = peers.map((raw) => {
          const p = (raw ?? {}) as Record<string, unknown>;
          return {
            peerId: str(p.peerId, 64) ?? "",
            label: str(p.label, 40) ?? "Pengu friend",
            online: p.online === true,
            relayConnected: p.relayConnected === true,
          };
        });
      }
    }
    const ev = this.listEvent();
    if (broadcast) this.emit(ev);
    return ev;
  }

  // ---- commands from the UI ---------------------------------------------------

  private guard(): void {
    if (!this.available()) throw new PeerUserError("The Pengu friends service is not running.");
    if (this.privacy()) throw new PeerUserError("Pengu friends are off in Privacy Mode.");
  }

  async createInvite(relayUrl: string, label: string): Promise<ServerEvent> {
    this.guard();
    const res = await this.registry.invokeTool("peer_pair_create", { relayUrl, label });
    if (!res.ok) throw new PeerUserError(toolError(res));
    const d = res.data as { invite?: unknown; peerId?: unknown };
    await this.refreshFriends(true);
    return { type: "peer.invite", peerId: String(d.peerId ?? ""), label, invite: String(d.invite ?? "") };
  }

  async acceptInvite(invite: string, label: string): Promise<ServerEvent> {
    this.guard();
    const res = await this.registry.invokeTool("peer_pair_accept", { invite: invite.trim(), label });
    if (!res.ok) throw new PeerUserError(toolError(res));
    const d = res.data as { peerId?: unknown };
    await this.refreshFriends(true);
    return { type: "peer.invite", peerId: String(d.peerId ?? ""), label };
  }

  async remove(peerId: string): Promise<void> {
    this.guard();
    const res = await this.registry.invokeTool("peer_remove", { peerId });
    if (!res.ok) throw new PeerUserError(toolError(res));
    for (const [id, card] of this.open) {
      if (card.peerId === peerId) {
        this.open.delete(id);
        this.emit({ type: "peer.closed", requestId: id, reason: "removed" });
      }
    }
    await this.refreshFriends(true);
  }

  async dismiss(requestId: string): Promise<void> {
    this.guard();
    await this.registry.invokeTool("peer_dismiss", { requestId });
    this.pendingReplies.delete(requestId);
    if (this.open.delete(requestId)) this.emit({ type: "peer.closed", requestId, reason: "dismissed" });
  }

  /** The user picked an answer on a card. Starts a gate-approved, model-free send. */
  async reply(input: { peerId: string; requestId: string; kind: PeerKind; choice?: number; decline?: boolean }): Promise<string> {
    this.guard();
    const card = this.open.get(input.requestId);
    if (!card || card.peerId !== input.peerId || card.kind !== input.kind) {
      throw new PeerUserError("That request is no longer open.");
    }
    let payload: Record<string, unknown>;
    if (input.decline === true) {
      if (card.kind === "ask") throw new PeerUserError("Pick one of the offered answers.");
      payload = { decline: true };
    } else if (card.kind === "nudge") {
      payload = { ack: true };
    } else {
      const choice = input.choice;
      if (choice === undefined || !Number.isInteger(choice) || choice < 0 || choice >= (card.options?.length ?? 0)) {
        throw new PeerUserError(card.kind === "meet" ? "Pick one of the suggested times." : "Pick one of the offered answers.");
      }
      payload = { choice };
    }
    const answer = input.decline === true
      ? "Declined"
      : card.kind === "nudge"
        ? "On it"
        : card.options?.[input.choice ?? -1];
    if (answer !== undefined) this.pendingReplies.set(input.requestId, answer.slice(0, 60));
    return this.runtime.handleDirectToolCall({
      // No peer text here: task requests and summaries can reach the model later as history.
      request: `Answer ${card.from}'s Pengu`,
      tool: "peer_send",
      args: { peerId: input.peerId, kind: input.kind, replyTo: input.requestId, payload },
      summary: `Answer ${card.from}'s request`,
    });
  }

  /** The user typed their own request in the Friends panel. */
  async send(input: { peerId: string; kind: PeerKind; payload: unknown }): Promise<string> {
    this.guard();
    const friend = this.friends.find((f) => f.peerId === input.peerId);
    if (!friend) throw new PeerUserError(ERROR_TEXT.unknown_peer!);
    if (!isKind(input.kind)) throw new PeerUserError(ERROR_TEXT.invalid_message!);
    return this.runtime.handleDirectToolCall({
      request: `Send a request to ${friend.label}`,
      tool: "peer_send",
      args: { peerId: input.peerId, kind: input.kind, payload: input.payload },
      summary: `Send a request to ${friend.label}`,
    });
  }
}
