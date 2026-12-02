const Node = ({ stone, center, tag, title, items }) => (
  <div className={center ? "node center" : "node"} data-stone={stone}>
    <span className="tag">{tag}</span>
    <h3>{title}</h3>
    <ul>{items.map((t) => <li key={t}>{t}</li>)}</ul>
  </div>
);

const Arrow = ({ top, bottom }) => (
  <div className="arrow"><b>⇄</b>{top}<br />{bottom}</div>
);

export default function HowItWorks() {
  return (
    <section className="how" id="how" data-scene="how">
      <div className="wrap">
        <div className="section-head">
          <span className="eyebrow">How it works</span>
          <h2>Your desktop, a local agent, and small tool servers.</h2>
          <p>The UI only talks to an agent on your own machine. The agent plans the work, checks each step against your rules, and calls the right tool.</p>
        </div>
        <div className="arch">
          <Node stone={0} tag="apps/desktop" title="Desktop pet" items={["Tauri + React", "Quick request & Workspace", "Approvals & history"]} />
          <Arrow top="local" bottom="WebSocket" />
          <Node stone={1} center tag="services/agent" title="Pengu agent"
            items={["Plans each request", "Policy gate: checks every step", "Issues exact-action approvals", "Keeps API keys out of the UI"]} />
          <Arrow top="MCP" bottom="stdio" />
          <Node stone={2} tag="mcp/*" title="Tool servers" items={["Gmail & Calendar", "Local files, apps, shell", "Chrome extension"]} />
        </div>
        <p className="note-muted">Chat runs on Sarvam and voice on ElevenLabs, both cloud services. Privacy Mode turns both off. Task state, rules and approvals stay on your PC.</p>
      </div>
    </section>
  );
}
