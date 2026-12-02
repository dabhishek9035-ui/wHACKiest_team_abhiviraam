import { useEffect, useState } from "react";
import Dashboard from "./components/Dashboard.jsx";
import Nav from "./components/Nav.jsx";
import Hero from "./components/Hero.jsx";
import Features from "./components/Features.jsx";
import Demo from "./components/Demo.jsx";
import HowItWorks from "./components/HowItWorks.jsx";
import Safety from "./components/Safety.jsx";
import Moods from "./components/Moods.jsx";
import Download, { REPO } from "./components/Download.jsx";
import { startJourney } from "./journey.js";

/*
 * The page is React markup. The pixel-art world (canvases, walking Pengu, lanterns, shoji
 * doors, daruma, approval crossing, moods, sound/motion toggles) is the original canvas
 * engine from website/journey.js. It finds its elements by id/class, so those elements
 * render once and React never re-renders them.
 */
export default function App() {
  const fromHash = () => (window.location.hash === "#dashboard" ? "dashboard" : "landing");
  const [tab, setTab] = useState(fromHash);

  useEffect(() => {
    startJourney();
    const onHash = () => setTab(fromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const selectTab = (next) => {
    setTab(next);
    if (next === "dashboard") {
      window.location.hash = "#dashboard";
      window.scrollTo({ top: 0, behavior: "instant" });
    } else if (window.location.hash === "#dashboard") {
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  };

  return (
    <>
      <canvas id="sky" aria-hidden="true" />
      <Nav activeTab={tab} onSelectTab={selectTab} />
      <main id="top" hidden={tab === "dashboard"}>
        <Hero />
        <Features />
        <Demo />
        <HowItWorks />
        <Safety />
        <Moods />
        <Download />
      </main>
      {tab === "dashboard" && <Dashboard />}
      <footer data-scene="footer">
        <div className="wrap">
          <span><img className="px walker" src="assets/pengu_side_view.png" alt="" /> <span className="pixel">Pengu</span> · built by Team Abhiviraam</span>
          <span><a href={REPO} target="_blank" rel="noopener">GitHub</a></span>
        </div>
      </footer>

      {/* Pengu's lane: reserved strip at the bottom of the screen. Drag here to throw a snowball. */}
      <div id="lane" aria-hidden="true" />
      <canvas id="sprites" aria-hidden="true" />
      <button id="pengu-hit" type="button" aria-label="Poke Pengu (press B to throw a snowball)" />
      <span className="lane-hint" id="lane-hint" aria-hidden="true">drag here to throw a snowball</span>
      <p className="sr-only" id="pengu-live" role="status" aria-live="polite" />
    </>
  );
}
