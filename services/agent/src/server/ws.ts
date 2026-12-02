/**
 * owner: M1 (Ronit Kapar)
 * purpose: Authenticated local WebSocket server (127.0.0.1:7777) implementing Section 7.1 JSON protocol and mounting M3 voice routes.
 */

import { createHash } from "node:crypto";
import http, { type IncomingMessage, type Server } from "node:http";
import type { Duplex } from "node:stream";
import {
  isSynthesizeUnsupported,
  type ClientMessage,
  type GoogleAuthClientEvent,
  type GoogleAuthStatusServerEvent,
  type MetricsSnapshot,
  type ServerEvent,
  type StoreApi,
  type VoiceService,
} from "@pengu/contracts";
import type { AgentRuntimeLoop } from "../runtime/loop.js";
import { listOllamaModels } from "../llm/ollama.js";
import { MetricsCollector, renderDashboardHtml } from "./metrics.js";
import { PeerUserError, type PeerHub } from "../peer/hub.js";
import { extractTokenFromRequest, verifyWsAuthToken } from "./auth.js";

import type { AgentSettings } from "../settings.js";
const WS_MAGIC_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

export interface AgentWsServerOptions {
  host?: string;
  port?: number;
  authToken: string;
  runtime: AgentRuntimeLoop;
  store: StoreApi;
  voice?: VoiceService;
  settings?: AgentSettings;
  googleAuth?: (event: GoogleAuthClientEvent) => Promise<GoogleAuthStatusServerEvent>;
  isGmailConnected?: () => boolean | Promise<boolean>;
  startGmailAuth?: () => boolean;
  /** Pengu Meets Pengu. Absent when the peer server is not configured. */
  peers?: PeerHub;
}

interface WsClient {
  socket: Duplex;
  buffer: Buffer;
}

function encodeTextFrame(text: string): Buffer {
  const payload = Buffer.from(text, "utf8");
  const len = payload.length;
  if (len < 126) {
    const header = Buffer.alloc(2);
    header[0] = 0x81; // FIN + text opcode
    header[1] = len;
    return Buffer.concat([header, payload]);
  }
  if (len < 65536) {
    const header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
    return Buffer.concat([header, payload]);
  }
  const header = Buffer.alloc(10);
  header[0] = 0x81;
  header[1] = 127;
  header.writeBigUInt64BE(BigInt(len), 2);
  return Buffer.concat([header, payload]);
}

function encodeControlFrame(opcode: number, payload: Buffer = Buffer.alloc(0)): Buffer {
  const header = Buffer.alloc(2);
  header[0] = 0x80 | (opcode & 0x0f);
  header[1] = payload.length;
  return Buffer.concat([header, payload]);
}

export class AgentWsServer {
  private readonly host: string;
  private readonly port: number;
  private readonly authToken: string;
  private readonly runtime: AgentRuntimeLoop;
  private readonly store: StoreApi;
  private readonly voice?: VoiceService;
  private readonly settings?: AgentSettings;
  private readonly googleAuth?: AgentWsServerOptions["googleAuth"];
  private activeRequests = 0;
  private readonly isGmailConnected: () => boolean | Promise<boolean>;
  private readonly startGmailAuth?: () => boolean;
  private readonly peers?: PeerHub;
  private readonly server: Server;
  private readonly clients = new Set<WsClient>();
  readonly metrics = new MetricsCollector();
  private readonly sseClients = new Set<http.ServerResponse>();
  private sseTimer?: ReturnType<typeof setInterval>;
  private emittedErrorSeq = 0;
  private lastErrorDetail?: string;

  constructor(options: AgentWsServerOptions) {
    // Bind exclusively to loopback 127.0.0.1 for local-only security.
    this.host = options.host ?? "127.0.0.1";
    this.port = options.port ?? 7777;
    this.authToken = options.authToken;
    this.runtime = options.runtime;
    this.store = options.store;
    this.voice = options.voice;
    this.settings = options.settings;
    this.googleAuth = options.googleAuth;
    this.isGmailConnected = options.isGmailConnected ?? (() => false);
    this.startGmailAuth = options.startGmailAuth;
    this.peers = options.peers;

    this.server = http.createServer((req, res) => this.handleHttp(req, res));

    this.server.on("upgrade", (req, socket) => this.handleUpgrade(req, socket));
    this.metrics.subscribe((snap) => this.pushSse(snap));
  }

