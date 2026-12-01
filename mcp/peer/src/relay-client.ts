import { EventEmitter } from "node:events";
import { randomBytes } from "node:crypto";
import WebSocket from "ws";
import type { Role } from "./crypto.js";

export type RelayAck = "forwarded" | "queued";

export class RelayError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

export interface RelayClientOptions {
  url: string;
  roomId: string;
  role: Role;
  token: string;
  ackTimeoutMs?: number;
}

/**
 * One connection per paired peer. Connects OUT to the relay (no IPs typed,
 * no inbound ports). Reconnects with backoff. Emits:
 *   "frame"  (mid, d)         ciphertext from the other side
 *   "state"  ({connected, peerOnline})
 *   "fatal"  (reason)         auth failed; will not retry
 */
export class RelayClient extends EventEmitter {
  private ws?: WebSocket;
  private stopped = false;
  private attempt = 0;
  private timer?: NodeJS.Timeout;
  private ready = false;
  peerOnline = false;
  private pending = new Map<
    string,
    { resolve: (a: RelayAck) => void; reject: (e: Error) => void; t: NodeJS.Timeout }
  >();

  constructor(private readonly o: RelayClientOptions) {
    super();
  }

  get connected(): boolean {
    return this.ready;
  }

  start(): void {
    this.stopped = false;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.failPending("closed");
    this.ws?.close(1000);
    this.ws = undefined;
    this.ready = false;
  }

  private open(): void {
    const ws = new WebSocket(this.o.url, { maxPayload: 16 * 1024, handshakeTimeout: 8000 });
    this.ws = ws;

    ws.on("open", () => {
      ws.send(
        JSON.stringify({ t: "hello", room: this.o.roomId, role: this.o.role, token: this.o.token }),
      );
    });

    ws.on("message", (raw, isBinary) => {
      if (isBinary) return;
      let f: any;
      try {
        f = JSON.parse(raw.toString("utf8"));
      } catch {
        return;
      }
      switch (f?.t) {
        case "ready":
          this.ready = true;
          this.attempt = 0;
          this.peerOnline = !!f.peerOnline;
          this.emitState();
          break;
        case "peer":
          this.peerOnline = !!f.online;
          this.emitState();
          break;
        case "msg":
          if (typeof f.mid === "string" && typeof f.d === "string") this.emit("frame", f.mid, f.d);
          break;
        case "ack": {
          const p = this.pending.get(f.mid);
          if (!p) break;
          clearTimeout(p.t);
          this.pending.delete(f.mid);
          if (f.status === "rejected") p.reject(new RelayError(String(f.reason ?? "rejected")));
          else p.resolve(f.status);
          break;
        }
        default:
          break;
      }
    });

    ws.on("close", (code) => {
      if (this.ws === ws) this.ws = undefined;
      const wasReady = this.ready;
      this.ready = false;
      this.peerOnline = false;
      this.failPending("relay_offline");
      if (wasReady) this.emitState();
      if (this.stopped) return;
      if (code === 4401) {
        this.stopped = true;
        this.emit("fatal", "relay_auth_failed");
        return;
      }
      if (code === 4000) return; // replaced by another instance of us
      this.schedule();
    });

    ws.on("error", () => {
      /* close follows */
    });
  }

  private schedule(): void {
    const delay = Math.min(10_000, 500 * 2 ** this.attempt++) + Math.random() * 250;
    this.timer = setTimeout(() => !this.stopped && this.open(), delay);
  }

  private emitState(): void {
    this.emit("state", { connected: this.ready, peerOnline: this.peerOnline });
  }

  private failPending(code: string): void {
    for (const [mid, p] of this.pending) {
      clearTimeout(p.t);
      p.reject(new RelayError(code));
      this.pending.delete(mid);
    }
  }

  /** Resolves with the relay's ack. Rejects with RelayError. */
  send(d: string): Promise<RelayAck> {
    if (!this.ready || !this.ws) return Promise.reject(new RelayError("relay_offline"));
    const mid = randomBytes(16).toString("hex");
    return new Promise<RelayAck>((resolve, reject) => {
      const t = setTimeout(() => {
        this.pending.delete(mid);
        reject(new RelayError("ack_timeout"));
      }, this.o.ackTimeoutMs ?? 5000);
      this.pending.set(mid, { resolve, reject, t });
      this.ws!.send(JSON.stringify({ t: "msg", mid, d }), (err) => {
        if (err) {
          clearTimeout(t);
          this.pending.delete(mid);
          reject(new RelayError("send_failed"));
        }
      });
    });
  }
}
