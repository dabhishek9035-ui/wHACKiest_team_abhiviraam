import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  ApprovalError,
  assertApprovalSecret,
  canonicalJson,
  hashArgs,
  MemoryUsedTokens,
  resolvedSendArgs,
  signApprovalToken,
  verifyApprovalToken,
  type ApprovalErrorCode,
} from "../src/index.js";

const secret = "s".repeat(40);
const args = { peerId: "abc", kind: "ask", payload: { question: "Hi?", options: ["a", "b"] } };
const code = (fn: () => void): ApprovalErrorCode | "none" => {
  try {
    fn();
    return "none";
  } catch (e) {
    return e instanceof ApprovalError ? e.code : (("other:" + e) as any);
  }
};

test("secret must be 32+ chars (the 16-char trap)", () => {
  assert.throws(() => assertApprovalSecret("x".repeat(16)), /at least 32/);
  assert.throws(() => assertApprovalSecret(undefined), /at least 32/);
  assert.equal(assertApprovalSecret("x".repeat(32)).length, 32);
  assert.throws(() => signApprovalToken({ secret: "short", tool: "t", args }));
});

test("canonical JSON is order independent and ignores undefined", () => {
  assert.equal(
    hashArgs({ a: 1, b: { y: 2, x: 1 }, c: undefined }),
    hashArgs({ b: { x: 1, y: 2 }, a: 1 }),
  );
  assert.notEqual(hashArgs({ a: [1, 2] }), hashArgs({ a: [2, 1] }));
  assert.equal(canonicalJson({ b: 1, a: [undefined] }), '{"a":[null],"b":1}');
  // resolvedSendArgs keeps exactly the four fields
  assert.equal(hashArgs(resolvedSendArgs({ ...args, extra: 1 } as any)), hashArgs(args));
});

test("token format is the agent gate's: HMAC over canonical {approvalId, tool, argsHash, expiresAt}", () => {
  const t = signApprovalToken({ secret, tool: "peer_send", args, approvalId: "apr_1", now: 0, ttlMs: 1000 });
  assert.deepEqual(Object.keys(t).sort(), ["approvalId", "argsHash", "expiresAt", "mac", "tool"]);
  const payload = { approvalId: "apr_1", tool: "peer_send", argsHash: hashArgs(args), expiresAt: new Date(1000).toISOString() };
  // services/agent/src/policy/token.ts signs exactly this byte string
  const expected = createHmac("sha256", secret).update(canonicalJson(payload)).digest("hex");
  assert.equal(t.mac, expected);
});

test("valid token passes once, then is refused as replayed", () => {
  const used = new MemoryUsedTokens();
  const token = signApprovalToken({ secret, tool: "peer_send", args });
  const v = () => verifyApprovalToken({ secret, token, tool: "peer_send", args, used });
  assert.equal(code(v), "none");
  assert.equal(code(v), "replayed");
});

test("every way of cheating is refused", () => {
  const good = signApprovalToken({ secret, tool: "peer_send", args });
  const base = { secret, tool: "peer_send", args, used: new MemoryUsedTokens() };
  const c = (o: Record<string, unknown>) => code(() => verifyApprovalToken({ ...base, token: good, ...o } as any));

  assert.equal(c({ token: undefined }), "approval_required");
  assert.equal(c({ token: null }), "approval_required");
  assert.equal(c({ token: "garbage" }), "malformed_token");
  assert.equal(c({ token: { ...good, mac: "zz" } }), "malformed_token");
  assert.equal(c({ token: { ...good, approvalId: "" } }), "malformed_token");
  assert.equal(c({ token: { ...good, argsHash: "x".repeat(3000) } }), "malformed_token");
  assert.equal(c({ secret: "z".repeat(40) }), "bad_signature");
  assert.equal(c({ tool: "gmail_send_draft" }), "wrong_tool");
  // edited after approval: question, options, peer, kind, replyTo
  assert.equal(c({ args: { ...args, payload: { question: "Hi!", options: ["a", "b"] } } }), "args_mismatch");
  assert.equal(c({ args: { ...args, payload: { question: "Hi?", options: ["a", "b", "c"] } } }), "args_mismatch");
  assert.equal(c({ args: { ...args, peerId: "other" } }), "args_mismatch");
  assert.equal(c({ args: { ...args, kind: "meet" } }), "args_mismatch");
  assert.equal(c({ args: { ...args, replyTo: "0".repeat(32) } }), "args_mismatch");
  // a flipped mac character
  const flipped = good.mac[0] === "a" ? "b" + good.mac.slice(1) : "a" + good.mac.slice(1);
  assert.equal(c({ token: { ...good, mac: flipped } }), "bad_signature");
  // the token re-pointed at other args, keeping the old mac
  assert.equal(c({ token: { ...good, argsHash: hashArgs({ other: 1 }) } }), "bad_signature");
  // a longer expiry with the old mac
  assert.equal(c({ token: { ...good, expiresAt: new Date(Date.now() + 9 * 60_000).toISOString() } }), "bad_signature");
});

test("expired and too-long-lived tokens are refused", () => {
  const now = 1_000_000_000_000;
  const mk = (iat: number, ttl: number) => signApprovalToken({ secret, tool: "peer_send", args, now: iat, ttlMs: ttl });
  const run = (token: unknown, at: number) =>
    code(() => verifyApprovalToken({ secret, token, tool: "peer_send", args, used: new MemoryUsedTokens(), now: at }));
  assert.equal(run(mk(now, 180_000), now + 1000), "none");
  assert.equal(run(mk(now, 180_000), now + 181_000), "expired");
  assert.equal(run(mk(now, 3600_000), now), "bad_lifetime");
});
