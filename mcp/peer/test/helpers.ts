import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRelay, type RelayHandle } from "../../../relay/src/server.js";
import { PeerCore, type PeerEvent } from "../src/index.js";

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function until<T>(fn: () => T | undefined | false, ms = 4000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("timeout waiting for condition");
    await sleep(15);
  }
}

export interface Rig {
  relay: RelayHandle;
  url: string;
  mk(name: string): { core: PeerCore; dir: string; events: PeerEvent[] };
  cleanup(): Promise<void>;
}

export async function rig(): Promise<Rig> {
  const relay = await startRelay({ port: 0 });
  const url = `ws://127.0.0.1:${relay.port}`;
  const dirs: string[] = [];
  const cores: PeerCore[] = [];
  return {
    relay,
    url,
    mk() {
      const dir = mkdtempSync(join(tmpdir(), "pengu-peer-"));
      dirs.push(dir);
      const core = new PeerCore({ dir });
      cores.push(core);
      const events: PeerEvent[] = [];
      core.on("event", (e: PeerEvent) => events.push(e));
      core.start();
      return { core, dir, events };
    },
    async cleanup() {
      for (const c of cores) c.close();
      await relay.close();
      for (const d of dirs) rmSync(d, { recursive: true, force: true });
    },
  };
}
