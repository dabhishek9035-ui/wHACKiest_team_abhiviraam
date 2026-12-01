import { deriveKeys, SECRET_BYTES } from "./crypto.js";

const PREFIX = "pengu-invite:v1:";
const MAX_LEN = 1024;

export interface InviteData {
  relayUrl: string;
  roomId: string;
  secret: Buffer;
}

export class InviteError extends Error {}

export function validRelayUrl(u: string): boolean {
  try {
    const url = new URL(u);
    return url.protocol === "ws:" || url.protocol === "wss:";
  } catch {
    return false;
  }
}

export function encodeInvite(i: InviteData): string {
  const json = JSON.stringify({
    v: 1,
    relay: i.relayUrl,
    room: i.roomId,
    k: i.secret.toString("base64url"),
  });
  return PREFIX + Buffer.from(json, "utf8").toString("base64url");
}

export function decodeInvite(s: string): InviteData {
  const t = s.trim();
  if (t.length > MAX_LEN || !t.startsWith(PREFIX)) throw new InviteError("not a Pengu invite");
  let obj: unknown;
  try {
    obj = JSON.parse(Buffer.from(t.slice(PREFIX.length), "base64url").toString("utf8"));
  } catch {
    throw new InviteError("invite is corrupted");
  }
  if (typeof obj !== "object" || obj === null) throw new InviteError("invite is corrupted");
  const o = obj as Record<string, unknown>;
  const keys = Object.keys(o).sort().join(",");
  if (keys !== "k,relay,room,v" || o["v"] !== 1) throw new InviteError("unsupported invite");
  if (typeof o["relay"] !== "string" || !validRelayUrl(o["relay"]))
    throw new InviteError("bad relay URL");
  if (typeof o["k"] !== "string" || typeof o["room"] !== "string")
    throw new InviteError("invite is corrupted");
  const secret = Buffer.from(o["k"], "base64url");
  if (secret.length !== SECRET_BYTES) throw new InviteError("bad secret");
  // The room ID is derived from the secret; reject invites where they disagree.
  if (deriveKeys(secret, "a").roomId !== o["room"]) throw new InviteError("invite mismatch");
  return { relayUrl: o["relay"], roomId: o["room"], secret };
}
