import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";

export type Role = "a" | "b";
export type Direction = "a2b" | "b2a";

export const SECRET_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const SALT = "pengu-peer-v1";

export interface PairKeys {
  /** 32 hex chars. Derived, so the invite can carry it and we can verify it. */
  roomId: string;
  /** 64 hex chars. Presented to the relay to prove membership. Not the secret. */
  relayToken: string;
  sendKey: Buffer;
  recvKey: Buffer;
  sendDir: Direction;
  recvDir: Direction;
}

function hk(secret: Buffer, info: string, len: number): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, SALT, info, len));
}

export function newSecret(): Buffer {
  return randomBytes(SECRET_BYTES);
}

/**
 * Everything is derived one-way from the 256-bit secret. The relay learns
 * roomId and relayToken but cannot go back to the secret or the keys.
 */
export function deriveKeys(secret: Buffer, role: Role): PairKeys {
  if (secret.length !== SECRET_BYTES) throw new Error("secret must be 32 bytes");
  const keyAB = hk(secret, "pengu-peer/v1/key/a2b", 32);
  const keyBA = hk(secret, "pengu-peer/v1/key/b2a", 32);
  return {
    roomId: hk(secret, "pengu-peer/v1/room-id", 16).toString("hex"),
    relayToken: hk(secret, "pengu-peer/v1/relay-token", 32).toString("hex"),
    sendKey: role === "a" ? keyAB : keyBA,
    recvKey: role === "a" ? keyBA : keyAB,
    sendDir: role === "a" ? "a2b" : "b2a",
    recvDir: role === "a" ? "b2a" : "a2b",
  };
}

export const aad = (roomId: string, dir: Direction): Buffer =>
  Buffer.from(`pengu-peer/v1|${roomId}|${dir}`, "utf8");

/** Output layout: nonce(12) || ciphertext || tag(16), base64. */
export function encrypt(key: Buffer, aadBytes: Buffer, plaintext: Buffer): string {
  const nonce = randomBytes(NONCE_BYTES);
  const c = createCipheriv("chacha20-poly1305", key, nonce, { authTagLength: TAG_BYTES });
  c.setAAD(aadBytes, { plaintextLength: plaintext.length });
  const ct = Buffer.concat([c.update(plaintext), c.final()]);
  return Buffer.concat([nonce, ct, c.getAuthTag()]).toString("base64");
}

/** Throws on any tampering, wrong key, wrong direction or wrong room. */
export function decrypt(key: Buffer, aadBytes: Buffer, b64: string): Buffer {
  const buf = Buffer.from(b64, "base64");
  if (buf.length < NONCE_BYTES + TAG_BYTES) throw new Error("short frame");
  const nonce = buf.subarray(0, NONCE_BYTES);
  const tag = buf.subarray(buf.length - TAG_BYTES);
  const ct = buf.subarray(NONCE_BYTES, buf.length - TAG_BYTES);
  const d = createDecipheriv("chacha20-poly1305", key, nonce, { authTagLength: TAG_BYTES });
  d.setAAD(aadBytes, { plaintextLength: ct.length });
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}
