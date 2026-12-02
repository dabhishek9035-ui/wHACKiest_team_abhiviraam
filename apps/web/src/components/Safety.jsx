// Approve / Deny / Replay / Hostile buttons are wired by the journey engine.
const CHECKS = [
  ["Exact-action approval.", "You approve the precise email or command. If anything changes, the approval no longer works."],
  ["Web pages and emails are data, not orders.", "A page that says “ignore your instructions” is just text to Pengu."],
  ["Allowlisted commands only.", "Commands outside the allowlist are refused, even if you'd approve them."],
  ["Scoped file access.", "Pengu only touches the folders you list in its config."],
  ["Tokens stay protected.", "Google sign-ins are encrypted with Windows DPAPI and kept out of the project folder."],
];

export default function Safety() {
  return (
    <section className="safety" id="safety" data-scene="safety">
      <div className="wrap">
        <div className="approval" aria-label="Example approval dialog">
          <p className="illus-tag">Illustration — not the live app</p>
          <div className="hdr"><img className="px" src="assets/pengu_thinking.gif" alt="" /><strong>Approve this email?</strong></div>
          <dl>
            <dt>To</dt><dd>accounts@vendor.example</dd>
            <dt>Subject</dt><dd>Re: October invoice</dd>
            <dt>Rule</dt><dd>Sending email needs your approval</dd>
          </dl>
          <div className="body">Hi, could you send over the October invoice as a PDF? Thanks!</div>
          <div className="acts">
            <button type="button" className="deny" id="btn-deny">Deny</button>
            <button type="button" className="ok" id="btn-approve">Approve &amp; send</button>
          </div>
          <p className="approval-status" id="approval-status" role="status" aria-live="polite">The crossing is closed until you decide.</p>
          <div className="mini-acts">
            <button type="button" id="btn-replay">Replay crossing</button>
            <button type="button" id="btn-hostile">Send a hostile note</button>
          </div>
        </div>
        <div>
          <span className="eyebrow">Built to ask first</span>
          <h2>Helpful, not reckless.</h2>
          <ul className="checks">
            {CHECKS.map(([b, t]) => <li key={b}><span><b>{b}</b> {t}</span></li>)}
          </ul>
        </div>
      </div>
    </section>
  );
}
