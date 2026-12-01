// Wire protocol between a Pengu client (mcp/peer) and the relay.
// The relay never parses `d`; it is opaque base64 ciphertext.

export const ROOM_RE = /^[0-9a-f]{32}$/;
export const TOKEN_RE = /^[0-9a-f]{64}$/;
export const MID_RE = /^[0-9a-f]{32}$/;

export type Role = "a" | "b";

export type ClientFrame =
  | { t: "hello"; room: string; role: Role; token: string }
  | { t: "msg"; mid: string; d: string };

export type ServerFrame =
  | { t: "ready"; peerOnline: boolean }
  | { t: "peer"; online: boolean }
  | { t: "msg"; mid: string; d: string }
  | { t: "ack"; mid: string; status: "forwarded" | "queued" | "rejected"; reason?: string }
  | { t: "error"; code: string };

export const LIMITS = {
  /** Max size of a whole websocket frame in bytes. */
  maxFrameBytes: 16 * 1024,
  /** Max length of the base64 ciphertext field. */
  maxDataChars: 12 * 1024,
  /** Messages held for an offline peer. */
  queueMax: 20,
  queueTtlMs: 5 * 60 * 1000,
  /** Token bucket per connection. */
  burst: 20,
  refillPerSec: 2,
  helloTimeoutMs: 5000,
} as const;

/** Close codes. 4401 means "do not retry". */
export const CLOSE = {
  badHello: 4400,
  authFailed: 4401,
  replaced: 4000,
  roomsFull: 4503,
} as const;
