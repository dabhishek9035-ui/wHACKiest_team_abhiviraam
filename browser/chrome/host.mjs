import http from "node:http";
import { randomBytes, randomUUID, createHmac } from "node:crypto";
import { writeFileSync, renameSync, readFileSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";

const session = fileURLToPath(new URL("session.json", import.meta.url));
const token = randomBytes(32).toString("hex");
const pending = new Map();
const server = http.createServer(async (req, res) => {
  const challenge = req.url?.slice(1);
  if (req.method === "GET" && !req.headers.origin && /^[a-f0-9]{32}$/.test(challenge)) {
    res.end(createHmac("sha256", token).update(challenge).digest("hex"));
    return;
  }
  if (req.headers.origin || req.method !== "POST" || req.headers.authorization !== "Bearer " + token) {
    res.writeHead(403).end(); return;
  }
  try {
    req.setEncoding("utf8");
    let body = "";
    for await (const chunk of req) {
      body += chunk.toString();
      if (Buffer.byteLength(body) > 20000) throw Error("Browser request too large.");
    }
    const message = JSON.parse(body);
    const id = randomUUID();
    const bytes = Buffer.from(JSON.stringify({ ...message, id }));
    const header = Buffer.alloc(4);
    header.writeUInt32LE(bytes.length);
    const timeout = setTimeout(() => {
      pending.delete(id);
      res.writeHead(504).end("Chrome did not confirm the action.");
    }, 12000);
    pending.set(id, result => { clearTimeout(timeout); res.end(JSON.stringify(result)); });
    process.stdout.write(Buffer.concat([header, bytes]));
  } catch { res.writeHead(400).end(); }
});
let buffer = Buffer.alloc(0);
process.stdin.on("data", chunk => {
  buffer = Buffer.concat([buffer, chunk]);
  while (buffer.length >= 4) {
    const length = buffer.readUInt32LE(0);
    if (length > 512000) process.exit(1);
    if (buffer.length < length + 4) break;
    const { id, result } = JSON.parse(buffer.subarray(4, length + 4).toString());
    buffer = buffer.subarray(length + 4);
    pending.get(id)?.(result);
    pending.delete(id);
  }
});
process.stdin.on("end", () => process.exit(0));
server.listen(0, "127.0.0.1", () => {
  const temp = session + "." + process.pid;
  writeFileSync(temp, JSON.stringify({ port: server.address().port, token }), { mode: 0o600 });
  renameSync(temp, session);
});
process.on("exit", () => {
  try { if (JSON.parse(readFileSync(session)).token === token) unlinkSync(session); } catch {}
});
