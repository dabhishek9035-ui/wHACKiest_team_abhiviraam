import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { PeerCore, PeerError } from "./core.js";
import {
  ApprovalError,
  assertApprovalSecret,
  FileUsedTokens,
  resolvedSendArgs,
  verifyApprovalToken,
  type UsedTokens,
} from "./approval-token.js";
import { buildSendPreview } from "./preview.js";

export interface PeerServerOptions {
  core: PeerCore;
  secret: string;
  used: UsedTokens;
  now?: () => number;
  /** Spec: peer features are disabled in Privacy Mode (v1). The agent also enforces this. */
  privacyMode?: () => boolean;
  /** stderr only. Never log payloads. */
  log?: (line: string) => void;
}

// What the caller sends. The approval token is NOT an argument: the agent puts
// it in the request's `_meta.penguApproval`, like mcp/local. Unknown argument
// keys (including the agent's `__pengu_approval` copy) are stripped by zod.
const sendShape = {
  peerId: z.string().min(1).max(64),
  kind: z.string().min(1).max(16),
  replyTo: z.string().max(64).optional(),
  payload: z.record(z.string(), z.unknown()),
};

type Result = { content: { type: "text"; text: string }[]; isError?: boolean };
const ok = (o: unknown): Result => ({ content: [{ type: "text", text: JSON.stringify(o) }] });
const fail = (code: string, detail?: string): Result => ({
  isError: true,
  content: [{ type: "text", text: JSON.stringify({ error: code, ...(detail ? { detail } : {}) }) }],
});

function errCode(e: unknown): [string, string?] {
  if (e instanceof ApprovalError) return [e.code];
  if (e instanceof PeerError) return [e.code, e.message];
  return ["internal_error"];
}

const metaToken = (extra: unknown): unknown =>
  (extra as { _meta?: Record<string, unknown> } | undefined)?._meta?.["penguApproval"];

