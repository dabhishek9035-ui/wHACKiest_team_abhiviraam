// Clicks are handled by the journey engine (it makes the lane Pengu act out the mood).
const MOODS = [
  ["idle", "pengu_idle.gif", "Pengu idle", "idle"],
  ["thinking", "pengu_thinking.gif", "Pengu thinking", "thinking"],
  ["working", "pengu_working.gif", "Pengu working", "working"],
  ["happy", "pengu_happy.gif", "Pengu happy", "done!"],
  ["jump", "pengu_jump.gif", "Pengu jumping", "jump"],
  ["walk", "pengu_side_view.png", "Pengu walking", "walk"],
  ["sleep", "pengu_sleep.gif", "Pengu sleeping", "sleep"],
];

export default function Moods() {
  return (
    <section className="moods" aria-labelledby="moods-h" data-scene="moods">
      <div className="wrap">
        <div className="section-head" style={{ marginLeft: "auto", marginRight: "auto", textAlign: "center" }}>
          <span className="eyebrow">Meet the bird</span>
          <h2 id="moods-h">Pengu has a mood for every moment.</h2>
          <p>The pet reacts to what it's doing, so you can tell at a glance whether it's thinking, working or done.</p>
        </div>
        <div className="mood-row">
          {MOODS.map(([mood, file, alt, label]) => (
            <button type="button" className="mood" data-mood={mood} aria-pressed="false" key={mood}>
              <img className="px" src={`assets/${file}`} alt={alt} loading="lazy" /><span>{label}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
