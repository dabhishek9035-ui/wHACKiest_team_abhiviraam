import { createServer, type Server } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { WebSocketServer, WebSocket, type RawData } from "ws";
import {
  CLOSE,
  LIMITS,
  MID_RE,
  ROOM_RE,
  TOKEN_RE,
  type Role,
  type ServerFrame,
} from "./protocol.js";

export interface RelayOptions {
  port: number;
  host?: string;
  maxRooms?: number;
  /** Idle empty rooms older than this are removed. */
  roomIdleMs?: number;
  log?: (line: string) => void;
}

export interface RelayHandle {
  port: number;
  roomCount(): number;
  close(): Promise<void>;
}

interface Queued {
  mid: string;
  d: string;
  at: number;
}

interface Room {
  tokenHash: Buffer;
  members: Partial<Record<Role, WebSocket>>;
  queues: Record<Role, Queued[]>;
  lastActive: number;
}

interface Conn {
  room?: Room;
  roomId?: string;
  role?: Role;
  tokens: number;
  lastRefill: number;
  alive: boolean;
}

const other = (r: Role): Role => (r === "a" ? "b" : "a");
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest();

function send(ws: WebSocket, f: ServerFrame): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(f));
}

export async function startRelay(opts: RelayOptions): Promise<RelayHandle> {
  const log = opts.log ?? (() => {});
  const maxRooms = opts.maxRooms ?? 1000;
  const roomIdleMs = opts.roomIdleMs ?? 24 * 3600 * 1000;
  const rooms = new Map<string, Room>();
  const conns = new WeakMap<WebSocket, Conn>();

  const http: Server = createServer((req, res) => {
    if (req.url === "/healthz") {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const wss = new WebSocketServer({ server: http, maxPayload: LIMITS.maxFrameBytes });

  wss.on("connection", (ws) => {
    const c: Conn = { tokens: LIMITS.burst, lastRefill: Date.now(), alive: true };
    conns.set(ws, c);

    const helloTimer = setTimeout(() => {
      if (!c.room) ws.close(CLOSE.badHello, "hello timeout");
    }, LIMITS.helloTimeoutMs);

    ws.on("pong", () => {
      c.alive = true;
    });

    ws.on("message", (raw: RawData, isBinary: boolean) => {
      if (isBinary) {
        ws.close(1003, "text only");
        return;
      }
      let f: unknown;
      try {
        f = JSON.parse(raw.toString("utf8"));
      } catch {
        ws.close(CLOSE.badHello, "bad json");
        return;
      }
      if (typeof f !== "object" || f === null) {
        ws.close(CLOSE.badHello, "bad frame");
        return;
      }
      const frame = f as Record<string, unknown>;

      if (!c.room) {
        handleHello(ws, c, frame, helloTimer);
        return;
      }
      if (frame["t"] !== "msg") {
        send(ws, { t: "error", code: "unexpected_frame" });
        return;
      }
      handleMsg(ws, c, frame);
    });

    ws.on("close", () => {
      clearTimeout(helloTimer);
      if (c.room && c.role && c.room.members[c.role] === ws) {
        delete c.room.members[c.role];
        c.room.lastActive = Date.now();
        const peer = c.room.members[other(c.role)];
        if (peer) send(peer, { t: "peer", online: false });
      }
    });

    ws.on("error", () => {
      /* close handler does the cleanup */
    });
  });

  function handleHello(
    ws: WebSocket,
    c: Conn,
    frame: Record<string, unknown>,
    helloTimer: NodeJS.Timeout,
  ): void {
    const { t, room: roomId, role, token } = frame;
    if (
      t !== "hello" ||
      typeof roomId !== "string" ||
      !ROOM_RE.test(roomId) ||
      (role !== "a" && role !== "b") ||
      typeof token !== "string" ||
      !TOKEN_RE.test(token)
    ) {
      ws.close(CLOSE.badHello, "bad hello");
      return;
    }
    const tokenHash = sha(token);
    let room = rooms.get(roomId);
    if (!room) {
      if (rooms.size >= maxRooms) {
        ws.close(CLOSE.roomsFull, "relay full");
        return;
      }
      room = {
        tokenHash,
        members: {},
        queues: { a: [], b: [] },
        lastActive: Date.now(),
      };
      rooms.set(roomId, room);
      log(`room created ${roomId.slice(0, 6)}`);
    } else if (
      room.tokenHash.length !== tokenHash.length ||
      !timingSafeEqual(room.tokenHash, tokenHash)
    ) {
      ws.close(CLOSE.authFailed, "auth failed");
      return;
    }

    clearTimeout(helloTimer);
    const previous = room.members[role];
    if (previous && previous !== ws) previous.close(CLOSE.replaced, "replaced");
    room.members[role] = ws;
    room.lastActive = Date.now();
    c.room = room;
    c.roomId = roomId;
    c.role = role;

    const peer = room.members[other(role)];
    send(ws, { t: "ready", peerOnline: !!peer });
    if (peer) send(peer, { t: "peer", online: true });
    flushQueue(room, role);
  }

  function flushQueue(room: Room, role: Role): void {
    const ws = room.members[role];
    if (!ws) return;
    const q = room.queues[role];
    const now = Date.now();
    while (q.length) {
      const item = q.shift()!;
      if (now - item.at > LIMITS.queueTtlMs) continue;
      send(ws, { t: "msg", mid: item.mid, d: item.d });
    }
  }

  function handleMsg(ws: WebSocket, c: Conn, frame: Record<string, unknown>): void {
    const room = c.room!;
    const role = c.role!;
    const { mid, d } = frame;
    if (typeof mid !== "string" || !MID_RE.test(mid)) {
      send(ws, { t: "error", code: "bad_msg" });
      return;
    }
    if (typeof d !== "string" || d.length === 0 || d.length > LIMITS.maxDataChars) {
      send(ws, { t: "ack", mid, status: "rejected", reason: "too_large" });
      return;
    }
    // token bucket
    const now = Date.now();
    c.tokens = Math.min(
      LIMITS.burst,
      c.tokens + ((now - c.lastRefill) / 1000) * LIMITS.refillPerSec,
    );
    c.lastRefill = now;
    if (c.tokens < 1) {
      send(ws, { t: "ack", mid, status: "rejected", reason: "rate_limited" });
      return;
    }
    c.tokens -= 1;

    room.lastActive = now;
    const to = other(role);
    const peer = room.members[to];
    if (peer && peer.readyState === WebSocket.OPEN) {
      send(peer, { t: "msg", mid, d });
      send(ws, { t: "ack", mid, status: "forwarded" });
      return;
    }
    const q = room.queues[to];
    while (q.length && now - q[0]!.at > LIMITS.queueTtlMs) q.shift();
    if (q.length >= LIMITS.queueMax) {
      send(ws, { t: "ack", mid, status: "rejected", reason: "queue_full" });
      return;
    }
    q.push({ mid, d, at: now });
    send(ws, { t: "ack", mid, status: "queued" });
  }

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      const c = conns.get(ws);
      if (!c) continue;
      if (!c.alive) {
        ws.terminate();
        continue;
      }
      c.alive = false;
      ws.ping();
    }
  }, 20_000);

  const gc = setInterval(() => {
    const now = Date.now();
    for (const [id, room] of rooms) {
      if (!room.members.a && !room.members.b && now - room.lastActive > roomIdleMs) {
        rooms.delete(id);
      }
    }
  }, 60_000);
  heartbeat.unref();
  gc.unref();

  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(opts.port, opts.host ?? "127.0.0.1", () => resolve());
  });
  const addr = http.address();
  const port = typeof addr === "object" && addr ? addr.port : opts.port;
  log(`relay listening on ${port}`);

  return {
    port,
    roomCount: () => rooms.size,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(heartbeat);
        clearInterval(gc);
        for (const ws of wss.clients) ws.terminate();
        wss.close(() => http.close(() => resolve()));
      }),
  };
}
