// Spawns: a relay (in this process) + two separate peer processes, then runs
// the full ask/reply round trip. Exit code 0 = Step 1 check passed.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRelay } from "../../../relay/src/server.js";

const relay = await startRelay({ port: 0 });
const url = `ws://127.0.0.1:${relay.port}`;
const dirA = mkdtempSync(join(tmpdir(), "pengu-A-"));
const dirB = mkdtempSync(join(tmpdir(), "pengu-B-"));

function proc(dir: string) {
  const p = spawn(process.execPath, ["--import", "tsx", "scripts/peer-cli.ts", "--dir", dir], { stdio: "pipe" }) as ChildProcessWithoutNullStreams;
  const lines: string[] = [];
  let buf = "";
  p.stdout.on("data", (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      lines.push(buf.slice(0, i));
      buf = buf.slice(i + 1);
    }
  });
  p.stderr.on("data", (d) => process.stderr.write(d));
  const waitFor = async (re: RegExp, from = 0, ms = 6000): Promise<string> => {
    const end = Date.now() + ms;
    for (;;) {
      const hit = lines.slice(from).find((l) => re.test(l));
      if (hit) return hit;
      if (Date.now() > end) throw new Error(`timeout waiting for ${re}\n${lines.join("\n")}`);
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  return { p, lines, waitFor, cmd: (c: string) => p.stdin.write(c + "\n") };
}

const A = proc(dirA);
const B = proc(dirB);
const json = (l: string) => JSON.parse(l.replace(/^(OUT|EVENT) /, ""));
let ok = false;
try {
  A.cmd(`invite ${url} Riya`);
  const { invite, peerId } = json(await A.waitFor(/^OUT .*invite/));
  console.log("A made an invite for peer", peerId);

  B.cmd(`accept ${invite} Dev`);
  await B.waitFor(/^OUT .*peerId/);
  await A.waitFor(/"type":"presence".*"online":true/);
  console.log("A and B are both online in the room");

  A.cmd(`ask ${peerId} Pizza or dosa? | Pizza | Dosa`);
  const sent = json(await A.waitFor(/^OUT .*"status":"sent"/));
  const inc = json(await B.waitFor(/"type":"incoming"/));
  console.log("B received:", JSON.stringify(inc.envelope.payload));
  if (inc.envelope.id !== sent.id) throw new Error("id mismatch");

  B.cmd(`reply ${peerId} ${sent.id} 1`);
  const ans = json(await A.waitFor(/"type":"answered"/));
  console.log("A got the answer: choice =", ans.envelope.payload.choice, "(Dosa)");
  ok = ans.envelope.payload.choice === 1;
} catch (e) {
  console.error("FAILED:", (e as Error).message);
} finally {
  const exited = (p: ChildProcessWithoutNullStreams) =>
    new Promise<void>((res) => (p.exitCode !== null ? res() : p.once("exit", () => res())));
  A.cmd("quit");
  B.cmd("quit");
  await Promise.race([Promise.all([exited(A.p), exited(B.p)]), new Promise((r) => setTimeout(r, 3000))]);
  A.p.kill();
  B.p.kill();
  await relay.close();
  rmSync(dirA, { recursive: true, force: true, maxRetries: 3 });
  rmSync(dirB, { recursive: true, force: true, maxRetries: 3 });
}
console.log(ok ? "\nPASS: two processes exchanged encrypted messages" : "\nFAIL");
process.exit(ok ? 0 : 1);
