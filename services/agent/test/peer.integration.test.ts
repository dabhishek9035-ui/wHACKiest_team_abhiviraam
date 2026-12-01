/**
 * Pengu Meets Pengu, Part 3 check: a full round trip between two real agents.
 * Real relay, two real mcp/peer servers (stdio), two agents, two WebSocket "UIs".
 * Only the model (GLM HTTP) is mocked.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ClientMessage, ServerEvent } from "@pengu/contracts";
import { startAgent } from "../src/main.js";
import { startRelay } from "../../../relay/src/server.js";

const SECRET = "peer-integration-secret-0123456789abcdef";
const HIDDEN = ["peer_poll", "peer_preview", "peer_inbox", "peer_pair_create", "peer_pair_accept", "peer_remove", "peer_dismiss"];

type Ui = Awaited<ReturnType<typeof connect>>;

async function connect(port: number, token: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}?token=${token}`);
  const events: ServerEvent[] = [];
  ws.addEventListener("message", (m) => events.push(JSON.parse(String(m.data)) as ServerEvent));
  await once(ws, "open", { signal: AbortSignal.timeout(5000) });
  const send = (msg: ClientMessage) => ws.send(JSON.stringify(msg));
  async function waitFor<T extends ServerEvent["type"]>(
    type: T,
    pred: (e: Extract<ServerEvent, { type: T }>) => boolean = () => true,
    ms = 10_000,
    from = 0,
  ): Promise<Extract<ServerEvent, { type: T }>> {
    const end = Date.now() + ms;
    for (;;) {
      const hit = events.slice(from).find((e) => e.type === type && pred(e as Extract<ServerEvent, { type: T }>));
      if (hit) return hit as Extract<ServerEvent, { type: T }>;
      const err = events.find((e) => e.type === "error");
      if (err) throw new Error(`agent error while waiting for ${type}: ${JSON.stringify(err)}`);
      if (Date.now() > end) throw new Error(`timeout waiting for ${type}; saw ${events.map((e) => e.type).join(",")}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  }
  return { ws, events, send, waitFor };
}

test("Part 3: ask by chat on A, card on B, answer on B with no model, answer arrives on A", { timeout: 90_000 }, async (t) => {
  const relay = await startRelay({ port: 0 });
  const relayUrl = `ws://127.0.0.1:${relay.port}`;
  const dirs = [mkdtempSync(path.join(tmpdir(), "pengu-peerA-")), mkdtempSync(path.join(tmpdir(), "pengu-peerB-"))];
  const saved = { ...process.env };
  const cleanups: Array<() => unknown> = [];
  t.after(async () => {
    // Order matters on Windows: close sockets and agents before deleting their files.
    for (const c of cleanups.reverse()) await Promise.resolve(c()).catch(() => {});
    process.env = saved;
    await relay.close();
    for (const d of dirs) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  // ---- the model: only agent A's chat request uses it ----------------------
  const modelCalls: string[] = [];
  const offeredTools = new Set<string>();
  const QUESTION = { question: "Free Thursday at 4?", options: ["Yes", "No"] };
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: { body: string }) => {
    const body = JSON.parse(String(init.body));
    for (const tool of body.tools ?? []) offeredTools.add(tool.function.name);
    const last = body.messages.at(-1);
    modelCalls.push(last.role);
    let message: Record<string, unknown> = { content: "Done." };
    if (last.role === "user") {
      message = { tool_calls: [{ id: "c1", type: "function", function: { name: "peer_list", arguments: "{}" } }] };
    } else if (last.role === "tool" && last.content.includes('"peer_list"')) {
      const peerId = JSON.parse(last.content).result.peers[0].peerId;
      message = {
        tool_calls: [{ id: "c2", type: "function",
          function: { name: "peer_send", arguments: JSON.stringify({ peerId, kind: "ask", payload: QUESTION }) } }],
      };
    }
    return Response.json({ choices: [{ message }] });
  });

  // ---- two agents, each with its own state ---------------------------------
  async function agent(dir: string, token: string) {
    Object.assign(process.env, {
      PENGU_DB_PATH: path.join(dir, "agent.db"),
      PENGU_PEER_DIR: path.join(dir, "peer"),
      LOCALAPPDATA: dir,
      SARVAM_API_KEY: "offline-test",
      PENGU_APPROVAL_SECRET: SECRET,
      PENGU_WS_TOKEN: token,
    });
    const a = await startAgent({ port: 0 });
    cleanups.push(() => a.shutdown());
    assert.ok(a.peers.available(), "peer MCP server must be registered (run `pnpm --filter @pengu/mcp-peer build`)");
    const ui = await connect(a.bound.port, token);
    cleanups.push(() => ui.ws.close());
    return { a, ui };
  }
  const A = await agent(dirs[0]!, "token-A-0123456789");
  const B = await agent(dirs[1]!, "token-B-0123456789");

  // ---- pairing through the UI messages -------------------------------------
  A.ui.send({ type: "peer.invite.create", relayUrl, label: "Riya" });
  const inv = await A.ui.waitFor("peer.invite");
  assert.match(inv.invite ?? "", /\S{40,}/);
  B.ui.send({ type: "peer.invite.accept", invite: inv.invite!, label: "Dev" });
  await B.ui.waitFor("peer.invite");
  await A.ui.waitFor("peer.list", (e) => e.friends[0]?.online === true);
  await B.ui.waitFor("peer.list", (e) => e.friends[0]?.online === true);
  // the invite (pairing secret) went only to A's UI
  assert.equal(B.ui.events.filter((e) => e.type === "peer.invite" && e.invite).length, 0);

  // ---- A asks by chat; the gate shows the exact card -----------------------
  A.ui.send({ type: "user.message", text: "Ask Riya if she is free Thursday at 4", source: "text" });
  const appr = await A.ui.waitFor("approval.requested");
  assert.deepEqual(Object.keys(appr.preview).sort(), ["args", "impact", "reversible", "title"]);
  assert.equal(appr.preview.title, "Send a question to Riya");
  assert.deepEqual((appr.preview.args as Record<string, unknown>).options, QUESTION.options);
  assert.equal((appr.preview.args as Record<string, unknown>).question, QUESTION.question);
  for (const hidden of HIDDEN) assert.ok(!offeredTools.has(hidden), `${hidden} was offered to the model`);
  assert.ok(offeredTools.has("peer_send") && offeredTools.has("peer_list"));
  const callsBeforeApproval = modelCalls.length;

  A.ui.send({ type: "approval.decision", approvalId: appr.approvalId, decision: "approve" });
  const done = await A.ui.waitFor("task.finished");
  assert.equal(done.status, "completed");
  assert.match(done.summary, /Waiting for the answer/);
  assert.equal(modelCalls.length, callsBeforeApproval, "the model must not run after an approved peer_send");
  const sentId = (await A.ui.waitFor("peer.delivery", (e) => e.status === "sent" || e.status === "queued")).id;
  await A.ui.waitFor("peer.delivery", (e) => e.id === sentId && e.status === "received");

  // ---- B sees a card and answers without any model call --------------------
  const card = await B.ui.waitFor("peer.incoming");
  assert.equal(card.untrusted, true);
  assert.equal(card.from, "Dev");
  assert.equal(card.question, QUESTION.question);
  const callsBeforeReply = modelCalls.length;
  B.ui.send({ type: "peer.reply", peerId: card.peerId, requestId: card.requestId, kind: "ask", choice: 0 });
  const replyAppr = await B.ui.waitFor("approval.requested");
  assert.equal(replyAppr.preview.title, "Reply to Dev");
  assert.equal((replyAppr.preview.args as Record<string, unknown>).answer, "Yes");
  B.ui.send({ type: "approval.decision", approvalId: replyAppr.approvalId, decision: "approve" });
  const replyDone = await B.ui.waitFor("task.finished");
  assert.equal(replyDone.status, "completed");
  assert.match(replyDone.summary, /answer sent/);
  const replyDelivery = await B.ui.waitFor("peer.delivery", (e) => e.replyTo === card.requestId && (e.status === "sent" || e.status === "queued"));
  assert.equal(replyDelivery.answer, "Yes");
  await B.ui.waitFor("peer.closed", (e) => e.requestId === card.requestId && e.reason === "answered");
  assert.equal(modelCalls.length, callsBeforeReply, "answering a card must never call the model");

  // ---- A gets the answer ----------------------------------------------------
  const ans = await A.ui.waitFor("peer.answered");
  assert.equal(ans.requestId, sentId);
  assert.equal(ans.answer, "Yes");
  assert.equal(ans.from, "Riya");

  // ---- Part 5: meet and nudge from the Friends panel, never via the model ----
  const callsBeforeMeet = modelCalls.length;
  const args = (e: { preview: Record<string, unknown> }) => e.preview.args as Record<string, unknown>;
  const approveNext = async (ui: typeof A.ui, mark: number) => {
    const a = await ui.waitFor("approval.requested", () => true, 10_000, mark);
    ui.send({ type: "approval.decision", approvalId: a.approvalId, decision: "approve" });
    return a;
  };
  const MEET = { title: "Project sync", slots: ["Wednesday 11 AM", "Thursday 4 PM"] };
  let aMark = A.ui.events.length;
  let bMark = B.ui.events.length;
  A.ui.send({ type: "peer.send", peerId: ans.peerId, kind: "meet", payload: MEET });
  const meetAppr = await approveNext(A.ui, aMark);
  assert.equal(meetAppr.preview.title, "Suggest a time to Riya");
  assert.deepEqual(args(meetAppr).times, MEET.slots);
  const meetCard = await B.ui.waitFor("peer.incoming", (e) => e.kind === "meet", 10_000, bMark);
  assert.equal(meetCard.question, MEET.title);
  assert.deepEqual(meetCard.options, MEET.slots);
  B.ui.send({ type: "peer.reply", peerId: meetCard.peerId, requestId: meetCard.requestId, kind: "meet", choice: 1 });
  assert.equal(args(await approveNext(B.ui, bMark)).answer, "Agree on Thursday 4 PM");
  const meetAns = await A.ui.waitFor("peer.answered", (e) => e.kind === "meet", 10_000, aMark);
  assert.equal(meetAns.answer, "Thursday 4 PM"); // the UI says "Riya agreed on Thursday 4 PM"
  assert.equal(meetAns.declined, undefined);

  aMark = A.ui.events.length;
  bMark = B.ui.events.length;
  A.ui.send({ type: "peer.send", peerId: ans.peerId, kind: "nudge", payload: { text: "Please review the slides" } });
  assert.equal((await approveNext(A.ui, aMark)).preview.title, "Nudge Riya");
  const nudgeCard = await B.ui.waitFor("peer.incoming", (e) => e.kind === "nudge", 10_000, bMark);
  assert.equal(nudgeCard.question, "Please review the slides");
  B.ui.send({ type: "peer.reply", peerId: nudgeCard.peerId, requestId: nudgeCard.requestId, kind: "nudge", decline: true });
  assert.equal(args(await approveNext(B.ui, bMark)).answer, "Decline");
  const nudgeAns = await A.ui.waitFor("peer.answered", (e) => e.kind === "nudge", 10_000, aMark);
  assert.equal(nudgeAns.declined, true);
  await B.ui.waitFor("peer.closed", (e) => e.requestId === nudgeCard.requestId, 10_000, bMark);
  assert.equal(modelCalls.length, callsBeforeMeet, "meet and nudge never call the model");

  // ---- a second UI connecting later gets friends but no stale card ----------
  const late = await connect(B.a.bound.port, "token-B-0123456789");
  late.send({ type: "peer.list.request" });
  await late.waitFor("peer.list", (e) => e.enabled && e.friends.length === 1);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(late.events.filter((e) => e.type === "peer.incoming").length, 0);
  late.ws.close();

  // ---- the model can't call agent-only tools even by name -------------------
  const reg = A.a.registry;
  assert.equal(reg.isModelVisible("peer_poll"), false);
  assert.equal(reg.isModelVisible("peer_send"), true);

  // ---- Privacy Mode turns peers off ------------------------------------------
  A.ui.send({ type: "settings.update", patch: { privacy: true } });
  await A.ui.waitFor("peer.list", (e) => !e.enabled);
  A.ui.send({ type: "peer.invite.create", relayUrl, label: "X" });
  const err = await new Promise<ServerEvent>((resolve) => {
    const tick = () => {
      const e = A.ui.events.find((x) => x.type === "error");
      if (e) resolve(e);
      else setTimeout(tick, 25);
    };
    tick();
  });
  assert.ok(err.type === "error" && err.code === "PEER_ERROR" && /Privacy Mode/.test(err.message));

  A.ui.ws.close();
  B.ui.ws.close();
});
