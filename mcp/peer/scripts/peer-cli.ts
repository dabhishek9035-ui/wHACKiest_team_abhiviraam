// Tiny REPL around PeerCore for manual tests. One process = one "laptop".
//   tsx scripts/peer-cli.ts --dir /tmp/pengu-a
// Commands (stdin, one per line):
//   invite <relayUrl> <label>
//   accept <inviteString> <label>
//   list
//   ask <peerId> <question> | <opt1> | <opt2> [| <opt3> | <opt4>]
//   reply <peerId> <requestId> <choiceIndex>
//   quit
// Every event is printed as one JSON line prefixed with "EVENT ".
import { createInterface } from "node:readline";
import { PeerCore, type PeerEvent } from "../src/index.js";

const dirIdx = process.argv.indexOf("--dir");
const dir = dirIdx > 0 ? process.argv[dirIdx + 1]! : "./.pengu-peer-dev";
const core = new PeerCore({ dir });
core.on("event", (e: PeerEvent) => console.log("EVENT " + JSON.stringify(e)));
core.start();

const out = (o: unknown) => console.log("OUT " + JSON.stringify(o));
const rl = createInterface({ input: process.stdin });
rl.on("line", async (line) => {
  const [cmd, ...rest] = line.trim().split(" ");
  const arg = rest.join(" ");
  try {
    if (cmd === "invite") {
      const [relayUrl, ...l] = rest;
      out(core.createInvite({ relayUrl: relayUrl!, label: l.join(" ") || "friend" }));
    } else if (cmd === "accept") {
      const [invite, ...l] = rest;
      out(core.acceptInvite({ invite: invite!, label: l.join(" ") || "friend" }));
    } else if (cmd === "list") {
      out(core.list());
    } else if (cmd === "ask") {
      const [peerId, ...more] = rest;
      const [question, ...options] = more.join(" ").split("|").map((s) => s.trim());
      out(await core.send({ peerId: peerId!, kind: "ask", payload: { question, options } }));
    } else if (cmd === "reply") {
      const [peerId, requestId, idx] = rest;
      out(await core.send({ peerId: peerId!, kind: "ask", replyTo: requestId, payload: { choice: Number(idx) } }));
    } else if (cmd === "quit") {
      core.close();
      process.exit(0);
    } else if (arg || cmd) {
      out({ error: "unknown command" });
    }
  } catch (e) {
    out({ error: (e as Error).message });
  }
});
