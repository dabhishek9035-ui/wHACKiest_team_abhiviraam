/**
 * Pengu Meets Pengu, Part 6: venue network check.
 *
 *   pnpm --filter @pengu/mcp-peer check:venue wss://relay.example.com
 *
 * Run it on the venue Wi-Fi before the demo. It opens two throwaway relay
 * connections (a fresh random room, nothing paired, nothing stored), sends one
 * encrypted frame each way and reports what worked. Venue networks often block
 * every port except 443, so a relay on wss://...:443 is the safe choice.
 */
import { lookup } from "node:dns/promises";
import { pathToFileURL } from "node:url";
import { aad, deriveKeys, encrypt, decrypt, newSecret } from "../src/crypto.js";
import { RelayClient } from "../src/relay-client.js";

export interface Step {
  name: string;
  ok: boolean;
  ms?: number;
  note?: string;
}
export interface VenueReport {
  ok: boolean;
  steps: Step[];
  warnings: string[];
}

const HINTS: Record<string, string> = {
  dns: "The name does not resolve. Check the URL, or the venue DNS blocks it (try a phone hotspot).",
  connect: "Could not open the WebSocket. The port may be blocked: host the relay on wss:// port 443.",
  auth: "The relay refused the hello. Is this really a Pengu relay, and is it the same version?",
  frame: "Connected, but frames did not pass. A proxy may be cutting WebSocket traffic.",
};

export async function venueCheck(url: string, opts: { timeoutMs?: number } = {}): Promise<VenueReport> {
  const timeoutMs = opts.timeoutMs ?? 8000;
  const steps: Step[] = [];
  const warnings: string[] = [];
  const fail = (name: string, note?: string): VenueReport => {
    steps.push({ name, ok: false, note: note ?? HINTS[name] });
    return { ok: false, steps, warnings };
  };

  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return fail("url", "Not a valid URL. Example: wss://relay.example.com");
  }
  if (u.protocol !== "wss:" && u.protocol !== "ws:") return fail("url", "Use a ws:// or wss:// URL.");
  if (u.protocol === "ws:") warnings.push("Not encrypted at the transport (ws://). Fine on localhost; use wss:// at the venue.");
  const port = u.port || (u.protocol === "wss:" ? "443" : "80");
  if (port !== "443" && !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) {
    warnings.push(`Port ${port}: venue Wi-Fi often allows only 443. Prefer wss://<host> on 443.`);
  }
  if (process.env["HTTPS_PROXY"] || process.env["https_proxy"]) {
    warnings.push("HTTPS_PROXY is set. Node's WebSocket does not use it; the check goes direct.");
  }

  // DNS
  const t0 = Date.now();
  try {
    await lookup(u.hostname.replace(/^\[|\]$/g, ""));
    steps.push({ name: "dns", ok: true, ms: Date.now() - t0 });
  } catch {
    return fail("dns");
  }

  // Two clients in a fresh random room.
  const secret = newSecret();
  const ka = deriveKeys(secret, "a");
  const kb = deriveKeys(secret, "b");
  const a = new RelayClient({ url, roomId: ka.roomId, role: "a", token: ka.relayToken, ackTimeoutMs: timeoutMs });
  const b = new RelayClient({ url, roomId: kb.roomId, role: "b", token: kb.relayToken, ackTimeoutMs: timeoutMs });
  const fatal: string[] = [];
  a.on("fatal", (r) => fatal.push(String(r)));
  b.on("fatal", (r) => fatal.push(String(r)));
  // RelayClient retries quietly on errors; we only care whether it got ready in time.
  a.on("error", () => {});
  b.on("error", () => {});

  const until = async (cond: () => boolean): Promise<boolean> => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      if (cond()) return true;
      if (fatal.length) return false;
      await new Promise((r) => setTimeout(r, 25));
    }
    return cond();
  };

  try {
    const t1 = Date.now();
    a.start();
    b.start();
    if (!(await until(() => a.connected && b.connected))) return fail(fatal.length ? "auth" : "connect");
    steps.push({ name: "connect", ok: true, ms: Date.now() - t1 });
    if (!(await until(() => a.peerOnline && b.peerOnline))) return fail("frame", "Both connected but cannot see each other.");

    const roundTrip = async (from: RelayClient, to: RelayClient, k: typeof ka, kr: typeof kb, name: string) => {
      const probe = `venue-check ${name} ${Date.now()}`;
      const got = new Promise<string>((resolve) => {
        to.once("frame", (_mid: string, d: string) => {
          try {
            resolve(decrypt(kr.recvKey, aad(kr.roomId, kr.recvDir), d).toString("utf8"));
          } catch {
            resolve("");
          }
        });
      });
      const t2 = Date.now();
      await from.send(encrypt(k.sendKey, aad(k.roomId, k.sendDir), Buffer.from(probe)));
      const timer = new Promise<string>((r) => setTimeout(() => r("timeout"), timeoutMs));
      const text = await Promise.race([got, timer]);
      if (text !== probe) throw new Error(text === "timeout" ? "no frame arrived" : "frame came back changed");
      steps.push({ name, ok: true, ms: Date.now() - t2 });
    };
    try {
      await roundTrip(a, b, ka, kb, "frame a->b");
      await roundTrip(b, a, kb, ka, "frame b->a");
    } catch (e) {
      return fail("frame", `${HINTS["frame"]} (${(e as Error).message})`);
    }
    const slow = steps.find((s) => (s.ms ?? 0) > 1500);
    if (slow) warnings.push(`${slow.name} took ${slow.ms} ms. The demo will work but walks may look late.`);
    return { ok: true, steps, warnings };
  } finally {
    a.stop();
    b.stop();
  }
}

export function formatReport(url: string, r: VenueReport): string {
  const lines = [`Venue check for ${url}`];
  for (const s of r.steps) {
    lines.push(`  ${s.ok ? "PASS" : "FAIL"}  ${s.name}${s.ms !== undefined ? ` (${s.ms} ms)` : ""}${s.note ? `\n        ${s.note}` : ""}`);
  }
  for (const w of r.warnings) lines.push(`  WARN  ${w}`);
  lines.push(r.ok ? "Result: OK, peers can talk through this relay from here." : "Result: NOT OK. Use the backup video (docs/pengu-meets-pengu/DEMO_BACKUP.md).");
  return lines.join("\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const url = process.argv[2] ?? process.env["PENGU_RELAY_URL"];
  if (!url) {
    console.error("usage: venue-check <wss://relay-host>   (or set PENGU_RELAY_URL)");
    process.exit(2);
  }
  const report = await venueCheck(url);
  console.log(formatReport(url, report));
  process.exit(report.ok ? 0 : 1);
}