  /** Observability endpoints. Loopback-only like the rest of the server; read-only, no secrets. */
  private handleHttp(req: IncomingMessage, res: http.ServerResponse): void {
    const url = (req.url ?? "/").split("?")[0];
    if (req.method === "GET" && (url === "/" || url === "/dashboard")) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(renderDashboardHtml());
    } else if (req.method === "GET" && url === "/metrics") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" });
      res.end(JSON.stringify(this.metrics.snapshot()));
    } else if (req.method === "GET" && url === "/metrics/stream") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "Access-Control-Allow-Origin": "*" });
      res.write(`data: ${JSON.stringify(this.metrics.snapshot())}\n\n`);
      this.sseClients.add(res);
      // Tick so the sliding one-minute counters decay even when traffic stops.
      this.sseTimer ??= setInterval(() => this.pushSse(this.metrics.snapshot()), 2000).unref();
      req.on("close", () => {
        this.sseClients.delete(res);
        if (!this.sseClients.size && this.sseTimer) { clearInterval(this.sseTimer); this.sseTimer = undefined; }
      });
    } else {
      res.writeHead(426, { "Content-Type": "text/plain" });
      res.end("Upgrade Required: connect via WebSocket.");
    }
  }

  private pushSse(snap: MetricsSnapshot): void {
    const frame = `data: ${JSON.stringify(snap)}\n\n`;
    for (const res of this.sseClients) res.write(frame);
  }

  private noteOutgoingEvent(event: ServerEvent): void {
    if (event.type === "error") {
      this.emittedErrorSeq++;
      this.lastErrorDetail = event.code;
    } else if (event.type === "task.finished" && event.status === "failed") {
      this.emittedErrorSeq++;
      this.lastErrorDetail = "task.failed";
    }
  }

  private dropClient(client: WsClient): void {
    this.clients.delete(client);
    this.metrics.setActiveUsers(this.clients.size);
  }

  async start(): Promise<{ host: string; port: number }> {
    return new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(this.port, this.host, () => {
        this.server.off("error", reject);
        const addr = this.server.address();
        const actualPort =
          addr && typeof addr === "object" ? addr.port : this.port;
        resolve({ host: this.host, port: actualPort });
      });
    });
  }

  async stop(): Promise<void> {
    for (const client of this.clients) {
      try {
        client.socket.write(encodeControlFrame(0x8));
        client.socket.destroy();
      } catch {
        // ignore
      }
    }
    this.clients.clear();
    if (this.sseTimer) clearInterval(this.sseTimer);
    this.sseTimer = undefined;
    for (const res of this.sseClients) res.end();
    this.sseClients.clear();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  broadcast(event: ServerEvent): void {
    this.noteOutgoingEvent(event);
    const frame = encodeTextFrame(JSON.stringify(event));
    for (const client of this.clients) {
      if (!client.socket.destroyed) {
        client.socket.write(frame);
      }
    }
  }

  private requirePeers(): PeerHub {
    if (!this.peers) throw new PeerUserError("Pengu friends are not set up on this agent.");
    return this.peers;
  }

  private sendTo(client: WsClient, event: ServerEvent): void {
    this.noteOutgoingEvent(event);
    if (!client.socket.destroyed) {
      client.socket.write(encodeTextFrame(JSON.stringify(event)));
    }
  }

  private handleUpgrade(req: IncomingMessage, socket: Duplex): void {
    const provided = extractTokenFromRequest(req);
    if (!verifyWsAuthToken(provided, this.authToken)) {
      this.metrics.recordRequest({ action: "ws.auth", latencyMs: 0, ok: false, detail: "UNAUTHORIZED" });
      socket.write(
        "HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"
      );
      socket.destroy();
      return;
    }

    const key = req.headers["sec-websocket-key"];
    if (typeof key !== "string" || !key) {
      socket.write(
        "HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"
      );
      socket.destroy();
      return;
    }

    const accept = createHash("sha1")
      .update(key + WS_MAGIC_GUID)
      .digest("base64");

    socket.write(
      [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Accept: ${accept}`,
        "\r\n",
      ].join("\r\n")
    );

    const client: WsClient = { socket, buffer: Buffer.alloc(0) };
    this.clients.add(client);
    this.metrics.setActiveUsers(this.clients.size);

    socket.on("data", (chunk: Buffer) => this.onData(client, chunk));
    socket.on("close", () => this.dropClient(client));
    socket.on("error", () => this.dropClient(client));
  }

  private onData(client: WsClient, chunk: Buffer): void {
    client.buffer = Buffer.concat([client.buffer, chunk]);
    while (client.buffer.length >= 2) {
      const first = client.buffer[0]!;
      const second = client.buffer[1]!;
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let payloadLen = second & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (client.buffer.length < 4) return;
        payloadLen = client.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (client.buffer.length < 10) return;
        payloadLen = Number(client.buffer.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      const frameLen = offset + maskLen + payloadLen;
      if (client.buffer.length < frameLen) return;

      const maskKey = masked
        ? client.buffer.subarray(offset, offset + 4)
        : null;
      const rawPayload = client.buffer.subarray(offset + maskLen, frameLen);
      client.buffer = client.buffer.subarray(frameLen);

      const payload = Buffer.alloc(payloadLen);
      if (maskKey) {
        for (let i = 0; i < payloadLen; i++) {
          payload[i] = rawPayload[i]! ^ maskKey[i % 4]!;
        }
      } else {
        rawPayload.copy(payload);
      }

      if (opcode === 0x8) {
        // Close frame
        client.socket.write(encodeControlFrame(0x8));
        client.socket.end();
        this.dropClient(client);
        return;
      }
      if (opcode === 0x9) {
        // Ping -> Pong
        client.socket.write(encodeControlFrame(0xa, payload));
        continue;
      }
      if (opcode === 0x1) {
        const text = payload.toString("utf8");
        void this.dispatchMessage(client, text);
      }
    }
  }

  async dispatchMessage(client: WsClient, rawText: string): Promise<void> {
    const startedAt = performance.now();
    const round1 = (ms: number) => Math.round(ms * 10) / 10;
    let msg: ClientMessage;
    try {
      msg = JSON.parse(rawText) as ClientMessage;
    } catch {
      this.sendTo(client, {
        type: "error",
        code: "INVALID_JSON",
        message: "WebSocket message must be valid JSON.",
      });
      this.metrics.recordRequest({ action: "invalid_json", latencyMs: round1(performance.now() - startedAt), ok: false, detail: "INVALID_JSON" });
      return;
    }
    // Dashboard polling is not application traffic: answer without counting it.
    if (msg?.type === "metrics.request") {
      this.sendTo(client, { type: "metrics.state", snapshot: this.metrics.snapshot() });
      return;
    }

    const errorsBefore = this.emittedErrorSeq;
    let threw = false;
    let errDetail: string | undefined;
    const active = ["user.message", "approval.decision", "task.resume", "voice.audio", "tts.request"].includes(msg?.type);
    if (active) { this.activeRequests++; this.metrics.setInFlight(this.activeRequests); }
    try {
      const localChat = this.settings?.current.modelProvider === "ollama" &&
        (msg.type === "user.message" || msg.type === "approval.decision");
      if (active && !localChat && !(msg.type === "approval.decision" && msg.decision === "deny")) {
        this.settings?.requireCloud();
      }
      switch (msg.type) {
        case "settings.request":
          if (this.settings) this.sendTo(client, this.settings.snapshot());
          break;
        case "ollama.models.request":
          try {
            this.sendTo(client, { type: "ollama.models", models: await listOllamaModels() });
          } catch (error) {
            this.sendTo(client, { type: "ollama.models", models: [],
              error: error instanceof Error ? error.message : "Could not list installed Ollama models." });
          }
          break;
        case "settings.update":
          if (!this.settings) throw new Error("Settings unavailable.");
          if (this.activeRequests) throw new Error("An operation is in progress. Try changing settings when it finishes.");
          this.settings.update(msg.patch);
          this.broadcast(this.settings.snapshot());
          // Privacy Mode switches Pengu friends on or off.
          if (this.peers) await this.peers.refreshFriends(true);
          break;
        case "user.message":
          await this.runtime.handleUserMessage({
            taskId: msg.taskId,
            text: msg.text,
            source: msg.source,
          });
          break;

        case "approval.decision":
          await this.runtime.handleApprovalDecision(
            msg.approvalId,
            msg.decision
          );
          break;

        case "task.list.request": {
          const tasks =
            msg.filter === "pending"
              ? await this.store.listPending()
              : await this.store.listTasks();
          this.sendTo(client, { type: "task.list", tasks });
          break;
        }

        case "task.resume":
          await this.runtime.handleTaskResume(msg.taskId);
          break;

        case "task.cancel":
          await this.runtime.handleTaskCancel(msg.taskId);
          break;

        case "google.auth.status.request":
        case "google.auth.start":
        case "google.auth.disconnect": {
          if (msg.service !== "gmail" && msg.service !== "calendar") throw new Error("Unknown Google service.");
          if (!this.googleAuth) throw new Error("Google authorization is unavailable.");
          if (msg.type !== "google.auth.status.request" &&
              (this.activeRequests || (msg.type === "google.auth.start" && this.settings?.current.privacy))) {
            const previous = await this.googleAuth({ type: "google.auth.status.request", service: msg.service });
            this.sendTo(client, { ...previous, message: this.activeRequests
              ? "Wait for the current operation to finish." : "Turn off Privacy Mode to sign in with Google." });
            break;
          }
          const status = await this.googleAuth(msg).catch((): GoogleAuthStatusServerEvent => ({
            type: "google.auth.status",
            service: msg.service,
            status: "failed",
            message: "Could not update Google authorization. Try again in Settings.",
          }));
          if (msg.type === "google.auth.status.request") this.sendTo(client, status);
          else this.broadcast(status);
          break;
        }

        case "gmail.auth.status.request": {
          const connected = await this.isGmailConnected();
          this.sendTo(client, {
            type: "gmail.auth.status",
            status: connected ? "connected" : "not_connected",
            message: connected
              ? "Gmail is connected."
              : "Connect a Gmail account to search and read mail.",
          });
          break;
        }

        case "gmail.auth.start": {
          const started = this.startGmailAuth?.() ?? false;
          this.sendTo(client, {
            type: "gmail.auth.status",
            status: started ? "starting" : "failed",
            message: started
              ? "Google sign-in opened. Finish authorization in your browser."
              : "Could not start Google sign-in. Check the agent logs and try again.",
          });
          break;
        }

        case "voice.audio": {
          if (!this.voice) {
            this.sendTo(client, {
              type: "error",
              code: "VOICE_UNAVAILABLE",
              message: "Voice service is not mounted on the agent server.",
            });
            return;
          }
          this.broadcast({ type: "pet.state", state: "listening" });
          const transcript = await this.voice.transcribe({
            audio: msg.base64,
            mime: msg.mime,
            languageHint: this.settings?.current.language ?? msg.languageHint,
          });
          this.sendTo(client, {
            type: "voice.transcript",
            text: transcript.text,
            language: transcript.language,
          });
          this.broadcast({ type: "pet.state", state: "idle" });
          break;
        }

        case "tts.request": {
          if (!this.voice) {
            this.sendTo(client, {
              type: "tts.unsupported",
              requestId: msg.requestId,
              reason: "Voice TTS service is not mounted.",
            });
            return;
          }
          const synth = await this.voice.synthesize({
            text: msg.text,
            language: this.settings?.current.language ?? msg.language,
          });
          if (isSynthesizeUnsupported(synth)) {
            this.sendTo(client, {
              type: "tts.unsupported",
              requestId: msg.requestId,
              reason: synth.reason,
            });
          } else {
            this.sendTo(client, {
              type: "tts.audio",
              requestId: msg.requestId,
              mime: synth.mime,
              base64: synth.audioBase64,
            });
          }
          break;
        }

        // ---- Pengu Meets Pengu. Friend text never reaches the model. ----
        case "peer.list.request":
          if (!this.peers) {
            this.sendTo(client, { type: "peer.list", enabled: false, reason: "Pengu friends are not set up on this agent.", friends: [] });
            break;
          }
          await this.peers.refreshFriends(false);
          for (const ev of this.peers.snapshot()) this.sendTo(client, ev);
          break;

        case "peer.invite.create":
          // The invite holds the pairing secret: send it to this client only.
          this.sendTo(client, await this.requirePeers().createInvite(String(msg.relayUrl ?? ""), String(msg.label ?? "")));
          break;

        case "peer.invite.accept":
          this.sendTo(client, await this.requirePeers().acceptInvite(String(msg.invite ?? ""), String(msg.label ?? "")));
          break;

        case "peer.reply":
          await this.requirePeers().reply({
            peerId: String(msg.peerId ?? ""),
            requestId: String(msg.requestId ?? ""),
            kind: msg.kind,
            choice: msg.choice === undefined ? undefined : Number(msg.choice),
            decline: msg.decline === true,
          });
          break;

        case "peer.send":
          await this.requirePeers().send({ peerId: String(msg.peerId ?? ""), kind: msg.kind, payload: msg.payload });
          break;

        case "peer.dismiss":
          await this.requirePeers().dismiss(String(msg.requestId ?? ""));
          break;

        case "peer.remove":
          await this.requirePeers().remove(String(msg.peerId ?? ""));
          break;

        default:
          this.sendTo(client, {
            type: "error",
            code: "UNKNOWN_MESSAGE_TYPE",
            message: `Unsupported client message type.`,
          });
      }
    } catch (err) {
      threw = true;
      errDetail = msg?.type === "settings.update" ? "SETTINGS_ERROR"
        : err instanceof PeerUserError || String(msg?.type).startsWith("peer.") ? "PEER_ERROR" : "INTERNAL_ERROR";
      this.sendTo(client, {
        type: "error",
        requestId: msg?.type === "tts.request" ? msg.requestId : undefined,
        code: errDetail,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (active) { this.activeRequests--; this.metrics.setInFlight(this.activeRequests); }
      // shortcut: shared error sequence assumes a single-user local agent with rare overlapping errors; attach per-request context if multi-tenant.
      const ok = !threw && this.emittedErrorSeq === errorsBefore;
      this.metrics.recordRequest({
        action: String(msg?.type ?? "unknown"),
        latencyMs: round1(performance.now() - startedAt),
        ok,
        detail: ok ? undefined : (errDetail ?? this.lastErrorDetail),
      });
    }
  }
}
