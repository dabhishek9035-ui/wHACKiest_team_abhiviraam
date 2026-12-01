import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const cwd = fileURLToPath(new URL("..", import.meta.url));
const run = (env: Record<string, string>) => ({
  command: process.execPath,
  args: ["--import", "tsx", "src/server.ts"],
  cwd,
  env: { PATH: process.env["PATH"] ?? "", ...env },
});

test("server refuses to start with a 16-char secret and says why", () => {
  const dir = mkdtempSync(join(tmpdir(), "pengu-stdio-"));
  try {
    const r = run({ PENGU_APPROVAL_SECRET: "x".repeat(16), PENGU_PEER_DIR: dir });
    const out = spawnSync(r.command, r.args, { cwd, env: r.env, encoding: "utf8", timeout: 15000 });
    assert.equal(out.status, 2);
    assert.match(out.stderr, /at least 32/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("real stdio server: lists tools, denies unapproved send, never writes logs to stdout", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pengu-stdio-"));
  const t = new StdioClientTransport(run({ PENGU_APPROVAL_SECRET: "x".repeat(40), PENGU_PEER_DIR: dir }));
  const client = new Client({ name: "t", version: "0" });
  try {
    await client.connect(t);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((x) => x.name).sort(), [
      "peer_dismiss",
      "peer_inbox",
      "peer_list",
      "peer_pair_accept",
      "peer_pair_create",
      "peer_poll",
      "peer_preview",
      "peer_remove",
      "peer_send",
    ]);
    const res: any = await client.callTool({
      name: "peer_send",
      arguments: { peerId: "nobody", kind: "ask", payload: { question: "hi", options: ["a", "b"] } },
    });
    assert.equal(res.isError, true);
    assert.equal(JSON.parse(res.content[0].text).error, "unknown_peer");
  } finally {
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
