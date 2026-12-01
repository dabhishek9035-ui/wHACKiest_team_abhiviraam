import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Kind } from "./envelope.js";
import type { Role } from "./crypto.js";

/**
 * Protects the state file at rest (it contains pairing secrets).
 * Part 1 ships a dev implementation. Swap in a DPAPI-backed one on Windows
 * (same approach as your OAuth tokens) without touching anything else.
 */
export interface Protector {
  readonly name: string;
  protect(plain: Buffer): Buffer;
  unprotect(blob: Buffer): Buffer;
}

/** DEV ONLY: no encryption. The file is created with 0600 permissions. */
export class PlainProtector implements Protector {
  readonly name = "plain-dev";
  protect(b: Buffer): Buffer {
    return b;
  }
  unprotect(b: Buffer): Buffer {
    return b;
  }
}

export interface PeerRecord {
  peerId: string;
  label: string;
  role: Role;
  relayUrl: string;
  roomId: string;
  secretB64: string;
  createdAt: number;
  /** Last seq we sent. Persisted so a restart never reuses a seq. */
  sendSeq: number;
  /** Highest seq accepted from the peer. */
  lastRecvSeq: number;
  /** Recently seen ids (ring), a second replay guard. */
  seenIds: string[];
}

/** A request we sent and are waiting on. */
export interface OutboxRecord {
  id: string;
  peerId: string;
  kind: Kind;
  question?: string;
  options?: string[];
  expiresAt: number;
  answered: boolean;
}

/** A request we received and the user has not (or has) answered. */
export interface IncomingRecord {
  id: string;
  peerId: string;
  kind: Kind;
  /** Question text kept so a reply approval card can show what is being answered. */
  question?: string;
  options?: string[];
  expiresAt: number;
  answered: boolean;
}

export interface PeerState {
  v: 1;
  peers: Record<string, PeerRecord>;
  outbox: Record<string, OutboxRecord>;
  incoming: Record<string, IncomingRecord>;
  /** Capsules we sent that the other side has not acknowledged yet (Part 3). */
  awaitingReceipt?: Record<string, { peerId: string; expiresAt: number }>;
}

const emptyState = (): PeerState => ({ v: 1, peers: {}, outbox: {}, incoming: {} });

export class StateStore {
  private readonly file: string;
  state: PeerState;

  constructor(
    dir: string,
    private readonly protector: Protector,
  ) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.file = join(dir, "peer-state.bin");
    this.state = this.load();
  }

  private load(): PeerState {
    if (!existsSync(this.file)) return emptyState();
    const plain = this.protector.unprotect(readFileSync(this.file));
    const s = JSON.parse(plain.toString("utf8")) as PeerState;
    if (s.v !== 1) throw new Error("unsupported peer state version");
    return s;
  }

  save(): void {
    const blob = this.protector.protect(Buffer.from(JSON.stringify(this.state), "utf8"));
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, blob, { mode: 0o600 });
    renameSync(tmp, this.file);
    try {
      chmodSync(this.file, 0o600);
    } catch {
      /* not supported on every platform */
    }
  }
}
