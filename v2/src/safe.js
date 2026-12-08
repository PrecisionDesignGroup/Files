/* ---------- PLAY: "Dial Safe" — crack five vaults with the dial ----------
   The second game in Play. The game switch on the title cards picks Ascent or Dial Safe (remembered in pd-play-game);
   .screen gets g-alt + g-safe while Dial Safe is picked, which pauses Ascent and swaps the cards, HUD and crank.
   The section dial becomes the safe dial during a run: turn it the way the arrow says, listen for the clicks,
   five bars on the meter = the gate, then Set. A wrong set adds 5 s. Score = total time for all five vaults.
   Scores go to the same leaderboard Worker as Ascent (/safe/score, /safe/board). */
(function () {
  const screenEl = document.getElementById("screen"), rail = document.getElementById("rail");
  const panel = document.querySelector('[data-panel="play"]');
  if (!screenEl || !rail || !panel) return;
  const $ = (id) => document.getElementById(id);
  const g = panel.querySelector(".g"), root = $("sf"), stage = $("sfStage"), cv = $("sfCanvas");
  if (!g || !root || !stage || !cv) return;
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  const store = { get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  const fmt = (s) => { s = Math.max(0, s); const m = Math.floor(s / 60), r = s - m * 60; return m + ":" + (r < 10 ? "0" : "") + r.toFixed(1); };
  let best = +store.get("pd-safe-best", 0) || 0;

  /* ---------- game switch (shared by every Play game) ---------- */
  const GAMES = ["ascent", "safe"];
  let game = store.get("pd-play-game", "ascent"); if (!GAMES.includes(game)) game = "ascent";
  function choose(id, quiet) {
    if (playing) quit();
    game = id; if (GAMES.includes(id)) store.set("pd-play-game", id); window.PD_GAME = id; /* "hub" = the Play library or an iframe game (hub.js) */
    screenEl.classList.toggle("g-alt", id !== "ascent");
    screenEl.classList.toggle("g-safe", id === "safe");
    panel.querySelectorAll(".g-games button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.game === id)));
    if (!quiet) { tone(587, .05); try { window.gtag && gtag("event", "game_switch", { game: id }); } catch {} }
    setActive(); sideState();
  }
  panel.querySelectorAll(".g-games").forEach(sw => sw.addEventListener("click", e => { const b = e.target.closest("button[data-game]"); if (b && b.dataset.game !== game) choose(b.dataset.game); }));

  /* ---------- 1-bit dither, same as Ascent ---------- */
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + .5) / 16);
  function bitmap(w, h) {
    let im; try { im = ctx.getImageData(0, 0, w, h); } catch { return; }
    const d = im.data;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
      const L = ((d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) / 255 - .15) / .7, o = L > BAYER[(y & 3) * 4 + (x & 3)] ? 255 : 8;
      d[i] = d[i + 1] = d[i + 2] = o; d[i + 3] = 255;
    }
    ctx.putImageData(im, 0, 0);
  }

  /* ---------- layout: the free area between the header, the side nav and the HUD ---------- */
  const LY = { land: { w: 420, h: 290, dx: 150, dy: 142, R: 118, px: 292, py: 26, pw: 118, ph: 240 }, port: { w: 300, h: 430, dx: 150, dy: 140, R: 120, px: 20, py: 280, pw: 260, ph: 140 } };
  let W = 0, H = 0, S = 1, OX = 0, OY = 0, P = false, L = LY.land, k = 1;
  function resize() {
    const r = stage.getBoundingClientRect(); if (r.width < 50 || r.height < 50) return;
    const dd = window.devicePixelRatio || 1; let q = 2; while ((r.width * dd / q) * (r.height * dd / q) > 520000) q++;
    k = dd / q; cv.width = Math.floor(r.width * k); cv.height = Math.floor(r.height * k); cv.style.width = cv.width / k + "px"; cv.style.height = cv.height / k + "px";
    W = cv.width; H = cv.height;
    const gs = getComputedStyle(g), gl = parseFloat(gs.paddingLeft) || 0, gr = parseFloat(gs.paddingRight) || 0;
    const top = screenEl.querySelector(".top"), tb = top ? Math.max(0, top.getBoundingClientRect().bottom - r.top + 8) : 0;
    const hud = $("sfHud"), hb = hud ? Math.max(0, r.bottom - hud.getBoundingClientRect().top + 8) : 50;
    const ax = gl * k, aw = W - (gl + gr) * k, ay = tb * k, ah = H - (tb + hb) * k;
    P = ah > aw * 1.1; L = P ? LY.port : LY.land;
    S = Math.max(.2, Math.min(aw / L.w, ah / L.h)); OX = ax + (aw - L.w * S) / 2; OY = ay + (ah - L.h * S) / 2;
  }

  /* ---------- vaults: each one harder ---------- */
  const VAULTS = [
    { n: 3, zone: 14, tol: 1, dec: 0, name: "Petty cash" },
    { n: 3, zone: 11, tol: 1, dec: 0, name: "Sample room" },
    { n: 4, zone: 9, tol: 0, dec: 1, name: "Archive" },
    { n: 4, zone: 7, tol: 0, dec: 1, name: "Master files" },
    { n: 5, zone: 6, tol: 0, dec: 2, name: "The grail" }];
  const PEN = 5;
  const cd = (a, b) => { const d = Math.abs(((a - b) % 100 + 100) % 100); return Math.min(d, 100 - d); };
  const num = (p) => ((Math.round(p) % 100) + 100) % 100;

  /* ---------- state ---------- */
  let active = false, playing = false, phase = "", pt = 0, t = 0, vi = 0, V = null, combo = [], dirs = [], decoys = [], step = 0, clock = 0, pen = 0, miss = 0, shake = 0, stamp = "", stampT = 0;
  let pos = 0, input = 0, keyDir = 0, holdDir = 0, lastIn = 9, lastDir = 0, lastN = 0, level = 0, wave = new Array(64).fill(0), pins = [], openK = 0, crankPos = 0, splits = [];
  function newVault() {
    V = VAULTS[vi]; combo = []; dirs = []; decoys = []; let at = num(pos);
    for (let i = 0; i < V.n; i++) { let c; do { c = Math.floor(Math.random() * 100); } while (cd(c, at) < 22 || combo.some(x => cd(x, c) < 8)); combo.push(c); dirs.push(i % 2 ? -1 : 1); at = c; }
    for (let i = 0; i < V.dec; i++) { let c; do { c = Math.floor(Math.random() * 100); } while (combo.some(x => cd(x, c) < V.zone + 4) || decoys.some(x => cd(x, c) < 10)); decoys.push(c); }
    step = 0; lastDir = 0; pins = combo.map(() => 0); phase = "in"; pt = 0; openK = 0; stamp = ""; level = 0; hud();
    banner(`Vault ${vi + 1}`, V.name);
  }
  function strength(n) { /* how loud the click at number n is, for the wheel being set */
    if (phase !== "seek") return .04;
    if (lastDir !== dirs[step]) return .05;
    const d = cd(n, combo[step]); if (d === 0) return 1;
    let s = d <= V.zone ? .16 + .6 * (1 - d / V.zone) : .08;
    for (const c of decoys) { const e = cd(n, c), z = V.zone * .6; if (e === 0) s = Math.max(s, .8); else if (e <= z) s = Math.max(s, .12 + .5 * (1 - e / z)); }
    return Math.min(.8, s);
  }
  function setNum() {
    if (!playing || phase !== "seek") return;
    const n = num(pos);
    if (lastDir === dirs[step] && cd(n, combo[step]) <= V.tol) {
      pins[step] = 1e-3; step++; lastDir = 0; SFX.drop(); stamp = "SET"; stampT = .7;
      if (step >= V.n) { phase = "open"; pt = 0; splits.push(Math.round((clock + pen) * 1000)); SFX.open(); } else level = 0;
    } else { miss++; pen += PEN; shake = .35; stamp = "+" + PEN + "s"; stampT = .9; SFX.wrong(); try { navigator.vibrate && navigator.vibrate(40); } catch {} }
    hud();
  }

  /* ---------- HUD, banner, cards ---------- */
  const ui = { vault: $("sfVault"), num: $("sfNum"), time: $("sfTime"), pen: $("sfPen"), best: $("sfBest"), best2: $("sfBest2"), banner: $("sfBanner"), title: $("sfTitle"), start: $("sfStart"), last: $("sfLast"), set: $("sfSet") };
  function hud() {
    if (ui.vault) ui.vault.textContent = V ? `${vi + 1}/${VAULTS.length}` : "-";
    if (ui.num) ui.num.textContent = V ? `${Math.min(step + 1, V.n)}/${V.n}` : "-";
    if (ui.time) ui.time.textContent = fmt(clock + pen);
    if (ui.pen) ui.pen.textContent = pen + "s";
    const b = best ? fmt(best) : "--"; if (ui.best) ui.best.textContent = b; if (ui.best2) ui.best2.textContent = b;
  }
  let bannerT = 0;
  function banner(txt, sub) {
    if (!ui.banner) return;
    ui.banner.innerHTML = ""; const bb = document.createElement("b"); bb.textContent = txt; ui.banner.appendChild(bb);
    if (sub) { const s = document.createElement("span"); s.textContent = sub; ui.banner.appendChild(s); }
    ui.banner.classList.remove("show"); void ui.banner.offsetWidth; ui.banner.classList.add("show");
    clearTimeout(bannerT); bannerT = setTimeout(() => ui.banner.classList.remove("show"), 1400);
  }

  /* ---------- run control ---------- */
  function start() {
    LB.begin();
    playing = true; vi = 0; clock = 0; pen = 0; miss = 0; splits = []; input = 0; keyDir = holdDir = 0;
    screenEl.classList.add("gaming"); document.documentElement.classList.add("pd-gaming");
    newVault(); SFX.start();
    try { crank.focus({ preventScroll: true }); } catch {}
    try { window.gtag && gtag("event", "game_start", { game: "safe" }); } catch {}
  }
  function finish() {
    const tot = clock + pen, nb = !best || tot < best;
    if (nb) { best = tot; store.set("pd-safe-best", best.toFixed(2)); }
    if (ui.last) { ui.last.hidden = false; ui.last.textContent = `${nb ? "★ New best" : "Last run"} · ${fmt(tot)} · ${miss} wrong`; }
    const run = { ms: Math.round(tot * 1000), wrong: miss, splits: splits.slice(), newBest: nb };
    try { window.gtag && gtag("event", "game_safe_done", { ms: run.ms, wrong: miss }); } catch {}
    quit(); LB.end(run);
  }
  function quit() {
    if (!playing) return;
    playing = false; phase = ""; V = null; keyDir = holdDir = 0; input = 0; closeAudio();
    screenEl.classList.remove("gaming"); document.documentElement.classList.remove("pd-gaming");
    hud(); try { rail.focus({ preventScroll: true }); } catch {}
  }

  /* ---------- update ---------- */
  function update(dt) {
    t += dt; pt += dt; shake = Math.max(0, shake - dt); stampT = Math.max(0, stampT - dt);
    const mv = input + (keyDir || holdDir) * 14 * dt; input = 0; crankPos += mv;
    if (Math.abs(mv) > 1e-4) { lastIn = 0; lastDir = mv > 0 ? 1 : -1; } else lastIn += dt;
    pos += mv;
    if (lastIn > .12) pos += (Math.round(pos) - pos) * Math.min(1, dt * 16); /* detent: settle on a number */
    const n = Math.round(pos);
    if (n !== lastN) {
      const a = Math.min(n, lastN), b = Math.max(n, lastN); let top = 0, gate = false;
      for (let q = a; q <= b; q++) { if (q === lastN) continue; const s = strength(((q % 100) + 100) % 100); if (s > top) top = s; if (s >= 1) gate = true; }
      wave[wave.length - 1] = Math.max(wave[wave.length - 1], top); level = top;
      if (playing) gate ? SFX.gate() : SFX.click(top);
      lastN = n;
    }
    const rest = strength(num(pos)); level += (rest - level) * Math.min(1, dt * (lastIn > .12 ? 10 : 3));
    wave.push(0); wave.shift();
    for (let i = 0; i < pins.length; i++) if (pins[i] > 0 && pins[i] < 1) pins[i] = Math.min(1, pins[i] + dt * 5);
    if (!playing || !V) return;
    if (phase !== "open" && phase !== "in") clock += dt;
    if (phase === "in") { if (pt >= .45) { phase = "seek"; pt = 0; } }
    else if (phase === "open") { openK = Math.min(1, pt / 1.5); if (pt >= 2.1) { vi++; if (vi >= VAULTS.length) { finish(); return; } newVault(); } }
    hud();
  }

  /* ---------- draw ---------- */
  const F = (s, w) => { ctx.font = `${w || 400} ${s}px "Silkscreen", "IBM Plex Mono", monospace`; };
  const B = (s) => { ctx.font = `900 ${s}px "Big Shoulders Display", Impact, sans-serif`; };
  function rivet(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = "#bdbdbd"; ctx.fill(); ctx.beginPath(); ctx.arc(x - r * .3, y - r * .3, r * .35, 0, 7); ctx.fillStyle = "#fff"; ctx.fill(); }
  function interior(cx, cy, R) {
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R - 6, 0, 7); ctx.clip(); ctx.fillStyle = "#0c0c0c"; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    ctx.fillStyle = "#3a3a3a"; ctx.fillRect(cx - R, cy + 18, R * 2, 6); ctx.fillRect(cx - R, cy - 40, R * 2, 5);
    for (let r = 0; r < 3; r++) for (let i = 0; i < 3 - r; i++) { const x = cx - 40 + i * 26 + r * 13, y = cy + 8 - r * 12; ctx.fillStyle = "#cfcfcf"; ctx.fillRect(x, y, 24, 10); ctx.fillStyle = "#fff"; ctx.fillRect(x + 2, y + 1, 20, 3); }
    ctx.fillStyle = "#fff"; ctx.fillRect(cx + 18, cy - 30, 40, 46); ctx.fillStyle = "#000"; B(16); ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("PDG", cx + 38, cy - 11); F(6); ctx.fillText("ARCHIVE " + String(vi + 1).padStart(2, "0"), cx + 38, cy + 6);
    ctx.fillStyle = `rgba(255,255,255,${.18 + .1 * Math.sin(t * 6)})`; ctx.beginPath(); ctx.arc(cx + 38, cy - 8, 40, 0, 7); ctx.fill();
    ctx.restore();
  }
  function door(cx, cy, R) {
    const hx = cx - R, e = openK < 1 ? openK * openK * (3 - 2 * openK) : 1;
    ctx.save(); ctx.translate(hx, 0); ctx.scale(1 - .82 * e, 1); ctx.translate(-hx, 0);
    ctx.fillStyle = "#000"; ctx.beginPath(); ctx.arc(cx + 5, cy + 6, R, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fillStyle = "#454545"; ctx.fill(); ctx.lineWidth = 7; ctx.strokeStyle = "#9a9a9a"; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, R - 14, 0, 7); ctx.lineWidth = 2; ctx.strokeStyle = "#262626"; ctx.stroke();
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6 + Math.PI / 12; rivet(cx + Math.cos(a) * (R - 7), cy + Math.sin(a) * (R - 7), 3); }
    /* handle: a spoked wheel that spins when the vault opens */
    const hy = cy + R * .72, hr = R * .17, ha = phase === "open" ? Math.min(1, pt / .5) * Math.PI * 1.5 : 0;
    ctx.save(); ctx.translate(cx, hy); ctx.rotate(ha); ctx.strokeStyle = "#cfcfcf"; ctx.lineWidth = 4;
    for (let i = 0; i < 3; i++) { ctx.rotate(Math.PI * 2 / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -hr); ctx.stroke(); rivet(0, -hr, 4); }
    ctx.beginPath(); ctx.arc(0, 0, 5, 0, 7); ctx.fillStyle = "#cfcfcf"; ctx.fill(); ctx.restore();
    /* the combination dial */
    const dr = R * .62, dy = cy - R * .08;
    ctx.beginPath(); ctx.arc(cx, dy, dr + 8, 0, 7); ctx.fillStyle = "#cfcfcf"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#000"; ctx.stroke();
    ctx.save(); ctx.translate(cx, dy); ctx.rotate(pos * Math.PI / 50);
    ctx.beginPath(); ctx.arc(0, 0, dr, 0, 7); ctx.fillStyle = "#111"; ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (let i = 0; i < 100; i++) {
      const a = -i * Math.PI / 50 - Math.PI / 2, l = i % 10 === 0 ? 10 : i % 5 === 0 ? 7 : 4; ctx.lineWidth = i % 10 === 0 ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * dr, Math.sin(a) * dr); ctx.lineTo(Math.cos(a) * (dr - l), Math.sin(a) * (dr - l)); ctx.stroke();
      if (i % 10 === 0) { ctx.save(); ctx.rotate(-i * Math.PI / 50); F(Math.max(7, dr * .13)); ctx.fillText(String(i), 0, -dr + 18); ctx.restore(); }
    }
    ctx.beginPath(); ctx.arc(0, 0, dr * .42, 0, 7); ctx.fillStyle = "#8a8a8a"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#cfcfcf"; ctx.stroke();
    for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8; ctx.strokeStyle = i % 2 ? "#4a4a4a" : "#bdbdbd"; ctx.beginPath(); ctx.moveTo(Math.cos(a) * dr * .24, Math.sin(a) * dr * .24); ctx.lineTo(Math.cos(a) * dr * .4, Math.sin(a) * dr * .4); ctx.stroke(); }
    ctx.beginPath(); ctx.arc(0, 0, dr * .2, 0, 7); ctx.fillStyle = "#cfcfcf"; ctx.fill();
    ctx.restore();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(cx, dy - dr - 2); ctx.lineTo(cx - 7, dy - dr - 13); ctx.lineTo(cx + 7, dy - dr - 13); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function meter(x, y, w, h) {
    ctx.fillStyle = "#000"; ctx.fillRect(x, y, w, h); ctx.strokeStyle = "#9a9a9a"; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h);
    ctx.textAlign = "left"; ctx.textBaseline = "top"; ctx.fillStyle = "#fff"; F(9);
    const col2 = P ? x + w * .52 : x, top2 = P ? y : y + h * .55, iw = P ? w * .48 - 10 : w - 12;
    /* LISTEN: the clicks as a trace, plus a five-bar meter */
    ctx.fillText("LISTEN", x + 6, y + 6);
    const wx = x + 6, wy = y + 20, ww = iw - 22, wh = P ? 60 : 58; ctx.fillStyle = "#000"; ctx.fillRect(wx, wy, ww, wh);
    const bw = ww / wave.length;
    for (let i = 0; i < wave.length; i++) { const v = wave[i]; if (v <= 0) continue; const hh = Math.max(1, v * (wh - 6)); ctx.fillStyle = v >= 1 ? "#fff" : "#cfcfcf"; ctx.fillRect(wx + i * bw, wy + wh / 2 - hh / 2, Math.max(1, bw - .5), hh); }
    ctx.fillStyle = "#3a3a3a"; ctx.fillRect(wx, wy + wh / 2, ww, 1);
    const bars = level >= .97 ? 5 : Math.min(4, Math.ceil(level * 5 - .25));
    for (let i = 0; i < 5; i++) { const by = wy + wh - (i + 1) * (wh / 5) + 1; ctx.fillStyle = i < bars ? (bars === 5 ? "#fff" : "#bdbdbd") : "#2a2a2a"; ctx.fillRect(wx + ww + 5, by, 12, wh / 5 - 3); }
    const gy = wy + wh + 6; F(9); ctx.fillStyle = bars === 5 ? "#fff" : "#5a5a5a";
    if (bars === 5) { ctx.fillRect(wx, gy - 2, iw, 14); ctx.fillStyle = "#000"; }
    ctx.fillText(bars === 5 ? "GATE > SET IT" : "GATE", wx + 3, gy);
    /* TURN: which way this wheel wants, and the tumbler pins */
    const tx = P ? col2 : x + 6, ty = top2 + (P ? 6 : 0); ctx.fillStyle = "#fff"; F(9); ctx.fillText("TURN", tx, ty);
    if (V && phase !== "open" && step < V.n) {
      const d = dirs[step], wrong = lastDir !== 0 && lastDir !== d && playing; ctx.fillStyle = "#fff"; B(26); ctx.fillText(d > 0 ? "▲ RIGHT" : "▼ LEFT", tx, ty + 11);
      if (wrong && (t * 4 | 0) % 2) { F(8); const ww2 = ctx.measureText("WRONG WAY").width + 6; ctx.fillStyle = "#fff"; ctx.fillRect(tx + iw - ww2, ty - 2, ww2, 12); ctx.fillStyle = "#000"; ctx.fillText("WRONG WAY", tx + iw - ww2 + 3, ty); }
    } else { ctx.fillStyle = "#5a5a5a"; B(26); ctx.fillText(phase === "open" ? "OPEN" : "-", tx, ty + 11); }
    const py = ty + 46; ctx.fillStyle = "#fff"; F(9); ctx.fillText("TUMBLERS", tx, py);
    const n = V ? V.n : 3, pw = Math.min(18, (iw - (n - 1) * 5) / n);
    for (let i = 0; i < n; i++) {
      const px = tx + i * (pw + 5), drop = pins[i] > 0 ? Math.min(1, pins[i]) : 0, ph = 26;
      ctx.fillStyle = "#2a2a2a"; ctx.fillRect(px, py + 12, pw, ph + 8);
      ctx.fillStyle = V && i < step ? "#fff" : V && i === step ? "#8a8a8a" : "#4a4a4a"; ctx.fillRect(px + 2, py + 14 + drop * 8, pw - 4, ph - 2);
      if (V && i === step && phase === "seek" && (t * 3 | 0) % 2) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.strokeRect(px - 1.5, py + 10.5, pw + 3, ph + 11); }
    }
  }
  function draw() {
    if (!W) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
    /* steel wall behind everything */
    ctx.fillStyle = "#1c1c1c"; ctx.fillRect(0, 0, W, H); ctx.strokeStyle = "#262626"; ctx.lineWidth = 2;
    for (let x = (OX % (70 * S)); x < W; x += 70 * S) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    const sh = shake > 0 ? (Math.random() - .5) * shake * 16 : 0; ctx.setTransform(S, 0, 0, S, OX + sh * S, OY);
    const cx = L.dx, cy = L.dy, R = L.R;
    ctx.fillStyle = "#2c2c2c"; ctx.fillRect(cx - R - 14, cy - R - 14, R * 2 + 28, R * 2 + 28); ctx.strokeStyle = "#5a5a5a"; ctx.lineWidth = 2; ctx.strokeRect(cx - R - 14, cy - R - 14, R * 2 + 28, R * 2 + 28);
    ctx.fillStyle = "#7a7a7a"; ctx.fillRect(cx - R - 12, cy - 60, 10, 30); ctx.fillRect(cx - R - 12, cy + 30, 10, 30);
    if (openK > 0) interior(cx, cy, R);
    door(cx, cy, R);
    const name = V ? `VAULT ${vi + 1} · ${V.name.toUpperCase()}` : "DIAL SAFE";
    ctx.fillStyle = "#fff"; ctx.fillRect(cx - 66, cy - R - 12, 132, 15); ctx.fillStyle = "#000"; F(9); ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(name, cx, cy - R - 4.5);
    if (stampT > 0 && stamp) {
      ctx.save(); ctx.translate(cx, cy - R * .08); ctx.rotate(-.16); const s = stamp === "SET" ? 28 : 34; B(s); ctx.textAlign = "center"; ctx.textBaseline = "middle";
      const w = ctx.measureText(stamp).width + 20, bad = stamp !== "SET"; ctx.globalAlpha = Math.min(1, stampT * 3);
      ctx.fillStyle = bad ? "#000" : "#fff"; ctx.fillRect(-w / 2, -s * .62, w, s * 1.24); ctx.lineWidth = 3; ctx.strokeStyle = bad ? "#fff" : "#000"; ctx.strokeRect(-w / 2 + 3, -s * .62 + 3, w - 6, s * 1.24 - 6);
      ctx.fillStyle = bad ? "#fff" : "#000"; ctx.fillText(stamp, 0, 1); ctx.restore();
    }
    if (phase === "open" && pt > .6) {
      ctx.save(); B(30); ctx.textAlign = "center"; ctx.textBaseline = "middle"; const s = vi + 1 >= VAULTS.length ? "CRACKED ALL" : "CRACKED", w = ctx.measureText(s).width + 20;
      ctx.translate(cx, cy + R + 2); ctx.fillStyle = "#fff"; ctx.fillRect(-w / 2, -17, w, 34); ctx.fillStyle = "#000"; ctx.fillText(s, 0, 1); ctx.restore();
    }
    meter(L.px, L.py, L.pw, L.ph);
    ctx.setTransform(1, 0, 0, 1, 0, 0); bitmap(W, H);
  }

  /* ---------- the crank: the section dial becomes the safe dial during a run ---------- */
  const crank = document.createElement("div");
  crank.className = "crank sf-crank"; crank.tabIndex = -1;
  crank.setAttribute("role", "slider"); crank.setAttribute("aria-label", "Safe dial. Drag or scroll up to turn right, down to turn left. Arrow keys work too.");
  crank.innerHTML = `<span class="crank-dir up"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2.5 10 8.5H2z" fill="currentColor"/></svg>Right</span>
    <div class="crank-ticks" aria-hidden="true">${Array.from({ length: 19 }, (_, i) => `<i${i % 3 === 0 ? ' class="major"' : ""}></i>`).join("")}</div>
    <span class="crank-notch" aria-hidden="true"></span>
    <span class="crank-dir down">Left<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 9.5 10 3.5H2z" fill="currentColor"/></svg></span>`;
  rail.appendChild(crank);
  const ticks = [...crank.querySelectorAll(".crank-ticks i")];
  function renderCrank() {
    const sp = 12, off = ((crankPos * 6) % (sp * 3) + sp * 3) % (sp * 3), mid = (ticks.length - 1) / 2;
    ticks.forEach((q, i) => { q.style.transform = `translateY(${((i - mid) * sp + off - sp * 1.5).toFixed(1)}px)`; });
    crank.classList.toggle("hold-up", holdDir > 0 || keyDir > 0); crank.classList.toggle("hold-down", holdDir < 0 || keyDir < 0);
  }
  let cdr = null;
  const stop = (e) => e.stopPropagation();
  crank.addEventListener("pointerdown", e => {
    stop(e); if (!playing) return; e.preventDefault();
    const r = crank.getBoundingClientRect(), fy = (e.clientY - r.top) / r.height;
    cdr = { y: e.clientY, moved: false }; crank.setPointerCapture(e.pointerId);
    holdDir = fy < .25 ? 1 : fy > .75 ? -1 : 0;
  });
  crank.addEventListener("pointermove", e => {
    stop(e); if (!cdr) return; const dy = e.clientY - cdr.y;
    if (!cdr.moved && Math.abs(dy) > 4) { cdr.moved = true; holdDir = 0; crank.classList.add("dragging"); }
    if (cdr.moved) { input -= dy * .16; cdr.y = e.clientY; }
  });
  const cEnd = (e) => { stop(e); cdr = null; holdDir = 0; crank.classList.remove("dragging"); };
  crank.addEventListener("pointerup", cEnd); crank.addEventListener("pointercancel", cEnd); crank.addEventListener("click", stop);

  /* spin the safe dial itself (phones): drag around its centre */
  let sd = null;
  const toLocal = (e) => { const r = cv.getBoundingClientRect(); return { x: ((e.clientX - r.left) * k - OX) / S, y: ((e.clientY - r.top) * k - OY) / S }; };
  const angAt = (e) => { const p = toLocal(e); return Math.atan2(p.y - (L.dy - L.R * .08), p.x - L.dx); };
  stage.addEventListener("pointerdown", e => { if (!playing || e.target.closest("button")) return; sd = { a: angAt(e) }; try { stage.setPointerCapture(e.pointerId); } catch {} });
  stage.addEventListener("pointermove", e => { if (!sd) return; const a = angAt(e); let d = a - sd.a; if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; input += d / (Math.PI * 2) * 100; sd.a = a; });
  const sEnd = () => { sd = null; }; stage.addEventListener("pointerup", sEnd); stage.addEventListener("pointercancel", sEnd);

  /* scroll anywhere turns the dial during a run: slow scrolls move one number, fast flicks speed up */
  let wv = 0, wt = 0;
  screenEl.addEventListener("wheel", e => {
    if (!playing) return;
    e.preventDefault(); e.stopPropagation();
    const d = (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : -e.deltaX) * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    const now = performance.now(), gap = now - wt; wt = now; wv = gap < 60 ? Math.min(4, wv + .35) : Math.max(1, wv * .5);
    input -= Math.max(-120, Math.min(120, d)) * .01 * wv;
  }, { capture: true, passive: false });
  const RK = ["ArrowUp", "ArrowRight", "w", "W", "d", "D"], LK = ["ArrowDown", "ArrowLeft", "s", "S", "a", "A"];
  window.addEventListener("keydown", e => {
    if (!playing) return;
    const r = RK.includes(e.key), l = LK.includes(e.key);
    if (r || l || e.key === "PageUp" || e.key === "PageDown") { e.preventDefault(); e.stopPropagation(); if (r || l) input += (r ? 1 : -1) * (e.shiftKey ? 5 : 1); }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); quit(); if (window.pdHub) window.pdHub.quitted("safe"); }
    if ((e.key === " " || e.code === "Space" || e.key === "Enter") && !e.repeat && !(e.target.closest && e.target.closest("button, input"))) { e.preventDefault(); e.stopPropagation(); setNum(); }
  }, true);
  if (ui.set) { ui.set.addEventListener("pointerdown", e => { e.preventDefault(); e.stopPropagation(); setNum(); ui.set.classList.add("down"); }); const up = () => ui.set.classList.remove("down"); ui.set.addEventListener("pointerup", up); ui.set.addEventListener("pointercancel", up); ui.set.addEventListener("pointerleave", up); ui.set.addEventListener("click", e => e.preventDefault()); ui.set.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); setNum(); } }); }
  if (ui.start) ui.start.addEventListener("click", start);
  { const qt = $("gQuitTop"); if (qt) qt.addEventListener("click", () => { if (playing) { quit(); if (window.pdHub) window.pdHub.quitted("safe"); } }); }

  /* ---------- sound: shares Ascent's mute button and setting ---------- */
  let ac = null, acT = 0;
  const muted = () => store.get("pd-ascent-mute", "0") === "1";
  function closeAudio() { const a = ac; ac = null; if (a) { try { a.close(); } catch {} } }
  function A() {
    if (muted()) return null;
    try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === "suspended") ac.resume(); } catch { return null; }
    clearTimeout(acT); acT = setTimeout(() => { if (!playing) closeAudio(); }, 4000); return ac;
  }
  function tone(f, d = .08, type = "square", gn = .05, slide = 0, at = 0) { const a = A(); if (!a) return; const o = a.createOscillator(), v = a.createGain(), n = a.currentTime + at; o.type = type; o.frequency.setValueAtTime(f, n); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, f + slide), n + d); v.gain.setValueAtTime(gn, n); v.gain.exponentialRampToValueAtTime(.0001, n + d); o.connect(v).connect(a.destination); o.start(n); o.stop(n + d + .02); }
  function hiss(d, gn, f, at = 0) { const a = A(); if (!a) return; const b = a.createBuffer(1, Math.max(1, a.sampleRate * d | 0), a.sampleRate), x = b.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1; const s = a.createBufferSource(), fl = a.createBiquadFilter(), v = a.createGain(), n = a.currentTime + at; s.buffer = b; fl.type = "bandpass"; fl.frequency.value = f; v.gain.setValueAtTime(gn, n); v.gain.exponentialRampToValueAtTime(.0001, n + d); s.connect(fl).connect(v).connect(a.destination); s.start(n); }
  let lastClick = 0;
  const SFX = {
    click: (s) => { const now = performance.now(); if (now - lastClick < 28) return; lastClick = now; hiss(.018, .03 + s * .32, 1800 + s * 2200); if (s > .3) tone(900 + s * 900, .02, "square", .006 + s * .02); },
    gate: () => { hiss(.05, .4, 700); tone(140, .09, "square", .08, -40); hiss(.03, .25, 2400, .045); },
    drop: () => { tone(330, .06, "square", .06); tone(165, .12, "triangle", .08, -60, .05); },
    wrong: () => { tone(170, .3, "sawtooth", .07, -80); hiss(.2, .12, 300); },
    open: () => { hiss(.4, .15, 500); [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, .09, "square", .04, 0, .35 + i * .07)); },
    start: () => { tone(523, .09); tone(784, .12, "square", .05, 0, .09); },
  };

  /* ---------- leaderboard: same Worker as Ascent, its own board ---------- */
  const LB = (() => {
    const API = "https://ascent-board.precisiondesign.workers.dev"; /* leaderboard/deployed.json */
    const sub = $("sfSubmit"), bd = $("sfBoard"), topBtn = $("sfTop"), side = $("gSideLb"), KEEP = 30;
    if (!sub || !bd) return { begin() {}, end() {}, load() {}, sideState() {} };
    const jget = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
    let note = "", ticket = null, data = null, loadedAt = 0, tab = "week", run = null;
    const mine = () => jget("pd-safe-runs", []);
    const pad = (n) => String(n).padStart(2, "0");
    const api = (path, body) => fetch(API + path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}).then(r => r.json().then(j => (j.status = r.status, j)));
    const beats = (a, b) => a.ms < b.ms || (a.ms === b.ms && a.wrong < b.wrong);
    function load(force) {
      if (!force && data && Date.now() - loadedAt < 60e3) return Promise.resolve(data);
      return api("/safe/board").then(j => { if (j.board) { data = j; loadedAt = Date.now(); if (topBtn) topBtn.hidden = false; sideState(); } return data; }).catch(() => data);
    }
    function paint() {
      const rows = (data && data.board[tab]) || [], me = new Set(mine().map(x => x.run)), tb = $("sfBdRows");
      tb.innerHTML = rows.length ? rows.map((r, i) => `<tr class="${me.has(r.run) ? "me" : ""}"><td>${pad(i + 1)}</td><td>${String(r.initials).replace(/[^A-Z0-9?]/g, "")}</td><td>${fmt((+r.ms || 0) / 1000)}</td><td>${pad(r.wrong | 0)}</td></tr>`).join("")
        : `<tr class="lb-empty"><td colspan="4">${data ? "No vaults cracked yet. Be the first." : "Board offline. Try again soon."}</td></tr>`;
      bd.querySelectorAll(".lb-tabs button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.b === tab)));
      $("sfBdFoot").textContent = tab === "week" ? (note || "Resets Mon 12:00 AM ET") : "Best run per player";
    }
    function openBoard(which, fresh) {
      if (which) tab = which; if (!fresh) note = ""; sub.hidden = true; bd.hidden = false; sideState(); paint(); if (!fresh) load(true).then(paint);
      try { window.gtag && gtag("event", "game_board_open", { game: "safe" }); } catch {}
      setTimeout(() => { try { $("sfBdClose").focus({ preventScroll: true }); } catch {} }, 50);
    }
    function closeBoard() { bd.hidden = true; sideState(); }
    function sideState() {
      if (!side || game !== "safe") return;
      const o = !bd.hidden; side.classList.toggle("ready", !!data); side.classList.toggle("open", o); side.setAttribute("aria-label", o ? "Back to the game" : "Show the leaderboard");
    }
    bd.querySelector(".lb-tabs").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; tab = b.dataset.b; tone(587, .05); paint(); });
    $("sfBdClose").addEventListener("click", closeBoard);
    if (side) side.addEventListener("click", () => { if (game !== "safe") return; tone(587, .05); if (bd.hidden) openBoard("week"); else closeBoard(); });
    if (topBtn) topBtn.addEventListener("click", () => openBoard("week"));
    /* initials entry */
    const ins = [...sub.querySelectorAll(".lb-ini input")], CH = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const ini = () => ins.map(i => i.value).join("").toUpperCase();
    const ready = () => { $("sfSbGo").disabled = !/^[A-Z0-9]{3}$/.test(ini()); };
    function stepL(q, d) { const v = ins[q].value.toUpperCase(), i = CH.indexOf(v); ins[q].value = CH[((i < 0 ? (d > 0 ? -1 : 0) : i) + d + CH.length) % CH.length]; tone(700 + q * 60, .03, "square", .03); ready(); }
    ins.forEach((inp, q) => {
      inp.addEventListener("input", () => { inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(-1); if (inp.value && ins[q + 1]) ins[q + 1].focus(); ready(); });
      inp.addEventListener("keydown", e => {
        e.stopPropagation();
        if (e.key === "Backspace" && !inp.value && ins[q - 1]) { ins[q - 1].focus(); ins[q - 1].value = ""; e.preventDefault(); ready(); }
        if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); stepL(q, e.key === "ArrowUp" ? -1 : 1); }
        if (e.key === "ArrowLeft" && ins[q - 1]) { e.preventDefault(); ins[q - 1].focus(); }
        if (e.key === "ArrowRight" && ins[q + 1]) { e.preventDefault(); ins[q + 1].focus(); }
        if (e.key === "Escape") { e.preventDefault(); sub.hidden = true; }
      });
      inp.addEventListener("focus", () => inp.select());
    });
    sub.querySelectorAll(".lb-ini button").forEach(b => b.addEventListener("click", () => stepL(ins.indexOf(b.parentNode.querySelector("input")), +b.dataset.d)));
    $("sfSbSkip").addEventListener("click", () => { sub.hidden = true; });
    $("sfSbForm").addEventListener("submit", e => {
      e.preventDefault(); if (!run || $("sfSbGo").disabled) return;
      const go = $("sfSbGo"), st = $("sfSbSt"); go.disabled = true; st.textContent = "Sending…";
      jset("pd-ascent-initials", ini());
      api("/safe/score", { ticket: run.ticket, initials: ini(), ms: run.ms, wrong: run.wrong, splits: run.splits }).then(j => {
        if (j.ok) {
          const list = mine().filter(x => x.run !== run.ticket.run); list.unshift({ run: run.ticket.run, week: j.week, ms: run.ms }); jset("pd-safe-runs", list.slice(0, KEEP));
          data = j; loadedAt = Date.now(); if (topBtn) topBtn.hidden = false; run = null;
          [523, 659, 784, 1047].forEach((f, i) => tone(f, .09, "square", .04, 0, i * .08));
          try { window.gtag && gtag("event", "game_score_submit", { game: "safe", rank: j.weekRank }); } catch {}
          note = j.weekRank <= 10 ? `You're #${j.weekRank} this week · Resets Mon 12:00 AM ET` : `You're #${j.weekRank} this week · Top 10 next time`;
          openBoard("week", true);
        } else {
          go.disabled = false;
          st.textContent = { slow_down: "Too many tries. Wait a minute.", already_sent: "Already on the board.", too_fast: "That run couldn't be checked.", clock: "That run couldn't be checked.", bad_trail: "That run couldn't be checked.", ticket_expired: "Run too old to submit." }[j.error] || "Couldn't send. Try again.";
          if (j.error === "already_sent") go.disabled = true;
        }
      }).catch(() => { go.disabled = false; st.textContent = "Board offline. Try again."; });
    });
    return {
      load() { load(); }, sideState,
      begin() { ticket = null; sub.hidden = bd.hidden = true; sideState(); api("/run", {}).then(j => { if (j.sig) ticket = j; }).catch(() => {}); },
      end(r) {
        if (!ticket || r.splits.length !== VAULTS.length) return;
        const wk = (data && data.board.week) || [], rank = wk.filter(x => beats(x, r)).length + 1;
        const topTen = !data || wk.length < 10 || beats(r, wk[wk.length - 1]);
        if (!r.newBest && !topTen) return;
        run = { ticket, ms: r.ms, wrong: r.wrong, splits: r.splits }; ticket = null;
        $("sfSbK").textContent = r.newBest ? "New best" : "Top 10 run";
        $("sfSbH").textContent = fmt(r.ms / 1000);
        $("sfSbSub").textContent = `All five vaults · ${r.wrong} wrong set${r.wrong === 1 ? "" : "s"}`;
        $("sfSbRank").textContent = data ? (rank <= 10 ? `#${rank} this week` : "") : "";
        $("sfSbSt").textContent = "";
        const saved = String(jget("pd-ascent-initials", "")); ins.forEach((inp, q) => { inp.value = saved[q] || ""; }); ready();
        bd.hidden = true; sideState(); sub.hidden = false;
        setTimeout(() => { try { (saved.length === 3 ? $("sfSbGo") : ins[Math.min(saved.length, 2)]).focus({ preventScroll: true }); } catch {} }, 60);
      },
    };
  })();
  const sideState = () => LB.sideState();

  /* ---------- loop ---------- */
  let raf = 0, last = 0;
  function frame(ts) {
    raf = 0; if (!active || document.hidden) return;
    const now = ts / 1000, dt = Math.min(.05, last ? now - last : .016); last = now;
    update(dt); draw(); renderCrank();
    raf = requestAnimationFrame(frame);
  }
  function setActive() {
    const on = screenEl.classList.contains("sec-play") && game === "safe";
    if (on === active) return; active = on;
    if (on) { resize(); hud(); LB.load(); last = 0; if (!raf) raf = requestAnimationFrame(frame); }
    else if (playing) quit();
  }
  new MutationObserver(setActive).observe(screenEl, { attributes: true, attributeFilter: ["class"] });
  new ResizeObserver(() => { if (active) resize(); }).observe(stage);
  document.addEventListener("visibilitychange", () => { if (document.hidden) closeAudio(); else if (active && !raf) { last = 0; raf = requestAnimationFrame(frame); } });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (active) resize(); });
  choose(game, true); hud();
  window.pdSafe = { start, quit, setNum, choose, turn: (v) => { input += v; }, get state() { return { playing, phase, pos, num: num(pos), vi, step, combo, dirs, decoys, clock, pen, level, lastDir, splits }; } };
})();
