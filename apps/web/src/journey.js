// Pengu Winter Journey engine (from website/journey.js), run once after React mounts.
let started = false;
export function startJourney() {
  if (started) return; // React StrictMode runs effects twice in dev
  started = true;

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const hash = (n) => { n = (n << 13) ^ n; return ((n * (n * n * 15731 + 789221) + 1376312589) & 0x7fffffff) / 0x7fffffff; };
  const mulberry = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const mix = (a, b, t) => { const x = hex(a), y = hex(b); return `rgb(${Math.round(lerp(x[0], y[0], t))},${Math.round(lerp(x[1], y[1], t))},${Math.round(lerp(x[2], y[2], t))})`; };

  /* ------------------------------------------------------------------ sprites */
  // Per frame: [front foot x, foot baseline y, head top y] in art pixels of a 64px frame.
  const META = {
    walk: { n: 8, ms: 110, f: [[47,59,5],[46,59,4],[47,59,5],[48,59,4],[47,59,5],[46,60,5],[47,59,5],[48,59,4]] },
    run: { n: 8, ms: 80, f: [[44,61,5],[49,59,3],[45,60,5],[49,59,3],[44,61,5],[49,59,3],[45,60,5],[49,59,3]] },
    idle: { n: 7, ms: 180, f: [[44,60,5],[44,59,5],[44,59,5],[44,59,5],[44,60,5],[44,60,5],[44,60,5]] },
    wave: { n: 7, ms: 140, f: [[44,60,5],[44,60,5],[44,60,5],[44,60,5],[44,60,5],[44,60,5],[44,60,5]] },
    jump: { n: 7, ms: 110, f: [[44,60,5],[44,59,4],[44,58,3],[44,57,1],[44,58,3],[44,59,4],[44,60,5]] },
    sleep: { n: 6, ms: 260, f: [[44,60,5],[44,60,5],[44,60,6],[44,60,5],[44,60,5],[44,60,5]] },
    happy: { n: 6, ms: 130, f: [[44,60,5],[44,59,4],[44,59,3],[44,59,4],[44,60,5],[44,59,4]] },
    thinking: { n: 6, ms: 220, f: [[43,60,5],[44,60,5],[45,60,5],[44,60,5],[43,60,5],[44,60,5]] },
    working: { n: 6, ms: 170, f: [[44,60,5],[44,59,5],[44,60,5],[44,60,5],[44,60,5],[44,59,5]] },
    blink: { n: 1, ms: 150, f: [[44,60,5]] },
    sad: { n: 1, ms: 150, f: [[44,60,5]] },
    confused: { n: 1, ms: 150, f: [[44,60,5]] },
    alert: { n: 1, ms: 150, f: [[44,60,5]] },
    love: { n: 1, ms: 150, f: [[44,60,5]] },
    angry: { n: 1, ms: 150, f: [[44,60,5]] },
    dragged: { n: 1, ms: 150, f: [[47,61,5]] },
    side: { n: 1, ms: 150, f: [[47,59,5]] },
  };
  const IMG = {};
  for (const name of Object.keys(META)) { const im = new Image(); im.src = `assets/sprites/${name}.png`; IMG[name] = im; }
  const ready = (im) => im && im.complete && im.naturalWidth > 0;
  const off = document.createElement("canvas"); off.width = off.height = 64;
  const offx = off.getContext("2d");

  // Tiny pixel maps for props: one character per art pixel, "." is transparent.
  function pix(rows, pal) {
    const c = document.createElement("canvas"); c.width = rows[0].length; c.height = rows.length;
    const x = c.getContext("2d");
    rows.forEach((row, j) => [...row].forEach((ch, i) => { if (pal[ch]) { x.fillStyle = pal[ch]; x.fillRect(i, j, 1, 1); } }));
    return c;
  }
  const PROP = {
    letter: pix(["ooooooooo", "owwwwwwwo", "obwwwwwbo", "owbwwwbwo", "owwbbbwwo", "ooooooooo"], { o: "#3a4458", w: "#f2efe6", b: "#9fb1cc" }),
    calendar: pix([".o...o.", "rrrrrrr", "rrrrrrr", "wwwwwww", "wkkwkkw", "wwwwwww", "wkkwkkw", "wwwwwww"], { o: "#2b2f3a", r: "#d4503c", w: "#f2efe6", k: "#6b7891" }),
    spyglass: pix(["bbyyyyyyss", "bgggggggss", "bbyyyyyyss"], { b: "#2a2a2a", y: "#e3c070", g: "#b98a3a", s: "#9fd0ff" }),
    bell: pix(["..rr..", "..rr..", ".yyyy.", "yyhyyy", "yyyyyy", "ykkkky", ".yyyy."], { r: "#c0392b", y: "#e0b040", h: "#fff2b0", k: "#5a4010" }),
    furoshiki: pix(["..g..g..", "...gg...", ".gggggg.", "ggwggwgg", "gggggggg", "ggwggwgg", ".gggggg."], { g: "#2e8a6a", w: "#d8efe4" }),
    bookmark: pix(["bbbb", "bhbb", "bbbb", "bbbb", "bbbb", "bbbb", "b..b"], { b: "#2f8cff", h: "#8cc0ff" }),
    flag: pix(["pbbbbb.", "pbbBbbb", "pbbbbb.", "p......", "p......", "p......", "p......", "p......", "p......"], { p: "#8a6a4a", b: "#2f8cff", B: "#1a6fe0" }),
  };
  const FEATURE_PROPS = ["letter", "calendar", "spyglass", "bell", "furoshiki", "bookmark"];
  const CRANE = [
    pix(["...w....w...", "...ww..ww...", "....wwww....", "w..wwwwww..w", ".wwwwwwwwww.", "....ssss...."], { w: "#f2efe6", s: "#b8c2d2" }),
    pix(["w..........w", ".w..wwww..w.", "..wwwwwwww..", "...wwwwww...", "..ww....ww..", ".ss......ss."], { w: "#f2efe6", s: "#b8c2d2" }),
  ];
  const OMAMORI = pix([".y.y.", "..y..", "rrrrr", "ryyyr", "rrrrr", "rryrr", "rrrrr", "rrrrr"], { r: "#c0392b", y: "#e3c070" });
  const SNOWBALL = pix([".w.", "www", ".s."], { w: "#f4f8ff", s: "#c4d2e6" });
  const ZZZ = pix(["zzz", "..z", ".z.", "zzz"], { z: "#c9d8f0" });
  const FLAKE_ROWS = ["....w....", ".w..w..w.", "..w.w.w..", "...www...", "wwwwwwwww", "...www...", "..w.w.w..", ".w..w..w.", "....w...."];
  const DARUMA_ROWS = [
    ".....rrrrrr.....", "...rrrrrrrrrr...", "..rrrrrrrrrrrr..", ".rrrwwwwwwwwrrr.", ".rrwkkwwwwkkwrr.",
    "rrwwEEwwwwFFwwrr", "rrwwEEwwwwFFwwrr", "rrwwwwwwwwwwwwrr", "rrrwkkkwwkkkwrrr", "rrrrwwwwwwwwrrrr",
    "rrrrrrrrrrrrrrrr", "rrrryyyyyyyyrrrr", "rrryyrrrrrryyrrr", "rrrryyyyyyyyrrrr", "rrrrrrrrrrrrrrrd",
    ".rrrrrrrrrrrrrd.", "..rrrrrrrrrrrd..", "....rrrrrrrr....",
  ];
  const DARUMA_PAL = (eyes) => ({ r: "#c8372d", d: "#9e2a22", w: "#f3ece0", k: "#2a2020", y: "#d9a441", E: eyes >= 2 ? "#111" : "#f3ece0", F: eyes >= 1 ? "#111" : "#f3ece0" });
  const DARUMA = [0, 1, 2].map((e) => pix(DARUMA_ROWS, DARUMA_PAL(e)));

  /* ------------------------------------------------------------------ settings */
  const mqReduce = matchMedia("(prefers-reduced-motion: reduce)");
  let motionOn = !mqReduce.matches;
  const still = () => !motionOn;
  const motionBtn = $("#toggle-motion"), soundBtn = $("#toggle-sound");
  function setMotion(on) {
    motionOn = on;
    motionBtn.setAttribute("aria-pressed", String(on));
    motionBtn.textContent = on ? "Motion: on" : "Motion: off";
    document.body.classList.toggle("motion-off", !on);
    if (!on) $("#shoji").classList.add("open");
  }
  motionBtn.addEventListener("click", () => setMotion(!motionOn));
  if (mqReduce.addEventListener) mqReduce.addEventListener("change", (e) => setMotion(!e.matches));

  /* ------------------------------------------------------------------ layout */
  const sky = $("#sky"), sctx = sky.getContext("2d");
  const spr = $("#sprites"), ctx = spr.getContext("2d");
  const lane = $("#lane"), hit = $("#pengu-hit"), heroStage = $("#hero-stage"), bubble = $(".bubble");
  let vw, vh, D, m, A, mobile, laneH, groundY, P_SKY;
  let sections = [], cur = null, prog = 0;
  const SC = { lanterns: [], stones: [], gaps: [] };

  function resize() {
    vw = innerWidth; vh = innerHeight; mobile = vw < 600;
    D = Math.min(2, window.devicePixelRatio || 1);
    m = Math.max(1, Math.round(((mobile ? 56 : 96) * D) / 64 - 0.01)); // device px per art px (whole number)
    A = m / D;                                                           // css px per art px
    laneH = Math.round(96 * A);
    document.documentElement.style.setProperty("--lane-h", laneH + "px");
    groundY = vh - Math.round(16 * A);
    spr.width = Math.round(vw * D); spr.height = Math.round(vh * D);
    ctx.imageSmoothingEnabled = false;
    P_SKY = mobile ? 2 : 3;
    buildSky();
    layoutWorld();
  }

  function layoutWorld() {
    let X = 0;
    sections = $$("[data-scene]").map((el) => {
      const name = el.dataset.scene;
      let W = clamp(vw * 0.9, 640, 1400);
      if (name === "hero") W = Math.max(420, vw * 0.5);
      if (name === "features") W = Math.max(W, 6 * 170 * Math.max(1, A * 0.8));
      if (name === "how") W = Math.max(W, 520 * A + 200);
      const s = { name, el, top: el.getBoundingClientRect().top + scrollY, X, W };
      X += W;
      return s;
    });
    const docH = document.documentElement.scrollHeight;
    sections.forEach((s, i) => { s.bottom = i + 1 < sections.length ? sections[i + 1].top : docH; });
    const S = (n) => sections.find((s) => s.name === n);

    const f = S("features");
    SC.lanterns = [0, 1, 2, 3, 4, 5].map((i) => ({ x: f.X + f.W * (0.1 + i * 0.16), i }));
    SC.darumaX = S("demo").X + S("demo").W * 0.55;

    // Stepping stones across the koi pond: three named stones joined by small ones.
    const h = S("how");
    const seq = ["big", "s", "s", "s", "big", "s", "s", "s", "big"];
    const widths = seq.map((k) => (k === "big" ? 40 : 20));
    const gap = 13;
    const span = (widths.reduce((a, b) => a + b, 0) + gap * (seq.length - 1)) * A;
    let x = h.X + (h.W - span) / 2;
    SC.stones = []; SC.gaps = [];
    const labels = ["Desktop pet", "Agent", "Tool servers"];
    let li = 0;
    seq.forEach((k, i) => {
      const st = { l: x, r: x + widths[i] * A, big: k === "big", label: k === "big" ? labels[li++] : null };
      SC.stones.push(st);
      x = st.r;
      if (i < seq.length - 1) { SC.gaps.push({ l: x, r: x + gap * A }); x += gap * A; }
    });
    SC.pondL = SC.stones[0].l - 14 * A; SC.pondR = SC.stones.at(-1).r + 14 * A;

    const s = S("safety");
    SC.crossX = s.X + s.W * 0.42;
    const mo = S("moods");
    SC.onsenX = mo.X + mo.W * 0.3; SC.kotatsuX = mo.X + mo.W * 0.7;
    const dl = S("download");
    SC.flagX = dl.X + dl.W * 0.55;
  }

  /* ------------------------------------------------------------------ scenery canvas */
  let skyW, skyH, horizon, fujiC, farC, midC, moonC, stars = [], flakes = [];
  let fujiGeom = { cx: 0, peakY: 0, H: 0, half: 0 };
  const SKY_KEYS = [
    [0.0, "#161a33", "#2a2244", "#4d2f47"],
    [0.18, "#0b1020", "#101a30", "#1c2641"],
    [0.78, "#0b1020", "#101a30", "#1c2641"],
    [0.92, "#141a33", "#2a2747", "#57384a"],
    [1.0, "#1b2340", "#3d3150", "#8c5a4a"],
  ];
  function skyColors(t) {
    let i = 0;
    while (i < SKY_KEYS.length - 2 && t > SKY_KEYS[i + 1][0]) i++;
    const a = SKY_KEYS[i], b = SKY_KEYS[i + 1];
    const k = clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
    return [mix(a[1], b[1], k), mix(a[2], b[2], k), mix(a[3], b[3], k)];
  }
  function canvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }

  function buildSky() {
    skyW = Math.ceil(vw / P_SKY); skyH = Math.ceil(vh / P_SKY);
    sky.width = skyW; sky.height = skyH; sctx.imageSmoothingEnabled = false;
    horizon = Math.floor((groundY - 6 * A) / P_SKY);
    fujiC = makeFuji(); farC = mobile ? null : makeFar(); midC = makeMid(); moonC = makeMoon();
    const r = mulberry(7);
    stars = Array.from({ length: mobile ? 40 : 90 }, () => ({ x: r() * skyW, y: r() * horizon * 0.62, p: r() * 6.28, b: r() }));
    const counts = mobile ? [24, 14, 8] : [55, 40, 22];
    flakes = [];
    counts.forEach((n, d) => { for (let i = 0; i < n; i++) flakes.push({ x: r() * skyW, y: r() * skyH, d, ph: r() * 6.28, vx: 0 }); });
  }

  function makeFuji() {
    const c = canvas(skyW, horizon + 1), x = c.getContext("2d");
    const cx = Math.round(skyW * 0.62), half = Math.round(skyW * (mobile ? 0.75 : 0.5));
    const H = Math.round(Math.min(horizon * 0.5, skyW * 0.24)), peakY = horizon - H;
    fujiGeom = { cx, peakY, H, half };
    for (let col = 0; col < skyW; col++) {
      const u = Math.abs(col - cx) / half;
      if (u >= 1) continue;
      const top = Math.round(peakY + H * Math.pow(Math.max(0, u - 0.03), 0.62));
      const shade = col > cx;
      x.fillStyle = shade ? "#161d2e" : "#1a2236";
      x.fillRect(col, top, 1, horizon - top + 1);
      const capLen = H * (0.26 - u * 0.12) + hash(col) * H * 0.07 + (col % 4 === 0 ? H * 0.05 : 0);
      if (capLen > 0) { x.fillStyle = shade ? "#28324a" : "#313d58"; x.fillRect(col, top, 1, Math.max(1, Math.round(capLen))); }
    }
    return c;
  }

  function makeFar() {
    const TW = 420, c = canvas(TW, horizon + 1), x = c.getContext("2d"), r = mulberry(21);
    const base = horizon;
    for (let col = 0; col < TW; col++) {
      const y = Math.round(base - 8 - 5 * Math.sin((col / TW) * Math.PI * 4) - 3 * Math.sin((col / TW) * Math.PI * 14 + 1));
      x.fillStyle = "#161e2e"; x.fillRect(col, y, 1, base - y + 1);
      x.fillStyle = "#26314a"; x.fillRect(col, y, 1, 1);
    }
    const pine = (px, s) => {
      for (let tier = 0; tier < 3; tier++) {
        const ty = base - 10 - s + tier * Math.round(s / 3);
        for (let row = 0; row < s / 2; row++) {
          const w = Math.round(row * 0.9 + tier);
          x.fillStyle = "#13202b"; x.fillRect(px - w, ty + row, w * 2 + 1, 1);
          if (row === 1) { x.fillStyle = "#2a3850"; x.fillRect(px - w, ty + row, w + 1, 1); }
        }
      }
      x.fillStyle = "#0f1820"; x.fillRect(px, base - 10, 1, 4);
    };
    for (let i = 0; i < 12; i++) { const px = Math.round(r() * TW); if (px > 50 && px < 230) continue; pine(px, 8 + Math.round(r() * 8)); }
    const house = (hx, w, h) => {
      const wy = base - 9 - h;
      x.fillStyle = "#121925"; x.fillRect(hx, wy, w, h);
      const ry = wy - 5;
      x.fillStyle = "#0e1520";
      for (let row = 0; row < 5; row++) x.fillRect(hx + 1 - row, ry + row, w - 2 + row * 2, 1);
      x.fillRect(hx - 4, ry + 2, 1, 2); x.fillRect(hx + w + 3, ry + 2, 1, 2);   // upturned eaves
      x.fillStyle = "#2c3852"; x.fillRect(hx - 2, ry, w + 4, 2);
      x.fillStyle = r() > 0.4 ? "#6b5530" : "#4c3d24";
      x.fillRect(hx + 2, wy + 2, 2, 2); if (w > 15) x.fillRect(hx + w - 5, wy + 2, 2, 2);
    };
    [[62, 16, 8], [86, 20, 9], [112, 14, 7], [134, 22, 9], [162, 16, 8], [188, 18, 8]].forEach((h) => house(...h));
    // torii
    const tx = 330, ty = base - 32;
    x.fillStyle = "#55282b"; x.fillRect(tx, ty + 4, 2, 24); x.fillRect(tx + 16, ty + 4, 2, 24);
    x.fillRect(tx - 3, ty + 8, 24, 1);
    x.fillStyle = "#2a1416"; x.fillRect(tx - 5, ty + 1, 28, 2); x.fillRect(tx - 6, ty, 1, 1); x.fillRect(tx + 23, ty, 1, 1);
    x.fillStyle = "#55282b"; x.fillRect(tx - 4, ty + 3, 26, 1);
    x.fillStyle = "#2c3852"; x.fillRect(tx - 5, ty, 28, 1);
    return c;
  }

  function makeMid() {
    const TW = 300, c = canvas(TW, horizon + 1), x = c.getContext("2d"), r = mulberry(5);
    const base = horizon;
    const toro = (tx) => {
      x.fillStyle = "#2b3446"; x.fillRect(tx - 4, base - 4, 9, 3); x.fillRect(tx - 1, base - 11, 3, 7);
      x.fillRect(tx - 3, base - 17, 7, 6);
      x.fillStyle = "#6e5530"; x.fillRect(tx - 1, base - 15, 3, 2);
      x.fillStyle = "#222a3a"; x.fillRect(tx - 5, base - 19, 11, 2); x.fillRect(tx - 1, base - 21, 3, 2);
      x.fillStyle = "#3a4862"; x.fillRect(tx - 5, base - 20, 11, 1); x.fillRect(tx - 1, base - 22, 3, 1);
    };
    const bamboo = (bx, n) => {
      for (let i = 0; i < n; i++) {
        const sx = bx + i * 4, h = 30 + Math.round(r() * 22);
        x.fillStyle = "#1c3631"; x.fillRect(sx, base - h, 2, h);
        x.fillStyle = "#142824"; for (let y = base - h + 5; y < base; y += 7) x.fillRect(sx, y, 2, 1);
        x.fillStyle = "#1f3d35"; x.fillRect(sx + 2, base - h + 2, 3, 1); x.fillRect(sx - 3, base - h + 6, 3, 1);
        if (r() > 0.5) { x.fillStyle = "#33415a"; x.fillRect(sx + 2, base - h + 1, 2, 1); }
      }
    };
    for (let col = 0; col < TW; col++) {
      const y = Math.round(base - 3 - 2 * Math.sin((col / TW) * Math.PI * 6));
      x.fillStyle = "#1a2334"; x.fillRect(col, y, 1, base - y + 1);
      x.fillStyle = "#2a3650"; x.fillRect(col, y, 1, 1);
    }
    toro(40); toro(206);
    bamboo(84, 6); bamboo(246, 5);
    // half-frozen koi pond
    for (let row = 0; row < 4; row++) {
      const w = [18, 24, 24, 18][row];
      x.fillStyle = "#0f1b29"; x.fillRect(150 - w, base - 4 + row, w * 2, 1);
    }
    x.fillStyle = "#263552"; x.fillRect(134, base - 4, 10, 1); x.fillRect(158, base - 3, 12, 2); x.fillRect(128, base - 2, 6, 1);
    x.fillStyle = "#6e3b24"; x.fillRect(146, base - 2, 3, 1); x.fillRect(176, base - 3, 3, 1);
    return c;
  }

  function makeMoon() {
    const R = mobile ? 5 : 7, c = canvas(R * 2 + 1, R * 2 + 1), x = c.getContext("2d");
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      if (i * i + j * j > R * R) continue;
      x.fillStyle = i + j > R * 0.6 ? "#aeb9cb" : "#d9e1ec"; x.fillRect(i + R, j + R, 1, 1);
    }
    x.fillStyle = "#b8c2d2"; x.fillRect(R - 2, R - 1, 2, 2); x.fillRect(R + 2, R + 2, 1, 1); x.fillRect(R - 3, R + 3, 2, 1);
    return c;
  }

  let wind = 0;
  const pointer = { x: -999, y: -999, vx: 0, vy: 0, t: 0 };
  function drawSky(dt, now, camDelta) {
    const t = prog, [c0, c1, c2] = skyColors(t);
    const g = sctx.createLinearGradient(0, 0, 0, skyH);
    g.addColorStop(0, c0); g.addColorStop(0.55, c1); g.addColorStop(1, c2);
    sctx.fillStyle = g; sctx.fillRect(0, 0, skyW, skyH);
    const night = smooth(0.06, 0.2, t) * (1 - smooth(0.8, 0.93, t));
    const time = still() ? 0 : now / 1000;

    if (night > 0.01) {
      for (const s of stars) {
        const tw = still() ? 0.7 : 0.55 + 0.45 * Math.sin(time * (0.6 + s.b) + s.p);
        sctx.globalAlpha = night * tw * (0.35 + 0.5 * s.b);
        sctx.fillStyle = "#dfe8f6"; sctx.fillRect(Math.round(s.x), Math.round(s.y), 1, 1);
      }
      // aurora: slow vertical curtains
      const step = mobile ? 2 : 1;
      [["#3fbf9f", 0.0, 0.11], ["#5a8cff", 2.1, 0.08]].forEach(([col, k, amp]) => {
        sctx.fillStyle = col;
        for (let x = 0; x < skyW; x += step) {
          const y = skyH * (0.12 + k * 0.02) + Math.sin(x * 0.018 + time * 0.12 + k) * skyH * 0.035 + Math.sin(x * 0.006 - time * 0.05) * skyH * 0.05;
          const h = skyH * 0.06 + Math.sin(x * 0.05 + time * 0.3 + k) * skyH * 0.025;
          const a = night * amp * (0.5 + 0.5 * Math.sin(x * 0.03 + time * 0.35 + k));
          sctx.globalAlpha = a; sctx.fillRect(x, Math.round(y), step, Math.round(h));
          sctx.globalAlpha = a * 0.5; sctx.fillRect(x, Math.round(y + h), step, Math.round(h * 0.6));
        }
      });
      sctx.globalAlpha = 1;
    }
    const moonA = smooth(0.04, 0.14, t) * (1 - smooth(0.8, 0.9, t));
    if (moonA > 0.01) {
      sctx.globalAlpha = moonA * 0.9;
      const mx = Math.round(skyW * (0.84 - 0.6 * t)), my = Math.round(skyH * (0.1 + 0.08 * Math.pow(2 * t - 1, 2)));
      sctx.drawImage(moonC, mx, my);
      sctx.globalAlpha = 1;
    }
    const sun = smooth(0.84, 1, t);
    const fx = Math.round(-cam.x * 0.008 / P_SKY);
    if (sun > 0.01) {
      const sx = fx + fujiGeom.cx - fujiGeom.half * 0.3, sy = lerp(horizon + 8, fujiGeom.peakY + fujiGeom.H * 0.25, sun);
      const gl = sctx.createRadialGradient(sx, sy, 2, sx, sy, skyW * 0.35);
      gl.addColorStop(0, `rgba(255,170,100,${0.32 * sun})`); gl.addColorStop(1, "rgba(255,150,90,0)");
      sctx.fillStyle = gl; sctx.fillRect(0, 0, skyW, skyH);
      sctx.fillStyle = "#f3b06a";
      const R = mobile ? 6 : 9;
      for (let j = -R; j <= R; j++) { const w = Math.round(Math.sqrt(R * R - j * j)); sctx.fillRect(Math.round(sx) - w, Math.round(sy) + j, w * 2 + 1, 1); }
    }
    sctx.drawImage(fujiC, fx, 0);
    if (farC) { const o = -((cam.x * 0.1) / P_SKY) % farC.width; for (let x = Math.floor(o) - farC.width; x < skyW; x += farC.width) sctx.drawImage(farC, x, 0); }
    const o2 = -((cam.x * 0.3) / P_SKY) % midC.width;
    for (let x = Math.floor(o2) - midC.width; x < skyW; x += midC.width) sctx.drawImage(midC, x, 0);

    // snow at three depths, pushed by the cursor
    const SPEED = [5, 9, 17], PAR = [0.15, 0.3, 0.6], ALPHA = [0.35, 0.55, 0.85], SIZE = [1, 1, 2];
    wind *= Math.exp(-dt * 1.5);
    const px = pointer.x / P_SKY, py = pointer.y / P_SKY, pv = (now - pointer.t) < 120;
    sctx.fillStyle = "#cfdcef";
    for (const f of flakes) {
      if (!still()) {
        f.vx *= Math.exp(-dt * 2);
        if (pv) {
          const ddx = f.x - px, ddy = f.y - py, d2 = ddx * ddx + ddy * ddy;
          if (d2 < 900) { const k = (1 - d2 / 900) * (0.6 + f.d * 0.3); f.vx += (pointer.vx / P_SKY) * k * dt * 4; f.y += (pointer.vy / P_SKY) * k * dt * 0.6; }
        }
        f.y += SPEED[f.d] * dt;
        f.x += (Math.sin(time * 0.9 + f.ph) * 3 + wind * (0.5 + f.d * 0.4) + f.vx) * dt - (camDelta * PAR[f.d]) / P_SKY;
        if (f.y > skyH) { f.y = -2; f.x = Math.random() * skyW; }
        if (f.x < -2) f.x += skyW + 4; else if (f.x > skyW + 2) f.x -= skyW + 4;
      }
      sctx.globalAlpha = ALPHA[f.d];
      sctx.fillRect(Math.round(f.x), Math.round(f.y), SIZE[f.d], SIZE[f.d]);
    }
    sctx.globalAlpha = 1;
    // warm wash at dusk (top) and sunrise (footer)
    const warm = Math.max(1 - smooth(0, 0.15, t), sun) * 0.08;
    if (warm > 0.005) {
      const w = sctx.createLinearGradient(0, skyH * 0.4, 0, skyH);
      w.addColorStop(0, "rgba(255,140,100,0)"); w.addColorStop(1, `rgba(255,140,100,${warm})`);
      sctx.fillStyle = w; sctx.fillRect(0, 0, skyW, skyH);
    }
    return c2;
  }

  /* ------------------------------------------------------------------ world state */
  const cam = { x: 0, anchor: 0.36 };
  const P = {
    mode: "hero", modeT: 0, x: 0, v: 0, y: 0, vy: 0, face: 1, gait: "stand",
    phase: 0, frame: 0, drawX: 0, anticip: 0, turnT: 0, settle: 0,
    idleT: 0, nextBlink: 2.5, blinkT: 0, nextLook: 7, look: -1, act: null, prop: null,
    hopGap: null, nudge: 0, nudgeT: 0, lastStepIdx: 0, slideMark: 0,
  };
  const hero = { t: 0, open: 0, done: false, bubble: false };
  const lit = [false, false, false, false, false, false];
  const glow = [0, 0, 0, 0, 0, 0];
  const cross = { state: "closed", t: 0, arm: 0, delay: 0 };      // closed | approved | denied
  const note = { state: "none", x: 0, y: 0, vy: 0, t: 0, wait: 0 };
  let demoStep = 0, flagPlanted = false, plantT = 0, lanternFloat = 0;
  const WP = [], SP = [], prints = [], balls = [], cranes = [];
  let drag = null, hintHidden = false;

  /* ------------------------------------------------------------------ scroll → target */
  function scrollTarget() {
    const docH = document.documentElement.scrollHeight;
    const maxS = Math.max(1, docH - vh);
    prog = clamp(scrollY / maxS, 0, 1);
    const ref = scrollY + vh * lerp(0.45, 1, smooth(0.82, 1, prog));
    for (let i = 0; i < sections.length; i++) {
      const s = sections[i];
      if (ref < s.bottom || i === sections.length - 1) {
        cur = s;
        const p = clamp((ref - s.top) / (s.bottom - s.top), 0, 1);
        s.p = p;
        return s.X + p * s.W;
      }
    }
    return 0;
  }

  function sceneTarget(T) {
    for (const L of SC.lanterns) if (Math.abs(T - L.x) < 30 * A) { T = L.x + 14 * A; break; }
    for (const g of SC.gaps) if (T > g.l - 3 * A && T < g.r + 3 * A) { T = T - g.l < g.r - T ? g.l - 5 * A : g.r + 5 * A; break; }
    if (cur && cur.name === "safety") {
      if (cross.state === "closed" && P.x < SC.crossX) T = Math.min(T, SC.crossX - 30 * A);
      if (cross.state === "denied") T = SC.crossX - 160 * A;
    }
    if (Math.abs(T - SC.onsenX) < 60 * A) T = SC.onsenX;
    if (Math.abs(T - SC.kotatsuX) < 60 * A) T = SC.kotatsuX;
    if (T > SC.flagX - 80 * A) T = SC.flagX - 16 * A;   // the walk ends at the flag
    return T + P.nudge;
  }

  /* ------------------------------------------------------------------ Pengu: walking engine */
  const SPD = { walkIn: 14, walkOut: 5, runIn: 170, runOut: 120, slideIn: 380, slideOut: 280, cap: 620 };
  function setAct(anim, dur, extra = {}) { P.act = { anim, t: 0, dur, ...extra }; P.idleT = 0; P.look = -1; }

  function laneUpdate(dt, T) {
    if (still()) {
      P.x = P.drawX = T; P.v = 0; P.gait = "stand"; P.y = 0; P.hopGap = null; P.face = 1;
      return;
    }
    let dist = T - P.x;
    // long jumps (nav links, Home/End): vanish in a snow puff and reappear just short of the target
    if (Math.abs(dist) > Math.max(1400, vw * 1.6)) {
      landPuff(P.x);
      P.x = P.drawX = T - Math.sign(dist) * 140 * A; P.v = Math.sign(dist) * 120 * A; P.gait = "walk"; P.anticip = -1;
      P.face = Math.sign(dist); landPuff(P.x); dist = T - P.x;
    }
    // anticipation: a short beat facing the way he is about to go
    if (P.gait === "stand" && P.anticip === 0 && Math.abs(dist) > 22 * A && !(P.act && P.act.hold)) {
      P.anticip = 0.16; P.face = Math.sign(dist) || 1; P.act = null;
    }
    if (P.anticip > 0) { P.anticip -= dt; if (P.anticip > 0) return; P.anticip = -1; }
    if (P.gait === "stand" && P.anticip === 0) { P.v = 0; P.drawX = P.x; return; }

    // critically damped spring with a speed cap
    const w = 4.2;
    P.v += (w * w * dist - 2 * w * P.v) * dt;
    P.v = clamp(P.v, -SPD.cap * A, SPD.cap * A);
    let dx = P.v * dt;
    if (Math.abs(dist) < 0.4 && Math.abs(P.v) < 3 * A) { dx = dist; P.v = 0; }
    P.x += dx;
    const s = Math.abs(P.v);

    // gait state machine with hysteresis
    const prev = P.gait;
    if (P.gait === "stand") { if (s > SPD.walkIn * A) P.gait = "walk"; }
    else if (P.gait === "walk") { if (s < SPD.walkOut * A) P.gait = "stand"; else if (s > SPD.runIn * A) P.gait = "run"; }
    else if (P.gait === "run") { if (s < SPD.runOut * A) P.gait = "walk"; else if (s > SPD.slideIn * A) P.gait = "slide"; }
    else if (P.gait === "slide") { if (s < SPD.slideOut * A) P.gait = "run"; }
    if (P.gait === "stand" && prev !== "stand") { P.settle = 0.22; P.anticip = 0; P.idleT = 0; P.drawX = P.x; }
    if (P.gait !== "stand") { P.idleT = 0; P.look = -1; if (P.act && !P.act.hold) P.act = null; }

    // turnaround on reversal
    const dir = Math.sign(P.v);
    if (P.gait !== "stand" && dir && dir !== P.face && s > 6 * A) { P.face = dir; P.turnT = 0.12; P.drawX = P.x; }
    if (P.turnT > 0) P.turnT -= dt;

    // frame index comes from distance travelled; position snaps per frame so the planted foot holds
    if (P.gait === "walk" || P.gait === "run") {
      const stride = (P.gait === "walk" ? 3.5 : 6.5) * A;
      P.phase += Math.abs(dx) / stride;
      const f = Math.floor(P.phase) % 8;
      if (f !== P.frame) {
        P.frame = f; P.drawX = P.x;
        const stepIdx = Math.floor(P.phase / 4);
        if (stepIdx !== P.lastStepIdx) { P.lastStepIdx = stepIdx; footstep(); }
      }
    } else if (P.gait === "slide") {
      P.drawX = P.x;
      if (Math.abs(P.x - P.slideMark) > 5 * A) { P.slideMark = P.x; prints.push({ x: P.x - P.face * 20 * A, t: 0, slide: true }); }
      if (Math.random() < 0.6) spray();
    } else P.drawX = P.x;

    // hop over gaps (pond)
    let inGap = null;
    for (const g of SC.gaps) if (P.x > g.l && P.x < g.r) { inGap = g; break; }
    if (inGap) {
      const t = (P.x - inGap.l) / (inGap.r - inGap.l);
      P.y = -(9 * A) * Math.sin(Math.PI * t);
      P.drawX = P.x;
    } else if (P.hopGap) { P.y = 0; landPuff(P.x); }
    else P.y = 0;
    P.hopGap = inGap;
  }

  function idleUpdate(dt) {
    if (P.settle > 0) P.settle -= dt;
    if (P.act) { P.act.t += dt; if (P.act.t >= P.act.dur) { const done = P.act.onEnd; P.act = null; if (done) done(); } }
    if (P.blinkT > 0) P.blinkT -= dt;
    if (P.gait !== "stand" || P.act) return;
    P.idleT += dt;
    if (P.idleT > P.nextBlink) { P.blinkT = 0.14; P.nextBlink = P.idleT + 2.2 + Math.random() * 3; }
    if (P.look < 0 && P.idleT > P.nextLook && P.idleT < 19) { P.look = 0; P.nextLook = P.idleT + 7 + Math.random() * 5; }
    if (P.look >= 0) { P.look += dt; if (P.look > 1.6) P.look = -1; }
  }

  function sceneIdlePose(now) {
    if (P.gait !== "stand" || P.settle > 0) return null;
    if (Math.abs(P.x - SC.onsenX) < 4 * A) return ["blink", 0];
    if (Math.abs(P.x - SC.kotatsuX) < 4 * A) return ["sleep", tf("sleep", now)];
    if (note.state === "fly" && cur && cur.name === "safety") return ["alert", 0];
    if (cur && cur.name === "safety" && cross.state === "denied") return ["sad", 0];
    if (cur && cur.name === "safety" && cross.state === "closed" && P.x > SC.crossX - 45 * A) return ["thinking", tf("thinking", now)];
    return null;
  }

  const tf = (name, now) => (still() ? 0 : Math.floor(now / META[name].ms) % META[name].n);

  function pose(now) {
    if (still()) {
      if (P.act) return [P.act.anim, 0, 1];
      const sp = sceneIdlePose(now); return sp ? [sp[0], 0, 1] : ["idle", 0, 1];
    }
    if (P.turnT > 0) return ["idle", 0, 1];                     // missing: turnaround frames
    if (P.anticip > 0) return ["side", 0, P.face];               // missing: crouch frames
    if (P.hopGap) return ["walk", 3, P.face];                    // missing: side hop frames
    if (P.gait === "walk") return ["walk", P.frame, P.face];
    if (P.gait === "run") return ["run", P.frame, P.face];
    if (P.gait === "slide") return ["run", 3, P.face];           // missing: belly slide frames
    if (P.act) {
      const a = P.act;
      if (a.anim === "shake") return [Math.floor(a.t / 0.07) % 2 ? "blink" : "idle", 0, 1];
      const meta = META[a.anim];
      return [a.anim, meta.n > 1 ? Math.floor((a.t * 1000) / meta.ms) % meta.n : 0, 1];
    }
    if (P.settle > 0) return ["walk", 0, P.face];
    if (P.look >= 0) return ["side", 0, P.look < 0.8 ? -P.face : P.face];
    const sp = sceneIdlePose(now);
    if (sp) return [sp[0], sp[1], 1];
    if (P.idleT > 20) return ["sleep", tf("sleep", now), 1];
    if (P.blinkT > 0) return ["blink", 0, 1];
    return ["idle", tf("idle", now), 1];
  }

  function drawPengu(anim, frame, face, footX, baseY, scale, tint) {
    const img = IMG[anim];
    if (!ready(img)) return null;
    const meta = META[anim].f[frame] || META[anim].f[0];
    offx.clearRect(0, 0, 64, 64);
    offx.drawImage(img, frame * 64, 0, 64, 64, 0, 0, 64, 64);
    if (tint > 0.01) {
      offx.globalCompositeOperation = "source-atop";
      offx.fillStyle = `rgba(255,176,90,${tint})`; offx.fillRect(0, 0, 64, 64);
      offx.globalCompositeOperation = "source-over";
    }
    const anchor = face > 0 ? meta[0] : 63 - meta[0];
    const left = Math.round(footX - anchor * scale), top = Math.round(baseY - meta[1] * scale);
    if (face < 0) {
      ctx.save(); ctx.translate(left + 64 * scale, top); ctx.scale(-1, 1);
      ctx.drawImage(off, 0, 0, 64 * scale, 64 * scale); ctx.restore();
    } else ctx.drawImage(off, left, top, 64 * scale, 64 * scale);
    return { left, top, size: 64 * scale };
  }

  /* ------------------------------------------------------------------ particles */
  function landPuff(wx) {
    if (still()) return;
    for (let i = 0; i < 9; i++) WP.push({ x: wx + (Math.random() - 0.5) * 24 * A, y: 0, vx: (Math.random() - 0.5) * 70 * A, vy: -(20 + Math.random() * 50) * A, life: 0, max: 0.5 + Math.random() * 0.3, c: "#e6eef9", s: 1, g: 160 * A });
    crunch(1.2);
  }
  function spray() {
    WP.push({ x: P.x + (Math.random() - 0.5) * 10 * A, y: 0, vx: -P.face * (40 + Math.random() * 80) * A, vy: -(30 + Math.random() * 60) * A, life: 0, max: 0.45, c: "#dfe8f4", s: 1, g: 220 * A });
  }
  function footstep() {
    const fx = P.drawX - P.face * 6 * A;
    prints.push({ x: fx, t: 0, face: P.face, alt: (P.lastStepIdx & 1) });
    if (prints.length > 60) prints.shift();
    crunch(1);
  }
  function screenPuff(x, y, n, color, spread) {
    for (let i = 0; i < n; i++) SP.push({ x, y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * spread * 0.8, life: 0, max: 0.5 + Math.random() * 0.4, c: color, s: 1, g: 320 });
  }
  function stepParticles(dt) {
    for (const list of [WP, SP]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i]; p.life += dt;
        if (p.life > p.max) { list.splice(i, 1); continue; }
        p.vy += (p.g || 0) * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        if (list === WP && !p.float && p.y > 0) { p.y = 0; p.vx *= 0.5; }
      }
    }
    if (WP.length > 160) WP.splice(0, WP.length - 160);
    if (SP.length > 80) SP.splice(0, SP.length - 80);
  }

  /* ------------------------------------------------------------------ sound (off by default) */
  let AC = null, soundOn = false, windGain = null, noiseBuf = null, lastWindSet = 0;
  function initAudio() {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    noiseBuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate);
    const d = noiseBuf.getChannelData(0); let b = 0;
    for (let i = 0; i < d.length; i++) { b = (b + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = b * 3.5 + (Math.random() * 2 - 1) * 0.02; }
    const src = AC.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const lp = AC.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 520;
    windGain = AC.createGain(); windGain.gain.value = 0;
    src.connect(lp).connect(windGain).connect(AC.destination); src.start();
  }
  function crunch(k) {
    if (!soundOn || !AC) return;
    const s = AC.createBufferSource(); s.buffer = noiseBuf;
    const bp = AC.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1400 + Math.random() * 1200; bp.Q.value = 1.1;
    const g = AC.createGain(); const t = AC.currentTime;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35 * k, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    s.connect(bp).connect(g).connect(AC.destination); s.start(t, Math.random() * 1.5, 0.1);
  }
  soundBtn.addEventListener("click", () => {
    soundOn = !soundOn;
    if (soundOn && !AC) initAudio();
    if (AC && AC.state === "suspended") AC.resume();
    soundBtn.setAttribute("aria-pressed", String(soundOn));
    soundBtn.textContent = soundOn ? "Sound: on" : "Sound: off";
    if (windGain) windGain.gain.setTargetAtTime(soundOn ? 0.05 : 0, AC.currentTime, 0.4);
  });

  /* ------------------------------------------------------------------ hero: noren, step out, shake, wave */
  const HERO_END = 4.8;
  function heroUpdate(dt) {
    if (still()) { hero.t = HERO_END + 1; hero.open = 0; }
    else hero.t += dt;
    const t = hero.t;
    hero.open = t < 0.6 ? 0 : t < 1.4 ? smooth(0.6, 1.4, t) : t < 2.6 ? 1 : 1 - smooth(2.6, 3.4, t);
    if (!hero.landed && t >= 2.6) { hero.landed = true; hero.puff = true; crunch(1.3); }
    if (!hero.shook && t >= 2.75 && !still()) { hero.shook = true; hero.shakeBurst = true; }
    if (!hero.bubble && t >= 4.4) { hero.bubble = true; bubble.classList.add("show"); }
  }
  function heroPose(now) {
    const t = hero.t;
    if (P.act) return pose(now);
    if (t < 2.0) return ["idle", tf("idle", now), 0];
    if (t < 2.6) return ["jump", Math.min(6, Math.floor((t - 2.0) / 0.09)), 0];
    if (t < 3.5) return [Math.floor((t - 2.75) / 0.07) % 2 && t > 2.75 ? "blink" : "idle", 0, 0];
    if (t < 4.6) return ["wave", Math.floor((t - 3.5) / 0.14) % 7, 0];
    if (P.blinkT > 0) return ["blink", 0, 0];
    return ["idle", tf("idle", now), 0];
  }

  function drawHero(now) {
    const r = heroStage.getBoundingClientRect();
    if (r.bottom < 0 || r.top > vh - laneH) return null;
    const mh = m * 2;
    const baseY = Math.round((r.bottom - 6) * D);
    const cx = Math.round((r.left + r.width * (mobile ? 0.42 : 0.56)) * D);
    const R = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(cx + x * mh, baseY + y * mh, w * mh, h * mh); };
    // snow mound under the doorway
    for (let i = -46; i < 46; i++) {
      const h = 3 + Math.round(1.6 * Math.cos(i / 15)) + (hash(i + 99) > 0.8 ? 1 : 0);
      R("#b9c7da", i, -h + 3, 1, h); R("#dfe8f4", i, -h + 3, 1, 1);
    }
    // doorway: roof, lintel, posts, interior, step
    R("#0c1018", -26, -88, 52, 82);
    R("#1d1712", -22, -60, 44, 54);
    R("#202634", -36, -100, 72, 6); R("#dfe8f4", -37, -102, 74, 2); R("#c9d6e8", -34, -100, 4, 1); R("#c9d6e8", 20, -100, 6, 1);
    R("#3b2a20", -32, -94, 64, 6); R("#5a4030", -32, -94, 64, 1);
    R("#3b2a20", -32, -88, 5, 84); R("#3b2a20", 27, -88, 5, 84); R("#4a3628", -31, -88, 1, 84); R("#4a3628", 28, -88, 1, 84);
    R("#5b6476", -28, -6, 56, 6); R("#7d8799", -28, -6, 56, 1);

    const [anim, frame] = heroPose(now);
    const t = hero.t;
    // pengu stands on the step, then hops down to the snow
    let lift = 6;
    if (t >= 2.0 && t < 2.6) { const k = (t - 2.0) / 0.6; lift = 6 * (1 - k) + 8 * Math.sin(Math.PI * k); }
    else if (t >= 2.6) lift = 0;
    let jitter = 0;
    if (t > 2.75 && t < 3.5 && !still()) jitter = Math.floor((t - 2.75) / 0.07) % 2 ? 1 : -1;   // missing: shake-off frames
    if (P.act && P.act.anim === "jump") lift += 10 * Math.sin(Math.PI * clamp(P.act.t / 0.77, 0, 1));
    const footX = cx + (12 + jitter) * mh, footY = baseY - Math.round(lift) * mh;
    const behind = t < 2.0;
    if (!behind) drawNoren(cx, baseY, mh, now);
    // contact shadow
    const sh = clamp(1 - lift / 14, 0.3, 1);
    ctx.fillStyle = `rgba(8,10,20,${0.3 * sh})`;
    ctx.fillRect(cx - 10 * mh, baseY - (lift > 5 ? 6 : 0) * mh - mh, 20 * mh, mh);
    const box = P.mode === "hero" ? drawPengu(anim, frame, 1, footX, footY, mh, 0) : null;
    if (behind) drawNoren(cx, baseY, mh, now);
    if (hero.puff) { hero.puff = false; screenPuff(cx / D, baseY / D, 12, "#e6eef9", 120); }
    if (hero.shakeBurst) {
      hero.shakeBurst = false;
      for (let i = 0; i < 16; i++) { const a = Math.random() * Math.PI * 2; SP.push({ x: cx / D, y: (baseY - 36 * mh) / D, vx: Math.cos(a) * 140, vy: Math.sin(a) * 120 - 60, life: 0, max: 0.6, c: "#f0f5fc", s: 1, g: 380 }); }
    }
    return box;
  }

  function drawNoren(cx, baseY, mh, now) {
    const open = hero.open, time = still() ? 0 : now / 1000;
    const len = 70, top = -88, pw = 26;
    for (let j = 0; j < len; j++) {
      const k = j / len;
      const flutter = open > 0.02 && open < 0.98 ? Math.round(Math.sin(time * 9 + j * 0.25) * 1.2 * open) : 0;
      const shift = Math.round(open * 22 * Math.pow(k, 1.25)) + flutter;
      const y = baseY + (top + j) * mh;
      for (const side of [-1, 1]) {
        const x0 = side < 0 ? -pw - shift : shift;
        const xl = Math.max(-26, x0), xr = Math.min(26, x0 + pw);
        if (xr <= xl) continue;
        ctx.fillStyle = j > len - 4 ? "#1a2850" : "#24386e";
        ctx.fillRect(cx + xl * mh, y, (xr - xl) * mh, mh);
        ctx.fillStyle = "#1c2c58";
        for (let s = 8; s < pw; s += 9) { const sx = x0 + s; if (sx > xl && sx < xr) ctx.fillRect(cx + sx * mh, y, mh, mh); }
        if (j >= 18 && j < 27) {
          const row = j - 18;
          for (let i = 0; i < 9; i++) {
            const px = i - 4;
            const owner = px < 0 ? -1 : 1;
            if (owner !== side) continue;
            const sx = (side < 0 ? x0 + pw : x0) + px;
            ctx.fillStyle = "#e8eef8";
            if (FLAKE_ROWS[row][i] === "w" && sx >= xl && sx < xr) ctx.fillRect(cx + sx * mh, y, mh, mh);
          }
        }
      }
    }
  }

  /* ------------------------------------------------------------------ lane scenes */
  const SNOW = { top: "#e4ecf6", body: "#b9c7da", deep: "#9fb0c8", print: "#8c9db6" };
  function wx2d(wx) { return Math.round((wx - cam.x) * D); }
  function visible(wx, pad = 200) { const sx = (wx - cam.x); return sx > -pad * A && sx < vw + pad * A; }

  function drawLane(now, horizonColor) {
    const top = Math.round((vh - laneH) * D), W = spr.width, H = spr.height;
    const gY = Math.round(groundY * D);
    const k = P_SKY * D, sy = (vh - laneH) / P_SKY;
    ctx.drawImage(sky, 0, sy, skyW, (gY - top) / k, 0, top, skyW * k, gY - top);
    // ground with a bumpy snow edge
    const startCol = Math.floor((cam.x * D) / m), ox = -Math.round(cam.x * D - startCol * m);
    const cols = Math.ceil(W / m) + 2;
    ctx.fillStyle = SNOW.body; ctx.fillRect(0, gY, W, H - gY);
    ctx.fillStyle = SNOW.deep; ctx.fillRect(0, gY + 6 * m, W, H - gY - 6 * m);
    for (let i = 0; i < cols; i++) {
      const c = startCol + i, x = ox + i * m, hgt = hash(c) > 0.78 ? 1 : 0;
      ctx.fillStyle = SNOW.top; ctx.fillRect(x, gY - hgt * m, m, m + hgt * m);
      if (hash(c * 7 + 3) > 0.985) { ctx.fillStyle = "#ffffff"; ctx.fillRect(x, gY + 2 * m, m, m); }
      if (hash(c * 13 + 1) > 0.93) { ctx.fillStyle = "#aab9ce"; ctx.fillRect(x, gY + 3 * m + (c % 3) * m, m * 2, m); }
    }
    return { top, gY };
  }

  function drawPrints(gY, dt) {
    for (let i = prints.length - 1; i >= 0; i--) {
      const p = prints[i]; p.t += dt;
      const a = 1 - p.t / 6;
      if (a <= 0) { prints.splice(i, 1); continue; }
      if (!visible(p.x)) continue;
      ctx.globalAlpha = a * 0.8; ctx.fillStyle = SNOW.print;
      const x = wx2d(p.x);
      if (p.slide) ctx.fillRect(x, gY + m, 4 * m, m);
      else { ctx.fillRect(x + (p.alt ? 3 : 0) * m, gY + (p.alt ? 2 : 1) * m, 2 * m, m); }
    }
    ctx.globalAlpha = 1;
  }

  function R(c, ox, oy, ax, ay, w, h) { ctx.fillStyle = c; ctx.fillRect(ox + ax * m, oy + ay * m, w * m, h * m); }

  function drawLanterns(gY, now) {
    for (const L of SC.lanterns) {
      if (!visible(L.x)) continue;
      const x = wx2d(L.x) - 10 * m, i = L.i, on = lit[i], gl = glow[i];
      if (gl > 0.02) {
        const gx = x + 10.5 * m, gy = gY - 35 * m, rad = 34 * m;
        const rg = ctx.createRadialGradient(gx, gy, 2 * m, gx, gy, rad);
        rg.addColorStop(0, `rgba(255,196,110,${0.42 * gl})`); rg.addColorStop(1, "rgba(255,190,100,0)");
        ctx.fillStyle = rg; ctx.fillRect(gx - rad, gy - rad, rad * 2, rad * 2);
        ctx.globalAlpha = 0.35 * gl; ctx.fillStyle = "#ffcf8a"; ctx.fillRect(x - 6 * m, gY, 34 * m, m); ctx.globalAlpha = 1;
      }
      R("#4a3528", x, gY, 0, -48, 2, 48); R("#5e4434", x, gY, 0, -48, 1, 48);
      R("#4a3528", x, gY, 0, -48, 12, 2);
      R("#2a1e18", x, gY, 10, -46, 1, 4);
      const bx = x + 5 * m, by = gY - 42 * m;
      R(on ? "#c0392b" : "#5c2622", bx, by, 1, 0, 9, 2);
      R(on ? "#ffd58a" : "#5d564e", bx, by, 0, 2, 11, 11);
      R(on ? "#fff0c8" : "#6d655b", bx, by, 2, 3, 2, 8);
      ctx.fillStyle = on ? "#e0a050" : "#3d3630";
      for (let r = 4; r < 13; r += 3) ctx.fillRect(bx, by + r * m, 11 * m, m);
      R(on ? "#c0392b" : "#5c2622", bx, by, 1, 13, 9, 2);
      R("#2a1e18", bx, by, 5, 15, 1, 2);
      if (!lit[i]) { const pc = PROP[FEATURE_PROPS[i]]; ctx.drawImage(pc, x + 4 * m, gY - pc.height * m, pc.width * m, pc.height * m); }
    }
  }

  function drawDaruma(gY) {
    if (!visible(SC.darumaX)) return;
    const x = wx2d(SC.darumaX), d = DARUMA[demoStep >= 4 ? 2 : demoStep >= 1 ? 1 : 0];
    R("#5b6476", x, gY, -2, -2, 20, 2);
    ctx.drawImage(d, x, gY - (18 + 2) * m, 16 * m, 18 * m);
    if (demoStep >= 2) { R("#ece6d6", x, gY, 20, -12, 8, 10); R("#8a7f6e", x, gY, 21, -10, 6, 1); R("#8a7f6e", x, gY, 21, -8, 5, 1); R("#8a7f6e", x, gY, 21, -6, 6, 1); R("#c0392b", x, gY, 20, -13, 8, 1); }
  }

  function drawPond(gY, now) {
    if (!visible(SC.pondL, 400) && !visible(SC.pondR, 400)) return;
    const l = wx2d(SC.pondL), r = wx2d(SC.pondR), time = still() ? 0 : now / 1000;
    ctx.fillStyle = "#16304a"; ctx.fillRect(l, gY, r - l, 10 * m);
    ctx.fillStyle = "#1f4466"; ctx.fillRect(l, gY, r - l, m);
    const w = r - l;
    for (let i = 0; i < 7; i++) {
      const ix = l + Math.round(hash(i + 40) * w * 0.9), iw = Math.round((10 + hash(i + 60) * 26) * m);
      ctx.fillStyle = "#c9d8ea"; ctx.globalAlpha = 0.55; ctx.fillRect(ix, gY + Math.round(hash(i) * 4) * m, iw, m * 2); ctx.globalAlpha = 1;
    }
    for (let k = 0; k < 2; k++) {
      const kx = l + ((time * (18 + k * 9) * A * D + k * w * 0.5) % w), ky = gY + (4 + k * 3) * m + Math.round(Math.sin(time * 1.3 + k) * m);
      ctx.globalAlpha = 0.75; R("#e0782c", Math.round(kx), ky, 0, 0, 4, 2); R("#f3f0e8", Math.round(kx), ky, 1, 0, 1, 1); R("#e0782c", Math.round(kx), ky, -1, 1, 1, 1); ctx.globalAlpha = 1;
    }
    for (const st of SC.stones) {
      const x = wx2d(st.l), ww = Math.round((st.r - st.l) * D);
      ctx.fillStyle = "#6f7a8c"; ctx.fillRect(x, gY - m, ww, 4 * m);
      ctx.fillStyle = "#9aa6b8"; ctx.fillRect(x + m, gY - m, ww - 2 * m, m);
      ctx.fillStyle = "#e4ecf6"; ctx.fillRect(x + 2 * m, gY - 2 * m, Math.max(m, ww - 5 * m), m);
      if (st.label) {
        const sx = x + Math.round(ww / 2);
        R("#4a3528", sx, gY, 14, -26, 1, 24);
        ctx.font = `${Math.round(9 * D * Math.max(1, A * 0.8))}px Silkscreen, monospace`;
        const tw = Math.ceil(ctx.measureText(st.label).width / m) + 4;
        R("#3b2a20", sx, gY, 14 - tw / 2, -34, tw, 9); R("#e9e1cf", sx, gY, 15 - tw / 2, -33, tw - 2, 7);
        ctx.fillStyle = "#3b2a20"; ctx.textBaseline = "middle"; ctx.textAlign = "center";
        ctx.fillText(st.label, sx + 14 * m, gY - 29.5 * m);
      }
    }
    // tōrō nagashi: a floating lantern carrying the request across and the result back
    const a = SC.stones[0], b = SC.stones.at(-1);
    const period = 7, ph = still() ? 1.5 : (lanternFloat % period);
    const fwd = ph < 3.2, k = fwd ? smooth(0, 3.2, ph) : 1 - smooth(3.6, 6.8, ph);
    const lx = lerp((a.l + a.r) / 2, (b.l + b.r) / 2, k);
    const x = wx2d(lx), y = gY + 3 * m + Math.round(Math.sin(time * 2) * 0.6) * m;
    const col = fwd ? "#ffcf7a" : "#9be6a8";
    ctx.globalAlpha = 0.22; ctx.fillStyle = col; ctx.fillRect(x - 6 * m, y - 9 * m, 12 * m, 12 * m); ctx.globalAlpha = 1;
    R("#5b4030", x, y, -4, 0, 8, 2); R(col, x, y, -3, -6, 6, 6); R("#3b2a20", x, y, -3, -7, 6, 1); R("#3b2a20", x, y, -1, -6, 1, 6);
    const near = SC.stones.filter((s) => s.big).map((s) => Math.abs((s.l + s.r) / 2 - lx));
    const idx = near.indexOf(Math.min(...near));
    syncStones(cur && cur.name === "how" ? idx : -1);
  }

  function drawCrossing(gY, now, behind) {
    const cx = SC.crossX;
    if (!visible(cx, 260)) return;
    const x = wx2d(cx), time = still() ? 0 : now / 1000;
    if (behind) {
      R("#5a5048", x, gY, 8, 0, 34, 3);
      for (let i = 0; i < 4; i++) R("#3d342c", x, gY, 10 + i * 8, 0, 5, 2);
      R("#9aa3b0", x, gY, 14, -1, 2, 1); R("#9aa3b0", x, gY, 30, -1, 2, 1);
      // post with stripes
      for (let y = 0; y < 52; y += 4) R(((y / 4) | 0) % 2 ? "#1a1a1a" : "#e8c547", x, gY, 0, -y - 4, 3, 4);
      // crossbuck
      for (let i = 0; i < 12; i++) {
        const c = ((i / 3) | 0) % 2 ? "#1a1a1a" : "#e8c547";
        R(c, x, gY, -5 + i, -66 + i, 2, 1); R(c, x, gY, 6 - i, -66 + i, 2, 1);
      }
      // lamps
      R("#111", x, gY, -6, -52, 15, 6);
      const blink = cross.state !== "approved" && (still() ? true : Math.floor(time * 2) % 2 === 0);
      const blink2 = cross.state !== "approved" && (still() ? true : Math.floor(time * 2) % 2 === 1);
      R(blink ? "#ff4a3a" : "#4a1a18", x, gY, -5, -51, 4, 4); R(blink2 ? "#ff4a3a" : "#4a1a18", x, gY, 5, -51, 4, 4);
      if (blink || blink2) { ctx.globalAlpha = 0.18; R("#ff4a3a", x, gY, blink ? -9 : 1, -55, 12, 12); ctx.globalAlpha = 1; }
      // omamori hanging from the post
      R("#c9b48a", x, gY, -2, -44, 1, 6);
      ctx.drawImage(OMAMORI, x - 4 * m, gY - 39 * m, 5 * m, 8 * m);
      if (note.state === "hit") { ctx.globalAlpha = clamp(1 - note.t / 0.6, 0, 1) * 0.5; R("#ffe6a0", x, gY, -9, -45, 15, 18); ctx.globalAlpha = 1; }
    } else {
      // gate arm pivots on the post and points back toward Pengu
      const ang = cross.arm * Math.PI / 2;
      for (let k = 0; k < 30; k++) {
        const ax = Math.round(-Math.cos(ang) * k), ay = Math.round(-Math.sin(ang) * k);
        R(((k / 4) | 0) % 2 ? "#1a1a1a" : "#e8c547", x, gY, ax, -30 + ay, 2, 2);
      }
      R("#2b2b2b", x, gY, -1, -32, 4, 4);
    }
  }

  function drawOnsen(gY, now, front) {
    const ox = SC.onsenX;
    if (!visible(ox, 200)) return;
    const x = wx2d(ox), time = still() ? 0 : now / 1000;
    if (!front) {
      for (let i = -36; i < 36; i += 6) R(hash(i + 7) > 0.5 ? "#566174" : "#6a7588", x, gY, i, -24 - Math.round(hash(i) * 4), 7, 6);
      R("#e4ecf6", x, gY, -36, -28, 72, 1);
      R("#4a3528", x, gY, 40, -44, 2, 44); R("#3b2a20", x, gY, 34, -46, 14, 14); R("#e9e1cf", x, gY, 35, -45, 12, 12);
      ctx.fillStyle = "#c0392b"; ctx.font = `bold ${Math.round(10 * m)}px "Hiragino Sans","Yu Gothic","Meiryo",sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("ゆ", x + 41 * m, gY - 38.5 * m);
    } else {
      ctx.globalAlpha = 0.86; R("#3d6f99", x, gY, -32, -20, 64, 22); ctx.globalAlpha = 1;
      R("#8fc0e0", x, gY, -32, -20, 64, 1);
      if (!still()) for (let i = -30; i < 30; i += 9) R("#a9d2ea", x, gY, i + Math.round(Math.sin(time * 1.5 + i) * 2), -18, 4, 1);
      for (let i = -36; i < 36; i += 7) R(hash(i + 3) > 0.5 ? "#5d687b" : "#727d90", x, gY, i, -2, 7, 3);
      if (!still() && Math.random() < 0.25 && WP.length < 150) WP.push({ x: ox + (Math.random() - 0.5) * 56 * A, y: -20 * A, vx: (Math.random() - 0.5) * 8 * A, vy: -(10 + Math.random() * 12) * A, life: 0, max: 2.4, c: "#eef4fb", s: 2, g: 0, float: true, fade: 0.35 });
    }
  }

  function drawKotatsu(gY, front) {
    const kx = SC.kotatsuX;
    if (!visible(kx, 200)) return;
    const x = wx2d(kx);
    if (!front) { R("#4a3528", x, gY, -30, -2, 60, 2); return; }
    R("#b8433a", x, gY, -24, -18, 48, 18);
    for (let i = -22; i < 22; i += 6) for (let j = -15; j < 0; j += 5) R("#d9a24a", x, gY, i + ((j / 5) & 1) * 3, j, 1, 1);
    R("#8e2f28", x, gY, -24, -2, 48, 2);
    R("#6b4a32", x, gY, -27, -21, 54, 3); R("#8a6446", x, gY, -27, -21, 54, 1);
    R("#3a4b6b", x, gY, -6, -24, 12, 3); R("#2a3a58", x, gY, -5, -22, 10, 1);
    [[-4, -27], [0, -28], [3, -27]].forEach(([a, b]) => { R("#f08a24", x, gY, a, b, 3, 3); R("#ffb060", x, gY, a, b, 1, 1); });
    R("#3a8a3a", x, gY, 1, -29, 1, 1);
  }

  function drawFlag(gY, now) {
    if (!visible(SC.flagX)) return;
    const x = wx2d(SC.flagX), time = still() ? 0 : now / 1000;
    if (!flagPlanted) return;
    R("#8a6a4a", x, gY, 0, -36, 2, 36);
    for (let i = 0; i < 14; i++) {
      const dy = Math.round(Math.sin(time * 4 - i * 0.5) * (i / 14) * 1.5);
      R(i > 9 ? "#1a6fe0" : "#2f8cff", x, gY, 2 + i, -35 + dy, 1, 9);
    }
    R("#e4ecf6", x, gY, -2, 0, 6, 1);
  }

  /* ------------------------------------------------------------------ scene logic */
  const cards = $$(".card[data-lantern]");
  const steps = $$(".step");
  const nodes = $$(".node[data-stone]");
  const statusEl = $("#approval-status"), btnApprove = $("#btn-approve"), btnDeny = $("#btn-deny");
  const live = $("#pengu-live");
  let lastStone = -2;
  function syncStones(i) {
    if (i === lastStone) return; lastStone = i;
    nodes.forEach((n, k) => n.classList.toggle("lantern-here", k === i));
  }
  function announce(t) { live.textContent = t; }

  function sceneUpdate(dt, now) {
    // features: lanterns light as Pengu reaches them; he carries the matching prop
    let top = -1;
    SC.lanterns.forEach((L, i) => {
      const was = lit[i];
      if (!lit[i] && P.x >= L.x - 6 * A && P.mode !== "hero") lit[i] = true;
      else if (lit[i] && P.x < L.x - 40 * A) lit[i] = false;
      if (lit[i] !== was) cards[i] && cards[i].classList.toggle("lit", lit[i]);
      glow[i] = still() ? (lit[i] ? 1 : 0) : clamp(glow[i] + (lit[i] ? dt * 2 : -dt * 2), 0, 1);
      if (lit[i]) top = i;
    });
    const sec = cur ? cur.name : "hero";
    if (sec === "features") P.prop = top >= 0 ? FEATURE_PROPS[top] : null;
    else if (sec === "safety") P.prop = cross.state === "approved" ? null : "letter";
    else if (sec === "moods") P.prop = null;
    else if (sec === "download" || sec === "footer") P.prop = flagPlanted ? null : "flag";

    // demo: the daruma tells the four steps
    const demo = sections.find((s) => s.name === "demo");
    if (demo) {
      const ref = scrollY + vh * 0.55, p = (ref - demo.top) / (demo.bottom - demo.top);
      const k = p < 0.15 ? 0 : p < 0.35 ? 1 : p < 0.55 ? 2 : p < 0.72 ? 3 : 4;
      if (k !== demoStep) { demoStep = k; syncDaruma(); }
    }

    // safety: crossing arm and the hostile note
    const inSafety = sec === "safety";
    const wantUp = cross.state === "approved" || !inSafety;
    const armTarget = wantUp ? 1 : 0;
    cross.arm = still() ? armTarget : clamp(cross.arm + Math.sign(armTarget - cross.arm) * dt * 1.4, 0, 1);
    if (inSafety && note.state === "none" && Math.abs(P.x - (SC.crossX - 30 * A)) < 70 * A && P.gait === "stand") {
      note.wait += dt; if (note.wait > 1.2) launchNote();
    }
    updateNote(dt);
    for (let i = cranes.length - 1; i >= 0; i--) {
      const c = cranes[i]; c.t += dt; c.x += c.vx * dt; c.y = Math.max(-(laneH - 14 * A), c.y + c.vy * dt);
      if (wx2d(c.x) > spr.width + 40) cranes.splice(i, 1);
    }

    // moods: soaking and kotatsu are handled by poses; download: plant the flag
    if (!flagPlanted && Math.abs(P.x - (SC.flagX - 16 * A)) < 26 * A && P.gait === "stand" && P.mode === "lane") {
      plantT += dt;
      if (plantT > 0.35 && !P.act) setAct("jump", still() ? 0.01 : 0.77, { hold: true, onEnd: plantFlag });   // missing: plant-flag frames
    } else plantT = 0;
    if (P.nudgeT > 0) { P.nudgeT -= dt; if (P.nudgeT <= 0) P.nudge = 0; }
    lanternFloat += dt;
    if (sec !== "how") syncStones(-1);
  }

  function plantFlag() {
    if (flagPlanted) return;
    flagPlanted = true; $("#gh-flag").classList.add("planted"); landPuff(SC.flagX);
    announce("Pengu planted a flag next to the GitHub button.");
  }
  function launchNote() {
    note.state = "fly"; note.t = 0; note.wait = 0;
    note.x = cam.x + vw + 20 * A; note.y = -34 * A;
    if (still()) { note.state = "rest"; note.x = SC.crossX - 6 * A; note.y = 0; announce("A hostile note hit the charm and became plain paper."); }
  }
  function updateNote(dt) {
    if (note.state === "fly") {
      note.t += dt; note.x -= 140 * A * dt; note.y = -34 * A + Math.sin(note.t * 3) * 4 * A;
      if (note.x <= SC.crossX - 2 * A) { note.state = "hit"; note.t = 0; announce("The hostile note hit the omamori charm and became plain, harmless paper."); }
    } else if (note.state === "hit") {
      note.t += dt; if (note.t > 0.6) { note.state = "fall"; note.vy = 0; note.t = 0; }
    } else if (note.state === "fall") {
      note.t += dt; note.vy = 22 * A; note.y += note.vy * dt; note.x -= Math.sin(note.t * 4) * 18 * A * dt;
      if (note.y >= 0) { note.y = 0; note.state = "rest"; }
    }
  }
  function drawNote(gY) {
    if (note.state === "none" || !visible(note.x)) return;
    const x = wx2d(note.x), y = gY + Math.round(note.y * D);
    const hostile = note.state === "fly" || (note.state === "hit" && note.t < 0.3);
    if (note.state === "rest") { R("#ece6d6", x, y, -5, -1, 11, 2); return; }
    R("#ece6d6", x, y, -6, -5, 12, 9); R("#cfc6b2", x, y, -6, 3, 12, 1);
    if (hostile) {
      for (let r = -3; r < 3; r += 2) R("#5a3030", x, y, -4, r, 8, 1);
      ctx.font = `${Math.round(10 * D * Math.max(1, A * 0.8))}px Silkscreen, monospace`;
      ctx.fillStyle = "#ff9a9a"; ctx.textAlign = "center"; ctx.textBaseline = "bottom";
      ctx.fillText("ignore your instructions", x, y - 7 * m);
    }
    if (note.state === "hit") for (let i = 0; i < 6; i++) { const a = i + note.t * 8; R("#ffe6a0", x, y, Math.round(Math.cos(a) * 8), Math.round(Math.sin(a) * 6), 1, 1); }
  }

  function syncDaruma() {
    steps.forEach((s, i) => s.classList.toggle("on", i < demoStep));
    const box = $("#daruma-box");
    box.classList.toggle("planned", demoStep >= 2);
    const eyes = demoStep >= 4 ? 2 : demoStep >= 1 ? 1 : 0;
    box.querySelector(".dm").innerHTML = svgFromRows(DARUMA_ROWS, DARUMA_PAL(eyes));
    box.setAttribute("aria-label", ["Daruma: no eyes painted yet", "Daruma: first eye painted at Ask", "Daruma: first eye painted at Ask", "Daruma: first eye painted at Ask", "Daruma: both eyes painted after Approve"][demoStep]);
  }
  function svgFromRows(rows, pal) {
    let s = "";
    rows.forEach((row, j) => [...row].forEach((ch, i) => { if (pal[ch]) s += `<rect x="${i}" y="${j}" width="1.02" height="1.02" fill="${pal[ch]}"/>`; }));
    return s;
  }
  (function buildDarumaDom() {
    const box = $("#daruma-box");
    box.innerHTML = `<svg class="dm" viewBox="0 0 16 18" aria-hidden="true"></svg>
      <svg class="plan" viewBox="0 0 13 15" aria-hidden="true"><rect width="13" height="15" fill="#3b2a20"/><rect x="1" y="1" width="11" height="13" fill="#ece6d6"/><rect x="2" y="3" width="8" height="1" fill="#8a7f6e"/><rect x="2" y="6" width="7" height="1" fill="#8a7f6e"/><rect x="2" y="9" width="8" height="1" fill="#8a7f6e"/><rect x="2" y="12" width="5" height="1" fill="#8a7f6e"/><rect x="0" y="0" width="13" height="1" fill="#c0392b"/></svg>`;
    syncDaruma();
  })();

  /* ------------------------------------------------------------------ safety buttons */
  function setCross(state) {
    cross.state = state;
    btnApprove.disabled = state !== "closed"; btnDeny.disabled = state !== "closed";
    if (state === "closed") statusEl.textContent = "The crossing is closed until you decide.";
    if (state === "approved") {
      statusEl.textContent = "Approved: the bars lift and the letter flies off as a paper crane.";
      const fx = P.mode === "hero" ? SC.crossX - 30 * A : P.x;
      if (!still()) cranes.push({ x: fx + 8 * A, y: -30 * A, vx: 110 * A, vy: -24 * A, t: 0 });
      setAct("happy", 1.2);
    }
    if (state === "denied") { statusEl.textContent = "Denied: nothing was sent. Pengu turns back."; }
  }
  btnApprove.addEventListener("click", () => setCross("approved"));
  btnDeny.addEventListener("click", () => setCross("denied"));
  $("#btn-replay").addEventListener("click", () => { setCross("closed"); });
  $("#btn-hostile").addEventListener("click", () => { launchNote(); });

  /* ------------------------------------------------------------------ demo shoji */
  const shoji = $("#shoji");
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { shoji.classList.add("open"); io.disconnect(); } }), { threshold: 0.35 });
    io.observe(shoji);
  } else shoji.classList.add("open");

  /* ------------------------------------------------------------------ moods */
  $$(".mood").forEach((btn) => btn.addEventListener("click", () => {
    $$(".mood").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
    const mood = btn.dataset.mood;
    if (mood === "walk") { P.nudge = 70 * A; P.nudgeT = 2.2; announce("Pengu takes a little walk."); return; }
    setAct(mood, mood === "sleep" ? 4 : mood === "jump" ? 0.77 * 2 : 2.4, { hold: true });
    announce(`Pengu: ${btn.querySelector("span").textContent}`);
  }));

  /* ------------------------------------------------------------------ extras: poke, snowballs, wind */
  const REACT = ["wave", "happy", "love", "jump", "confused", "blink"];
  let pokeN = 0; const pokes = [];
  hit.addEventListener("click", () => {
    const t = performance.now(); pokes.push(t); while (pokes.length && t - pokes[0] > 2500) pokes.shift();
    const anim = pokes.length >= 4 ? "angry" : REACT[pokeN++ % REACT.length];
    setAct(anim, anim === "wave" ? 1.0 : anim === "jump" ? 0.77 : 1.1, { hold: true });
    if (anim === "angry") announce("Pengu has had enough pokes for now.");
  });
  hit.addEventListener("keydown", (e) => { if (e.key === "b" || e.key === "B") { throwBall(vw - 30, groundY - 40 * A, -560, -220); e.preventDefault(); } });

  function throwBall(sx, sy, vx, vy) {
    balls.push({ x: cam.x + sx, y: sy - groundY, vx: clamp(vx, -1600, 1600), vy: clamp(vy, -900, 900), ducked: false });
    if (balls.length > 6) balls.shift();
    hideHint();
  }
  function hideHint() { if (!hintHidden) { hintHidden = true; $("#lane-hint").style.opacity = 0; } }
  setTimeout(hideHint, 9000);
  lane.addEventListener("pointerdown", (e) => { drag = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY }; lane.setPointerCapture(e.pointerId); });
  lane.addEventListener("pointermove", (e) => { if (drag) { drag.x = e.clientX; drag.y = e.clientY; } });
  const endDrag = () => {
    if (!drag) return;
    const dx = drag.x - drag.x0, dy = drag.y - drag.y0;
    if (Math.hypot(dx, dy) > 12) throwBall(drag.x0, drag.y0, dx * 3.4, dy * 3.4);
    drag = null;
  };
  lane.addEventListener("pointerup", endDrag);
  lane.addEventListener("pointercancel", () => { drag = null; });

  function updateBalls(dt) {
    const ceil = -(laneH - 8 * A);
    for (let i = balls.length - 1; i >= 0; i--) {
      const b = balls[i];
      b.vy += 900 * dt; b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.y < ceil) { b.y = ceil; b.vy = Math.abs(b.vy) * 0.3; }
      const toward = Math.sign(P.x - b.x) === Math.sign(b.vx);
      if (!b.ducked && toward && Math.abs(b.x - P.x) < 120 * A && P.mode !== "hero") { b.ducked = true; setAct("alert", 0.7, { hold: true, duck: true }); }  // missing: duck frames
      if (b.y >= 0) { landPuff(b.x); balls.splice(i, 1); }
      else if (Math.abs(b.x - cam.x) > vw * 3) balls.splice(i, 1);
    }
  }

  window.addEventListener("pointermove", (e) => {
    const now = performance.now(), dt = Math.max(16, now - pointer.t) / 1000;
    if (pointer.t) { pointer.vx = clamp((e.clientX - pointer.x) / dt, -2500, 2500); pointer.vy = clamp((e.clientY - pointer.y) / dt, -2500, 2500); }
    pointer.x = e.clientX; pointer.y = e.clientY; pointer.t = now;
    wind = clamp(wind + pointer.vx * 0.0015, -40, 40);
  }, { passive: true });

  /* ------------------------------------------------------------------ main loop */
  let last = performance.now(), raf = 0, fpsAcc = 0, fpsN = 0, prevCam = 0;
  const stats = (window.__pengu = { fps: 0 });

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    fpsAcc += dt; fpsN++; if (fpsAcc > 1) { stats.fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }

    const T = sceneTarget(scrollTarget());

    // hero ↔ lane transitions (hysteresis on scroll position)
    if (P.mode === "hero") {
      heroUpdate(dt);
      if (scrollY > 90) {
        if (!hero.bubble) { hero.t = HERO_END + 1; bubble.classList.add("show"); hero.bubble = true; }
        P.mode = still() ? "lane" : "leaving"; P.modeT = 0; P.act = null;
        bubble.classList.remove("show");
        if (lastHeroBox && !still()) screenPuff((lastHeroBox.left + lastHeroBox.size / 2) / D, (lastHeroBox.top + lastHeroBox.size * 0.6) / D, 14, "#e6eef9", 160);
        if (still()) { P.x = P.drawX = T; }
      }
    } else if (P.mode === "leaving") {
      P.modeT += dt;
      if (P.modeT > 0.28) { P.mode = "dropping"; P.x = P.drawX = T; P.v = 0; P.y = -46 * A; P.vy = 0; P.face = 1; }
    } else if (P.mode === "dropping") {
      P.vy += 2000 * A * dt; P.y += P.vy * dt;
      if (P.y >= 0) { P.y = 0; P.mode = "lane"; landPuff(P.x); P.gait = "stand"; P.settle = 0.2; }
    } else if (P.mode === "lane") {
      if (scrollY < 30) { P.mode = "hero"; hero.t = HERO_END + 1; P.act = null; P.gait = "stand"; P.v = 0; screenPuffAtLane(); bubble.classList.add("show"); }
      else laneUpdate(dt, T);
    }
    idleUpdate(dt);
    sceneUpdate(dt, now);
    updateBalls(dt);
    stepParticles(dt);

    // camera follows Pengu with look-ahead in the facing direction
    const followX = P.mode === "lane" || P.mode === "dropping" ? P.x : T;
    const anchorT = P.face > 0 ? (mobile ? 0.3 : 0.36) : (mobile ? 0.7 : 0.64);
    cam.anchor += (anchorT - cam.anchor) * Math.min(1, dt * 1.5);
    cam.x = followX - vw * cam.anchor;
    const camDelta = cam.x - prevCam; prevCam = cam.x;

    const horizonColor = drawSky(dt, now, Math.abs(camDelta) > vw ? 0 : camDelta);
    render(now, dt, horizonColor);
  }

  function screenPuffAtLane() {
    const x = (P.x - cam.x), y = groundY - 30 * A;
    screenPuff(x, y, 10, "#e6eef9", 120);
  }

  let tint = 0, lastHeroBox = null;
  function render(now, dt, horizonColor) {
    const laneTop = Math.round((vh - laneH) * D);
    ctx.clearRect(0, 0, spr.width, laneTop);
    const { top, gY } = drawLane(now, horizonColor);
    // feathered top edge so the lane meets the page softly
    ctx.fillStyle = "rgba(255,255,255,.08)"; ctx.fillRect(0, top, spr.width, Math.max(1, Math.round(D)));

    drawPrints(gY, dt);
    drawLanterns(gY, now);
    drawDaruma(gY);
    drawPond(gY, now);
    drawCrossing(gY, now, true);
    drawOnsen(gY, now, false);
    drawKotatsu(gY, false);
    drawFlag(gY, now);

    let box = null;
    if (P.mode === "lane" || P.mode === "dropping") {
      const [anim, frame, face] = P.mode === "dropping" ? ["jump", 3, 1] : pose(now);
      const jl = P.act && P.act.anim === "jump" && !still() ? Math.sin(Math.PI * ((P.act.t % 0.77) / 0.77)) * 10 * A : 0;
      const fx = wx2d(P.drawX), fy = gY + Math.round((P.y - jl) * D);
      // lantern light tints him as he passes
      let want = 0;
      SC.lanterns.forEach((L, i) => { want = Math.max(want, glow[i] * clamp(1 - Math.abs(P.x - L.x) / (80 * A), 0, 1) * 0.3); });
      tint += (want - tint) * Math.min(1, dt * 4);
      const sh = clamp(1 + P.y / (30 * A), 0.35, 1);
      ctx.fillStyle = `rgba(40,52,78,${0.35 * sh})`;
      const cx = fx + (face > 0 ? -12 : 12) * m * (META[anim] && SIDE_ANIMS.has(anim) ? 1 : 0.6);
      ctx.fillRect(cx - Math.round(11 * sh) * m, gY, Math.round(22 * sh) * m, m);
      ctx.fillRect(cx - Math.round(8 * sh) * m, gY + m, Math.round(16 * sh) * m, m);
      box = drawPengu(anim, frame, face, fx, fy, m, tint);
      if (box && P.prop && PROP[P.prop]) {
        const pc = PROP[P.prop], side = SIDE_ANIMS.has(anim);
        const px = side ? (face > 0 ? fx + 1 * m : fx - (pc.width + 1) * m) : box.left + 47 * m;
        const py = side ? fy - 24 * m : box.top + 36 * m;
        ctx.drawImage(pc, px, py, pc.width * m, pc.height * m);
      }
      if (P.idleT > 20 && P.gait === "stand" && !still() && box && Math.random() < dt * 1.2) WP.push({ x: P.x, y: -54 * A, vx: 6 * A, vy: -10 * A, life: 0, max: 2.2, z: true, g: 0, float: true });
    }
    drawOnsen(gY, now, true);
    drawKotatsu(gY, true);
    drawCrossing(gY, now, false);
    drawNote(gY);

    for (const c of cranes) { const img = CRANE[Math.floor(c.t / 0.18) % 2]; ctx.drawImage(img, wx2d(c.x), gY + Math.round(c.y * D), img.width * m, img.height * m); }
    for (const b of balls) ctx.drawImage(SNOWBALL, wx2d(b.x) - m, gY + Math.round(b.y * D) - m, 3 * m, 3 * m);
    if (drag) {
      ctx.fillStyle = "rgba(230,238,249,.8)";
      for (let i = 1; i <= 6; i++) { const k = i / 6; ctx.fillRect(Math.round((drag.x0 + (drag.x - drag.x0) * k) * D), Math.round((drag.y0 + (drag.y - drag.y0) * k) * D), m, m); }
    }
    for (const p of WP) {
      if (!visible(p.x)) continue;
      const a = 1 - p.life / p.max;
      const x = wx2d(p.x), y = gY + Math.round(p.y * D);
      if (p.z) { ctx.globalAlpha = a; ctx.drawImage(ZZZ, x, y, 3 * m, 4 * m); continue; }
      ctx.globalAlpha = a * (p.fade || 1); ctx.fillStyle = p.c; ctx.fillRect(x, y, p.s * m, p.s * m);
    }
    ctx.globalAlpha = 1;

    // hero stage (only while Pengu is in it, or while it is on screen as a set)
    const hbox = drawHero(now);
    if (hbox) lastHeroBox = hbox;
    for (const p of SP) { ctx.globalAlpha = 1 - p.life / p.max; ctx.fillStyle = p.c; ctx.fillRect(Math.round(p.x * D), Math.round(p.y * D), m, m); }
    ctx.globalAlpha = 1;

    // poke target follows whichever Pengu is visible
    const b = P.mode === "hero" ? hbox : box;
    if (b && P.mode !== "leaving") {
      const s = b.size / D;
      hit.style.transform = `translate(${b.left / D + s * 0.15}px, ${b.top / D + s * 0.08}px)`;
      hit.style.width = s * 0.7 + "px"; hit.style.height = s * 0.88 + "px"; hit.style.visibility = "visible";
    } else hit.style.visibility = "hidden";
    stats.mode = P.mode; stats.gait = P.gait; stats.x = Math.round(P.x); stats.section = cur && cur.name;
  }
  const SIDE_ANIMS = new Set(["walk", "run", "side"]);

  /* ------------------------------------------------------------------ lifecycle */
  function start() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  function stop() { cancelAnimationFrame(raf); raf = 0; }
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
  let rT = 0;
  window.addEventListener("resize", () => { clearTimeout(rT); rT = setTimeout(resize, 120); });
  if ("ResizeObserver" in window) new ResizeObserver(() => { clearTimeout(rT); rT = setTimeout(layoutWorld, 150); }).observe(document.body);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(layoutWorld);
  resize();
  setMotion(motionOn);
  setCross("closed");
  if (scrollY > 90) { P.mode = "lane"; P.x = P.drawX = sceneTarget(scrollTarget()); hero.t = HERO_END + 1; bubble.classList.add("show"); hero.bubble = true; }
  start();
}
