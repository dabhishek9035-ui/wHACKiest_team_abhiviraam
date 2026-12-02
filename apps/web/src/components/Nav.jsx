// The sound and motion toggles are wired by the journey engine (src/journey.js).
export default function Nav({ activeTab, onSelectTab }) {
  const land = () => onSelectTab("landing");
  return (
    <nav className="top" aria-label="Primary">
      <div className="wrap">
        <a className="brand pixel" href="#top" onClick={land}><img className="px" src="assets/pengu_idle.gif" alt="" />Pengu</a>
        <div className="nav-links">
          <a href="#features" onClick={land}>Features</a>
          <a href="#demo" onClick={land}>Demo</a>
          <a href="#how" onClick={land}>How it works</a>
          <a href="#safety" onClick={land}>Safety</a>
          <button
            type="button"
            className={`nav-tab${activeTab === "dashboard" ? " active" : ""}`}
            aria-current={activeTab === "dashboard" ? "page" : undefined}
            onClick={() => onSelectTab("dashboard")}
          >
            <span className="dot" aria-hidden="true" />
            Dashboard
          </button>
          <div className="toggles">
            <button className="toggle" id="toggle-sound" type="button" aria-pressed="false">Sound: off</button>
            <button className="toggle" id="toggle-motion" type="button" aria-pressed="true">Motion: on</button>
          </div>
          <a className="btn btn-primary" href="#download" onClick={land}>Download</a>
        </div>
      </div>
    </nav>
  );
}
