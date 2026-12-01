import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHmac, randomBytes } from "node:crypto";
import type { ToolContext, ToolResult } from "../types.js";

export async function chromeSession(tool: string, args: Record<string, unknown>, ctx: ToolContext,
  whenDisconnected?: () => ToolResult): Promise<ToolResult> {
  const profile = args.profile ?? "Default";
  if (typeof profile !== "string" || !/^(Default|Profile [1-9][0-9]*)$/.test(profile)) throw Error("Invalid Chrome profile.");
  if (!ctx.env.LOCALAPPDATA) {
    if (whenDisconnected) return whenDisconnected();
    throw Error("The Chrome session connector requires Windows local app data.");
  }
  const filename = join(ctx.env.LOCALAPPDATA, "Pengu", "Chrome", profile, "session.json");
  let endpoint: string;
  let token: string;
  try {
    const session = JSON.parse(await readFile(filename, "utf8"));
    if (!Number.isInteger(session.port) || session.port < 1 || session.port > 65535 || !/^[a-f0-9]{64}$/.test(session.token)) throw Error();
    endpoint = "http://127.0.0.1:" + session.port;
    token = session.token;
    const nonce = randomBytes(16).toString("hex");
    const proof = await fetch(endpoint + "/" + nonce, { redirect: "error", signal: AbortSignal.timeout(2000) });
    if (!proof.ok || await proof.text() !== createHmac("sha256", token).update(nonce).digest("hex")) throw Error();
  } catch {
    if (whenDisconnected) return whenDisconnected();
    throw Error("Chrome profile " + profile + " is disconnected. Open Chrome and enable its Pengu extension (see README, Chrome session setup).");
  }
  const policy = { schemes: ctx.urlPolicy.schemes.length ? ctx.urlPolicy.schemes : ["http:", "https:"],
    blockedHosts: (ctx.urlPolicy.blockedHosts ?? []).map(host => host.toLowerCase()) };
  const response = await fetch(endpoint, {
    method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    redirect: "error", body: JSON.stringify({ tool, args, policy }), signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw Error("Chrome did not confirm this action (HTTP " + response.status + ").");
  return { ...await response.json() as ToolResult, tool, untrusted: true };
}
