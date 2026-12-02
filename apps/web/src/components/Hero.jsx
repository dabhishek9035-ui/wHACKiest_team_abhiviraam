import { DownloadIcon, PlayIcon } from "./icons.jsx";

export default function Hero() {
  return (
    <header className="hero" data-scene="hero">
      <div className="wrap">
        <div>
          <span className="eyebrow">Desktop companion for Windows</span>
          <h1>A tiny penguin that <span className="pixel">gets things done.</span></h1>
          <p className="lede">
            Pengu lives on your desktop. Talk or type, and it reads your inbox, drafts replies, checks your calendar,
            drives your Chrome tabs and tidies local files — and stops to ask before doing anything that matters.
          </p>
          <div className="ctas">
            <a className="btn btn-primary" href="#download"><DownloadIcon />Download Pengu</a>
            <a className="btn btn-ghost" href="#demo"><PlayIcon />Watch the demo</a>
          </div>
          <div className="meta"><span>Windows 10 / 11</span><span>Voice + text</span><span>Approval before sending</span></div>
        </div>
        {/* The journey engine draws Pengu here and shows the bubble. */}
        <div className="hero-pet" id="hero-stage">
          <div className="bubble" aria-hidden="true">Drafted your reply. Want me to send it?</div>
          <span className="sr-only">Pengu, a pixel-art penguin in a blue scarf, steps through a noren curtain and waves.</span>
        </div>
      </div>
    </header>
  );
}
