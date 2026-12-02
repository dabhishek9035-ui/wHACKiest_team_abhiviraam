// The sound and motion toggles are wired by the journey engine (src/journey.js).
export default function Nav() {
  return (
    <nav className="top" aria-label="Primary">
      <div className="wrap">
        <a className="brand pixel" href="#top"><img className="px" src="assets/pengu_idle.gif" alt="" />Pengu</a>
        <div className="nav-links">
          <a href="#features">Features</a>
          <a href="#demo">Demo</a>
          <a href="#how">How it works</a>
          <a href="#safety">Safety</a>
          <div className="toggles">
            <button className="toggle" id="toggle-sound" type="button" aria-pressed="false">Sound: off</button>
            <button className="toggle" id="toggle-motion" type="button" aria-pressed="true">Motion: on</button>
          </div>
          <a className="btn btn-primary" href="#download">Download</a>
        </div>
      </div>
    </nav>
  );
}