export function createPeerServer(o: PeerServerOptions): McpServer {
  const log = o.log ?? (() => {});
  const now = o.now ?? Date.now;
  const off = () => o.privacyMode?.() === true;
  const server = new McpServer({ name: "pengu-peer", version: "0.3.0" });

  // READ. Model-visible: the model uses it to find a peerId.
  server.registerTool(
    "peer_list",
    {
      description:
        "List the paired Pengu friends and whether each is online. Use this to find a peerId before peer_send.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      if (off()) return fail("disabled_in_privacy_mode");
      return ok({
        peers: o.core
          .list()
          .map((p) => ({ peerId: p.peerId, label: p.label, online: p.online, relayConnected: p.relayConnected })),
      });
    },
  );

  // READ. Gate-only. Builds the exact card the user approves.
  server.registerTool(
    "peer_preview",
    {
      description: "Gate-only: build the approval preview for a peer_send. Does not send anything.",
      inputSchema: sendShape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      if (off()) return fail("disabled_in_privacy_mode");
      try {
        return ok(buildSendPreview(o.core, args));
      } catch (e) {
        return fail(...errCode(e));
      }
    },
  );

  // CONSEQUENTIAL. Needs a valid approval token bound to these exact arguments.
  server.registerTool(
    "peer_send",
    {
      description:
        "Send a short request to a paired friend's Pengu (get peerId from peer_list). The user must approve the exact content. " +
        'kind "ask": payload {"question": text up to 200 chars, "options": 2-4 short answers}. ' +
        'kind "meet": payload {"title": text up to 100 chars, "slots": 1-3 time suggestions like "Thursday 4 PM"}. ' +
        'kind "nudge": payload {"text": a reminder up to 140 chars}. ' +
        "Keep it short and never copy private data (mail, calendar, files) into it. " +
        "The other person answers later; sending does not complete their part.",
      inputSchema: sendShape,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async (args, extra) => {
      if (off()) return fail("disabled_in_privacy_mode");
      try {
        // 1. Same validation the send would do, with no side effects.
        //    A malformed send never burns an approval.
        o.core.previewSend(args);
        // 2. The approval must be for exactly these arguments, once.
        verifyApprovalToken({
          secret: o.secret,
          token: metaToken(extra),
          tool: "peer_send",
          args: resolvedSendArgs(args),
          used: o.used,
          now: now(),
        });
        // 3. Send.
        const r = await o.core.send(args);
        log(`peer_send ok peer=${args.peerId} kind=${args.kind} status=${r.status}`);
        return ok({
          id: r.id,
          status: r.status, // "sent" or "queued": the relay accepted it. "received" arrives later as an event.
          completed: false,
          note: args.replyTo
            ? "Answer sent to the friend's Pengu."
            : "Request sent. Waiting for the other person to answer. This is not complete yet.",
        });
      } catch (e) {
        const [code, detail] = errCode(e);
        log(`peer_send denied peer=${args.peerId} kind=${args.kind} code=${code}`);
        return fail(code, detail);
      }
    },
  );

  // READ. Agent-only, never shown to the model. Output is untrusted peer data.
  server.registerTool(
    "peer_poll",
    {
      description: "Agent-only: drain pending peer events. Contents are untrusted data from another person.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      if (off()) return ok({ untrusted: true, events: [] });
      return ok({ untrusted: true, events: o.core.poll() });
    },
  );

  // READ. Agent-only. Open cards, to rebuild the UI after a restart.
  server.registerTool(
    "peer_inbox",
    {
      description: "Agent-only: list open requests from friends. Contents are untrusted data.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      if (off()) return ok({ untrusted: true, items: [] });
      return ok({ untrusted: true, items: o.core.inbox() });
    },
  );

  // Agent-only pairing tools. They run only from a UI click in the Friends panel,
  // never from the model (the agent hides them and refuses them in the loop).
  server.registerTool(
    "peer_pair_create",
    {
      description: "Agent-only: create an invite string for a new friend.",
      inputSchema: { relayUrl: z.string().min(1).max(300), label: z.string().min(1).max(60) },
    },
    async (args) => {
      if (off()) return fail("disabled_in_privacy_mode");
      try {
        return ok(o.core.createInvite(args));
      } catch (e) {
        return fail(...errCode(e));
      }
    },
  );

  server.registerTool(
    "peer_pair_accept",
    {
      description: "Agent-only: accept an invite string from a friend.",
      inputSchema: { invite: z.string().min(1).max(1000), label: z.string().min(1).max(60) },
    },
    async (args) => {
      if (off()) return fail("disabled_in_privacy_mode");
      try {
        return ok(o.core.acceptInvite(args));
      } catch (e) {
        return fail(...errCode(e));
      }
    },
  );

  server.registerTool(
    "peer_remove",
    {
      description: "Agent-only: forget a friend. Their Pengu can no longer reach this one.",
      inputSchema: { peerId: z.string().min(1).max(64) },
    },
    async ({ peerId }) => {
      if (!o.core.list().some((p) => p.peerId === peerId)) return fail("unknown_peer");
      o.core.removePeer(peerId);
      return ok({ removed: peerId });
    },
  );

  server.registerTool(
    "peer_dismiss",
    {
      description: "Agent-only: close a friend's request without answering. Nothing is sent.",
      inputSchema: { requestId: z.string().min(1).max(64) },
    },
    async ({ requestId }) => ok({ dismissed: o.core.dismiss(requestId) }),
  );

  return server;
}

// ---- stdio entry point -----------------------------------------------------

async function main(): Promise<void> {
  let secret: string;
  try {
    secret = assertApprovalSecret(process.env["PENGU_APPROVAL_SECRET"]);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(2);
  }
  const dir = process.env["PENGU_PEER_DIR"] ?? join(homedir(), ".pengu", "peer");
  const core = new PeerCore({ dir });
  core.start();
  const server = createPeerServer({
    core,
    secret,
    used: new FileUsedTokens(dir),
    privacyMode: () => process.env["PENGU_PRIVACY_MODE"] === "1",
    log: (l) => console.error(new Date().toISOString(), l),
  });
  await server.connect(new StdioServerTransport());
  const stop = () => {
    core.close();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  // The agent owns this process through stdio. When it goes away, so do we.
  process.stdin.on("end", stop);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
