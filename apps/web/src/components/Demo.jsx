// Set to a YouTube embed URL ("https://www.youtube.com/embed/VIDEO_ID") or a file in public/ ("assets/demo.mp4").
export const DEMO_VIDEO = "";

const STEPS = [
  ["Ask", "Type or say a request. Pengu shows the plan it will follow."],
  ["Work", "It searches and reads the thread, then writes a draft in Gmail."],
  ["Check", "“Send it” pauses the task and shows the exact recipient, subject and body."],
  ["Approve", "You approve, the mail goes out, and the result is saved to History."],
];

function Video({ src }) {
  if (/\.(mp4|webm)$/i.test(src)) return <video src={src} controls playsInline preload="metadata" />;
  return (
    <iframe src={src} title="Pengu demo" allowFullScreen
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture" />
  );
}

export default function Demo() {
  return (
    <section id="demo" data-scene="demo">
      <div className="wrap">
        <div className="section-head">
          <span className="eyebrow">See it in action</span>
          <h2>Watch Pengu read, draft, ask and send.</h2>
          <p>A full walkthrough: a typed request becomes a visible plan, Gmail does the work, and nothing is sent until you approve it.</p>
        </div>

        {/* The engine opens the doors (adds "open") when this scrolls into view. */}
        <div className="shoji" id="shoji">
          <div className="demo-frame" id="demo-frame">
            {DEMO_VIDEO ? <Video src={DEMO_VIDEO} /> : (
              <div className="demo-placeholder">
                <img className="px" src="assets/pengu_working.gif" alt="" />
                <strong>Demo video coming soon</strong>
                <p>Pengu is still editing the footage. In the meantime, here's what the demo covers ↓</p>
              </div>
            )}
          </div>
          <div className="shoji-door left" aria-hidden="true" />
          <div className="shoji-door right" aria-hidden="true" />
        </div>

        <div className="story">
          {/* The engine paints the daruma inside this box. */}
          <div className="daruma-box" id="daruma-box" role="img" aria-label="Daruma: no eyes painted yet" />
          <div className="steps">
            {STEPS.map(([h, p]) => <div className="step" key={h}><h3>{h}</h3><p>{p}</p></div>)}
          </div>
        </div>
      </div>
    </section>
  );
}
