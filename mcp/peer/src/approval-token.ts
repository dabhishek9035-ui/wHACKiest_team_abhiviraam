import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Approval tokens bind ONE approved action to ONE send.
 *
 * Same scheme as the agent gate (services/agent/src/policy/token.ts) and the
 * mcp/local verifier (mcp/local/src/verify-token.ts):
 *
 *   payload  = { approvalId, tool, argsHash, expiresAt }
 *   argsHash = sha256(canonicalJSON(resolvedArgs))
 *   mac      = HMAC-SHA256(PENGU_APPROVAL_SECRET, canonicalJSON(payload))  (lowercase hex)
 *
 * The agent's McpStdioClient puts it in the request `_meta.penguApproval`
 * as { approvalId, tool, argsHash, expiresAt, mac }. It is never a
 * model-visible argument.
 *
 * For peer_send the resolved args are exactly { peerId, kind, replyTo?, payload }.
 * Change one character of any of them and the token no longer matches.
 * A token works once: its approvalId is remembered until it expires.
 */

export const MIN_SECRET_CHARS = 32;
/** The gate's default approval lifetime is 180 s. Anything above this is refused. */
export const MAX_TOKEN_LIFETIME_MS = 10 * 60 * 1000;

export type ApprovalErrorCode =
  | "approval_required"
  | "malformed_token"
  | "bad_signature"
  | "wrong_tool"
  | "args_mismatch"
  | "expired"
  | "bad_lifetime"
  | "replayed";

export class ApprovalError extends Error {
  constructor(public code: ApprovalErrorCode) {
    super(code);
  }
}

/** Fail loudly at startup. A short secret must never "start fine and deny every send". */
export function assertApprovalSecret(secret: string | undefined): string {
  if (!secret || secret.length < MIN_SECRET_CHARS) {
    throw new Error(
      `PENGU_APPROVAL_SECRET must be at least ${MIN_SECRET_CHARS} characters ` +
        `(got ${secret?.length ?? 0}). Generate one with: openssl rand -base64 48`,
    );
  }
  return secret;
}

/** Stable JSON: sorted keys, undefined dropped. Byte-identical to the agent's canonicalJSON. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return "[" + v.map((x) => canonicalJson(x === undefined ? null : x)).join(",") + "]";
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(o[k])).join(",") + "}";
}

const sha256Hex = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
export const hashArgs = (args: unknown): string => sha256Hex(canonicalJson(args));
const macHex = (secret: string, data: string) =>
  createHmac("sha256", secret).update(data, "utf8").digest("hex");

/** The resolved args a peer_send token covers. The gate computes the same object. */
export function resolvedSendArgs(a: {
  peerId: unknown;
  kind: unknown;
  replyTo?: unknown;
  payload: unknown;
}): Record<string, unknown> {
  return { peerId: a.peerId, kind: a.kind, replyTo: a.replyTo ?? undefined, payload: a.payload };
}

/** The token as it arrives in `_meta.penguApproval`. */
export interface ApprovalToken {
  approvalId: string;
  tool: string;
  argsHash: string;
  expiresAt: string | number;
  mac: string;
}

export interface SignInput {
  secret: string;
  tool: string;
  /** The exact resolved tool arguments. */
  args: unknown;
  approvalId?: string;
  ttlMs?: number;
  now?: number;
}

/** Issuer side. Production tokens come from the agent gate; this mirrors it for tests and the CLI. */
export function signApprovalToken(i: SignInput): ApprovalToken {
  assertApprovalSecret(i.secret);
  const now = i.now ?? Date.now();
  const payload = {
    approvalId: i.approvalId ?? `apr_${randomUUID()}`,
    tool: i.tool,
    argsHash: hashArgs(i.args),
    expiresAt: new Date(now + (i.ttlMs ?? 120_000)).toISOString(),
  };
  return { ...payload, mac: macHex(i.secret, canonicalJson(payload)) };
}

/** Remembers used approval ids so a token works exactly once. */
export interface UsedTokens {
  /** Returns false if `id` was already used. */
  consume(id: string, exp: number, now: number): boolean;
}

export class MemoryUsedTokens implements UsedTokens {
  protected seen = new Map<string, number>();
  consume(id: string, exp: number, now: number): boolean {
    for (const [k, e] of this.seen) if (e < now) this.seen.delete(k);
    if (this.seen.has(id)) return false;
    this.seen.set(id, exp);
    return true;
  }
}

/** Survives a restart of the MCP server inside the token's lifetime. */
export class FileUsedTokens extends MemoryUsedTokens {
  private readonly file: string;
  constructor(dir: string) {
    super();
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.file = join(dir, "used-approvals.json");
    if (existsSync(this.file)) {
      try {
        this.seen = new Map(Object.entries(JSON.parse(readFileSync(this.file, "utf8"))));
      } catch {
        this.seen = new Map();
      }
    }
  }
  override consume(id: string, exp: number, now: number): boolean {
    const ok = super.consume(id, exp, now);
    if (ok) {
      const tmp = this.file + ".tmp";
      writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.seen)), { mode: 0o600 });
      renameSync(tmp, this.file);
    }
    return ok;
  }
}

export interface VerifyInput {
  secret: string;
  /** `_meta.penguApproval` as received. Untrusted shape. */
  token: unknown;
  tool: string;
  /** The resolved arguments as received. */
  args: unknown;
  used: UsedTokens;
  now?: number;
}

/** Throws ApprovalError. Returns normally only for a valid, unused, matching token. */
export function verifyApprovalToken(i: VerifyInput): void {
  const now = i.now ?? Date.now();
  if (i.token === undefined || i.token === null) throw new ApprovalError("approval_required");
  const t = i.token as Partial<ApprovalToken>;
  if (
    typeof t !== "object" ||
    typeof t.approvalId !== "string" ||
    t.approvalId.length === 0 ||
    t.approvalId.length > 128 ||
    typeof t.tool !== "string" ||
    typeof t.argsHash !== "string" ||
    !/^[0-9a-f]{64}$/.test(t.argsHash) ||
    (typeof t.expiresAt !== "string" && typeof t.expiresAt !== "number") ||
    typeof t.mac !== "string" ||
    !/^[0-9a-f]{64}$/.test(t.mac)
  )
    throw new ApprovalError("malformed_token");

  const payload = { approvalId: t.approvalId, tool: t.tool, argsHash: t.argsHash, expiresAt: t.expiresAt };
  const want = Buffer.from(macHex(i.secret, canonicalJson(payload)), "utf8");
  const have = Buffer.from(t.mac, "utf8");
  if (want.length !== have.length || !timingSafeEqual(want, have)) throw new ApprovalError("bad_signature");

  if (t.tool !== i.tool) throw new ApprovalError("wrong_tool");
  const exp = typeof t.expiresAt === "number" ? t.expiresAt : Date.parse(t.expiresAt);
  if (!Number.isFinite(exp)) throw new ApprovalError("malformed_token");
  if (exp <= now) throw new ApprovalError("expired");
  if (exp - now > MAX_TOKEN_LIFETIME_MS) throw new ApprovalError("bad_lifetime");

  const a = Buffer.from(t.argsHash, "utf8");
  const b = Buffer.from(hashArgs(i.args), "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new ApprovalError("args_mismatch");

  // Last: only a fully valid token gets consumed.
  if (!i.used.consume(t.approvalId, exp, now)) throw new ApprovalError("replayed");
}
