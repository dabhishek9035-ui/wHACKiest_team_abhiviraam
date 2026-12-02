import { useEffect, useRef, useState } from "react";
import { DownloadIcon } from "./icons.jsx";

export const REPO = "https://github.com/dabhishek9035-ui/wHACKiest_team_abhiviraam";

// [comment, command] rows; an empty row is a blank line.
const SCRIPT = [
  ["# 1. Get the code"],
  [null, `git clone ${REPO}`],
  [null, "cd wHACKiest_team_abhiviraam"],
  [null, "pnpm.cmd install"],
  ["# add your keys", "Copy-Item .env.example .env"],
  [],
  ["# 2. Build and start the agent"],
  [null, "pnpm.cmd build"],
  [null, "pnpm.cmd --filter @pengu/agent start"],
  [],
  ["# 3. In a second terminal, start the pet"],
  [null, "cd apps/desktop"],
  [null, "cargo tauri dev"],
];

function Line({ row: [comment, cmd] }) {
  if (cmd) return <><span className="p">&gt; </span>{cmd}{comment && <>{"   "}<span className="c">{comment}</span></>}{"\n"}</>;
  return comment ? <><span className="c">{comment}</span>{"\n"}</> : "\n";
}

export default function Download() {
  const [label, setLabel] = useState("Copy");
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    const text = SCRIPT.filter(([, cmd]) => cmd).map(([, cmd]) => cmd).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setLabel("Copied!");
    } catch {
      setLabel("Copy failed");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setLabel("Copy"), 1500);
  }

  return (
    <section id="download" data-scene="download">
      <div className="wrap">
        <div className="download-box">
          <div>
            <span className="eyebrow">Get Pengu</span>
            <h2>Bring Pengu to your desktop.</h2>
            <p>Pengu is free and open source. Grab the code from GitHub, add your API keys, and run it.</p>
            <div className="gh-row">
              <a className="btn btn-primary" id="download-link" href={REPO} target="_blank" rel="noopener"><DownloadIcon />Get Pengu on GitHub</a>
              {/* The engine plants this flag when Pengu reaches it. */}
              <span className="gh-flag" id="gh-flag" aria-hidden="true" />
              <a className="btn btn-ghost" href={`${REPO}#readme`} target="_blank" rel="noopener">Setup guide</a>
            </div>
            <ul className="req">
              <li>Windows 10 or 11</li>
              <li>Node.js 20+, pnpm 9.12</li>
              <li>Rust (MSVC) + WebView2 for the desktop app</li>
              <li>Sarvam &amp; ElevenLabs API keys; Google OAuth client for Gmail</li>
            </ul>
          </div>
          <div className="term">
            <div className="bar"><i /><i /><i />&nbsp;PowerShell<button className="copy" type="button" onClick={copy}>{label}</button></div>
            <pre id="cmds">{SCRIPT.map((row, i) => <Line row={row} key={i} />)}</pre>
          </div>
        </div>
      </div>
    </section>
  );
}
