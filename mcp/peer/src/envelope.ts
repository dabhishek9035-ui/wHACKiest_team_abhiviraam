import { z } from "zod";

/**
 * Strict capsule format. Anything not described here is rejected:
 * unknown kinds, extra fields, control characters, oversized messages.
 * Peer content is DATA. Nothing in this file ever produces an instruction.
 */

export const MAX_ENVELOPE_BYTES = 4096;
export const MAX_TTL_MS = 24 * 3600 * 1000;
export const DEFAULT_TTL_MS = 3600 * 1000;
export const CLOCK_SKEW_MS = 2 * 60 * 1000;

const ID_RE = /^[0-9a-f]{32}$/;
// C0/C1 controls, bidi overrides/isolates, zero-width and line/paragraph separators.
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/;

const text = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((s) => s.trim().length > 0, "blank")
    .refine((s) => !UNSAFE.test(s), "unsafe characters");

// ---- payload schemas -------------------------------------------------------

export const AskRequest = z
  .object({
    question: text(200),
    options: z.array(text(60)).min(2).max(4),
  })
  .strict()
  .refine((p) => new Set(p.options.map((o) => o.trim().toLowerCase())).size === p.options.length, {
    message: "duplicate options",
  });
export const AskReply = z.object({ choice: z.number().int().min(0).max(3) }).strict();

export type AskRequest = z.infer<typeof AskRequest>;
export type AskReply = z.infer<typeof AskReply>;

/**
 * meet (Part 5): suggest up to 3 time slots. The friend agrees to one or declines.
 * Slots are plain text written by the sender ("Thursday 4 PM"); nobody parses them.
 */
export const MeetRequest = z
  .object({
    title: text(100),
    slots: z.array(text(60)).min(1).max(3),
  })
  .strict()
  .refine((p) => new Set(p.slots.map((o) => o.trim().toLowerCase())).size === p.slots.length, {
    message: "duplicate slots",
  });
const Decline = z.object({ decline: z.literal(true) }).strict();
export const MeetReply = z.union([z.object({ choice: z.number().int().min(0).max(2) }).strict(), Decline]);

/** nudge (Part 5): a short reminder. The friend says "on it" or declines. */
export const NudgeRequest = z.object({ text: text(140) }).strict();
export const NudgeReply = z.union([z.object({ ack: z.literal(true) }).strict(), Decline]);

export type MeetRequest = z.infer<typeof MeetRequest>;
export type MeetReply = z.infer<typeof MeetReply>;
export type NudgeRequest = z.infer<typeof NudgeRequest>;
export type NudgeReply = z.infer<typeof NudgeReply>;

/**
 * Delivery receipt (Part 3). Sent automatically by the receiving mcp/peer for
 * every accepted request or reply. `replyTo` names the capsule it acknowledges.
 * It carries no content and can never be sent through peer_send.
 */
export const Receipt = z.object({}).strict();
export type Receipt = z.infer<typeof Receipt>;

/** Registry of capsule kinds. A kind without a request form uses z.never(). */
export const PAYLOADS = {
  ask: { request: AskRequest, reply: AskReply },
  meet: { request: MeetRequest, reply: MeetReply },
  nudge: { request: NudgeRequest, reply: NudgeReply },
  receipt: { request: z.never(), reply: Receipt },
} as const;

export type Kind = keyof typeof PAYLOADS;
export const isKind = (k: unknown): k is Kind =>
  typeof k === "string" && Object.hasOwn(PAYLOADS, k);

/** Kinds a person can send with peer_send. `receipt` is protocol-only. */
export const SENDABLE_KINDS = ["ask", "meet", "nudge"] as const satisfies readonly Kind[];
export type SendableKind = (typeof SENDABLE_KINDS)[number];
export const isSendableKind = (k: unknown): k is SendableKind =>
  typeof k === "string" && (SENDABLE_KINDS as readonly string[]).includes(k);

// ---- envelope --------------------------------------------------------------

const Base = z
  .object({
    v: z.literal(1),
    id: z.string().regex(ID_RE),
    seq: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    kind: z.string().min(1).max(16),
    replyTo: z.string().regex(ID_RE).optional(),
    sentAt: z.number().int().min(0),
    expiresAt: z.number().int().min(0),
    payload: z.unknown(),
  })
  .strict();

export type BaseEnvelope = z.infer<typeof Base>;

export interface Envelope {
  v: 1;
  id: string;
  seq: number;
  kind: Kind;
  replyTo?: string;
  sentAt: number;
  expiresAt: number;
  payload: AskRequest | AskReply | MeetRequest | MeetReply | NudgeRequest | NudgeReply | Receipt;
}

/**
 * Card text for a request, in one shape for every kind:
 * ask -> question + options, meet -> title + slots, nudge -> text and no options.
 */
export function cardText(kind: Kind, payload: unknown): { question?: string; options?: string[] } {
  const p = (payload ?? {}) as Record<string, unknown>;
  if (kind === "ask") return { question: p.question as string, options: p.options as string[] };
  if (kind === "meet") return { question: p.title as string, options: p.slots as string[] };
  if (kind === "nudge") return { question: p.text as string, options: [] };
  return {};
}

/** A reply's choice must point at a real option of the request it answers. */
export function replyFits(kind: Kind, payload: unknown, options: string[] | undefined): boolean {
  const p = (payload ?? {}) as Record<string, unknown>;
  if (p.decline === true) return kind === "meet" || kind === "nudge";
  if (kind === "nudge") return p.ack === true;
  const choice = p.choice;
  return typeof choice === "number" && Number.isInteger(choice) && choice >= 0 && choice < (options?.length ?? 0);
}

export type EnvelopeErrorCode =
  | "too_large"
  | "bad_json"
  | "bad_envelope"
  | "unknown_kind"
  | "bad_payload"
  | "expired"
  | "from_the_future"
  | "bad_ttl";

export class EnvelopeError extends Error {
  constructor(
    public code: EnvelopeErrorCode,
    detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
  }
}

/** Step 1: size, JSON, outer shape. Gives us id and seq for replay checks. */
export function decodeEnvelope(raw: Buffer): BaseEnvelope {
  if (raw.length > MAX_ENVELOPE_BYTES) throw new EnvelopeError("too_large");
  let obj: unknown;
  try {
    obj = JSON.parse(raw.toString("utf8"));
  } catch {
    throw new EnvelopeError("bad_json");
  }
  const r = Base.safeParse(obj);
  if (!r.success) throw new EnvelopeError("bad_envelope", r.error.issues[0]?.path.join("."));
  return r.data;
}

/** Step 2: kind, payload and timing. */
export function checkEnvelope(b: BaseEnvelope, now: number): Envelope {
  if (!isKind(b.kind)) throw new EnvelopeError("unknown_kind");
  const schema = b.replyTo ? PAYLOADS[b.kind].reply : PAYLOADS[b.kind].request;
  const p = schema.safeParse(b.payload);
  if (!p.success) throw new EnvelopeError("bad_payload", p.error.issues[0]?.message);
  if (b.expiresAt <= b.sentAt || b.expiresAt - b.sentAt > MAX_TTL_MS)
    throw new EnvelopeError("bad_ttl");
  if (b.sentAt > now + CLOCK_SKEW_MS) throw new EnvelopeError("from_the_future");
  if (b.expiresAt <= now) throw new EnvelopeError("expired");
  const env: Envelope = {
    v: 1,
    id: b.id,
    seq: b.seq,
    kind: b.kind,
    sentAt: b.sentAt,
    expiresAt: b.expiresAt,
    payload: p.data,
  };
  if (b.replyTo) env.replyTo = b.replyTo;
  return env;
}

export function serializeEnvelope(env: Envelope): Buffer {
  const buf = Buffer.from(JSON.stringify(env), "utf8");
  if (buf.length > MAX_ENVELOPE_BYTES) throw new EnvelopeError("too_large");
  return buf;
}
