/* ---------- PLAY: the game hub ----------
   Play opens on a game library laid out like a cloud-gaming home screen: a big hero for the picked game and a row of
   game tiles to scroll through. Picking a game:
   - Ascent and Dial Safe are built into the site (game.js, safe.js); the hub hands over with pdSafe.choose().
   - Press Run, Stack Shop and Night Drive are standalone pages (v2/games/*.html, built from v2/src/games by build-v2.js).
     The hub fetches one, runs it in an iframe (srcdoc, same origin) and wires it to the site: the section dial becomes
     the game's dial (turns arrive in the game as wheel events, holds as arrow keys), Quit and Sound under the side nav
     act on the game, and the game's posters come from the site (window.PD_POSTERS).
   .screen classes: g-hub (library open), g-alt (Ascent paused), g-ext (an iframe game is open). */
(function () {
  const screenEl = document.getElementById("screen"), rail = document.getElementById("rail");
  const panel = document.querySelector('[data-panel="play"]');
  if (!screenEl || !rail || !panel) return;
  const g = panel.querySelector(".g"), hub = document.getElementById("hub"), gx = document.getElementById("gx"), back = document.getElementById("hubBack");
  if (!g || !hub || !gx) return;
  screenEl.appendChild(back); /* the header layer covers the panel, so the button lives on the screen itself */
  const $ = (id) => document.getElementById(id);
  const BASE = window.PD_BASE || "";
  const store = { get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  const fmtT = (s) => { s = +s; if (!s) return "--"; const m = Math.floor(s / 60), r = s - m * 60; return m + ":" + (r < 10 ? "0" : "") + r.toFixed(1); };
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const GAMES = [
    { id: "ascent", a: "Precision", b: "Ascent", tag: "Platformer", len: "Endless tower", d: "Turn the dial to climb a spiral tower. Grab posters for power-ups, and fight the monsters past floor 10.", best: () => { const v = +store.get("pd-ascent-best", 0); return v ? "Floor " + String(v).padStart(2, "0") : ""; }, board: true },
    { id: "press", a: "Press", b: "Run", tag: "Arcade", len: "Screen printing", d: "Orders keep coming in. Slide each screen to its spot on the rotary press and pull the print before the ticket runs late.", best: () => +store.get("pd-press-best", 0) || "", isNew: true, ext: true },
    { id: "stack", a: "Stack", b: "Shop", tag: "Arcade", len: "Packing room", d: "Fresh off the press. Swing each boxed order over the pallet and drop it on the stack. The higher it gets, the more it sways.", best: () => +store.get("pd-stack-best", 0) || "", isNew: true, ext: true },
    { id: "safe", a: "Dial", b: "Safe", tag: "Puzzle", len: "Five vaults", d: "Listen for the clicks and crack five vaults against the clock. A wrong number costs you five seconds.", best: () => { const v = +store.get("pd-safe-best", 0); return v ? fmtT(v) : ""; }, isNew: true, board: true },
    { id: "drive", a: "Night", b: "Drive", tag: "Racing", len: "Endless highway", d: "Steer down the highway at night. Dodge traffic, lean into the bends, grab fuel and pass close for bonus points.", best: () => +store.get("pd-drive-best", 0) || "", isNew: true, ext: true }
  ];
  const cover = (id) => BASE + "games/covers/" + id + ".png";
  let focus = Math.max(0, GAMES.findIndex(x => x.id === store.get("pd-play-last", "ascent")));
  let open = null; /* id of the game on screen, null = library */

  /* ---------- library ---------- */
  const tiles = $("hubTiles");
  tiles.innerHTML = GAMES.map((x, i) => `<button class="hub-tile" type="button" role="option" data-i="${i}" aria-selected="false"><span class="hub-cv"><img alt="" loading="lazy" decoding="async" src="${esc(cover(x.id))}">${x.isNew ? '<em class="hub-new">New</em>' : ""}</span><span class="hub-tn">${esc(x.a)} ${esc(x.b)}</span><span class="hub-tt">${esc(x.tag)}</span></button>`).join("");
  const tileEls = [...tiles.children];
  $("hubCount").textContent = GAMES.length + " games";
  function paint(i, scroll) {
    focus = (i + GAMES.length) % GAMES.length; const x = GAMES[focus];
    tileEls.forEach((t, k) => t.setAttribute("aria-selected", String(k === focus)));
    const art = $("hubArt"); if (art.dataset.id !== x.id) { art.dataset.id = x.id; art.src = cover(x.id); art.classList.remove("in"); void art.offsetWidth; art.classList.add("in"); }
    $("hubA").textContent = x.a; $("hubB").textContent = x.b;
    $("hubD").textContent = x.d;
    const b = x.best();
    $("hubM").innerHTML = `<span>${esc(x.tag)}</span><span>${esc(x.len)}</span><span>One dial</span>${b ? `<span>Your best <b>${esc(b)}</b></span>` : ""}${x.isNew ? "<span class=\"n\">New</span>" : ""}`;
    $("hubGo").setAttribute("aria-label", "Play " + x.a + " " + x.b);
    const jn = $("jogNum"); if (jn && screenEl.classList.contains("g-hub")) { jn.textContent = String(focus + 1).padStart(2, "0"); const j = $("jog"); if (j) { j.setAttribute("aria-valuemax", GAMES.length); j.setAttribute("aria-valuenow", focus + 1); } }
    if (scroll) { const t = tileEls[focus]; tiles.scrollTo({ left: t.offsetLeft - tiles.clientWidth / 2 + t.offsetWidth / 2, behavior: "smooth" }); }
  }
  tiles.addEventListener("click", e => { const t = e.target.closest(".hub-tile"); if (!t) return; const i = +t.dataset.i; if (i === focus && e.detail) launch(GAMES[i].id); else { paint(i, true); tick(); } });
  tiles.addEventListener("dblclick", e => { const t = e.target.closest(".hub-tile"); if (t) launch(GAMES[+t.dataset.i].id); });
  tiles.addEventListener("keydown", e => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (d) { e.preventDefault(); e.stopPropagation(); paint(focus + d, true); tileEls[focus].focus({ preventScroll: true }); tick(); }
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); launch(GAMES[focus].id); }
  });
  /* a mouse wheel over the row scrolls it sideways (the section dial keeps working everywhere else) */
  tiles.addEventListener("wheel", e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && tiles.scrollWidth > tiles.clientWidth + 2) { e.preventDefault(); tiles.scrollLeft += e.deltaY; } }, { passive: false });
  $("hubPrev").addEventListener("click", () => { paint(focus - 1, true); tick(); });
  $("hubNext").addEventListener("click", () => { paint(focus + 1, true); tick(); });
  $("hubGo").addEventListener("click", () => launch(GAMES[focus].id));

  /* ---------- switching ---------- */
  function setScreen(id) {
    screenEl.classList.toggle("g-hub", !id);
    screenEl.classList.toggle("g-ext", !!id && !!GAMES.find(x => x.id === id && x.ext));
  }
  function showHub() {
    closeExt();
    if (window.pdSafe) window.pdSafe.choose("hub", true);
    open = null; setScreen(null); paint(focus, true);
  }
  function launch(id) {
    const x = GAMES.find(q => q.id === id); if (!x) return;
    store.set("pd-play-last", id); tone(660, .06);
    try { window.gtag && gtag("event", "game_open", { game: id }); } catch {}
    open = id;
    if (x.ext) { if (window.pdSafe) window.pdSafe.choose("hub", true); setScreen(id); crank.querySelector(".u").textContent = id === "drive" ? "Left" : "Right"; crank.querySelector(".dn").textContent = id === "drive" ? "Right" : "Left"; openExt(id); }
    else { setScreen(id); if (window.pdSafe) window.pdSafe.choose(id, true); }
  }
  back.addEventListener("click", () => { tone(520, .05); showHub(); });

  /* ---------- iframe games ---------- */
  let inset = { l: 34, r: 140, t: 96, b: 46 };
  function pushInset() { if (!fwin || !fdoc) return; try { fwin.PD_INSET = inset; const ds = fdoc.documentElement.style; ds.setProperty("--il", inset.l + "px"); ds.setProperty("--ir", inset.r + "px"); ds.setProperty("--it", inset.t + "px"); fwin.dispatchEvent(new fwin.Event("resize")); } catch {} }
  let fr = null, fdoc = null, fwin = null, playing = false, mo = null, loadId = 0;
  const pages = {};
  function openExt(id) {
    closeExt();
    const my = ++loadId, st = $("gxSt"); st.hidden = false; st.textContent = "Loading…";
    (pages[id] ? Promise.resolve(pages[id]) : fetch(BASE + "games/" + id + ".html").then(r => { if (!r.ok) throw new Error(r.status); return r.text(); }).then(t => (pages[id] = t)))
      .then(html => {
        if (my !== loadId || open !== id) return;
        fr = document.createElement("iframe"); fr.title = GAMES.find(x => x.id === id).a + " " + GAMES.find(x => x.id === id).b; fr.setAttribute("allow", "autoplay");
        fr.addEventListener("load", () => {
          if (my !== loadId) return;
          try { fwin = fr.contentWindow; fdoc = fr.contentDocument; } catch { fwin = fdoc = null; }
          st.hidden = true; pushInset(); watch();
          try { fwin.addEventListener("keydown", e => { if (e.key === "Escape" && !playing) { e.preventDefault(); showHub(); } }); } catch {}
          try { fr.focus(); } catch {}
        });
        fr.srcdoc = html; gx.appendChild(fr);
      })
      .catch(() => { if (my === loadId) st.textContent = "Couldn't load the game. Check your connection and try again."; });
  }
  function closeExt() {
    loadId++; if (mo) { mo.disconnect(); mo = null; }
    if (fr) { try { fr.srcdoc = ""; } catch {} fr.remove(); }
    fr = fdoc = fwin = null; setPlaying(false);
  }
  /* the game's .g gets .playing during a run: mirror that onto the site so Quit/Sound show and the dial becomes the crank */
  function watch() {
    const gg = fdoc && fdoc.getElementById("g"); if (!gg) return;
    const sync = () => setPlaying(gg.classList.contains("playing"));
    mo = new MutationObserver(sync); mo.observe(gg, { attributes: true, attributeFilter: ["class"] }); sync();
  }
  function setPlaying(on) {
    if (on === playing) return; playing = on;
    screenEl.classList.toggle("gaming", on); document.documentElement.classList.toggle("pd-gaming", on);
    if (!on) holdKey(0);
  }
  /* turns of the section dial arrive in the game as wheel events (each game already scrolls its dial with the wheel) */
  function send(dy) { if (!fwin || !playing) return; try { fwin.dispatchEvent(new fwin.WheelEvent("wheel", { deltaY: dy, deltaMode: 0, cancelable: true })); } catch {} }
  let held = null;
  function holdKey(dir) {
    const k = dir ? (open === "drive" ? (dir > 0 ? "ArrowLeft" : "ArrowRight") : (dir > 0 ? "ArrowUp" : "ArrowDown")) : null;
    if (held === k) return;
    try { if (held && fwin) fwin.dispatchEvent(new fwin.KeyboardEvent("keyup", { key: held, bubbles: true })); } catch {}
    held = k;
    try { if (k && fwin) fwin.dispatchEvent(new fwin.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); } catch {}
    crank.classList.toggle("hold-up", dir > 0); crank.classList.toggle("hold-down", dir < 0);
  }

  /* ---------- the crank: the section dial turns the game's dial ---------- */
  const crank = document.createElement("div");
  crank.className = "crank gx-crank"; crank.tabIndex = -1;
  crank.setAttribute("role", "slider"); crank.setAttribute("aria-label", "Game dial. Drag or scroll. Hold the top or bottom to keep turning.");
  crank.innerHTML = `<span class="crank-dir up"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2.5 10 8.5H2z" fill="currentColor"/></svg><b class="u">Right</b></span>
    <div class="crank-ticks" aria-hidden="true">${Array.from({ length: 19 }, (_, i) => `<i${i % 3 === 0 ? ' class="major"' : ""}></i>`).join("")}</div>
    <span class="crank-notch" aria-hidden="true"></span>
    <span class="crank-dir down"><b class="dn">Left</b><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 9.5 10 3.5H2z" fill="currentColor"/></svg></span>`;
  rail.appendChild(crank);
  const ticks = [...crank.querySelectorAll(".crank-ticks i")];
  let crankPos = 0;
  function renderCrank() { const sp = 12, off = ((crankPos * .5) % (sp * 3) + sp * 3) % (sp * 3), mid = (ticks.length - 1) / 2; ticks.forEach((t, i) => t.style.transform = `translateY(${((i - mid) * sp - off).toFixed(1)}px)`); }
  renderCrank();
  const stop = (e) => { e.stopPropagation(); };
  let cdr = null;
  crank.addEventListener("pointerdown", e => {
    stop(e); if (!playing) return; e.preventDefault();
    const r = crank.getBoundingClientRect(), fy = (e.clientY - r.top) / r.height;
    cdr = { y: e.clientY, moved: false }; crank.setPointerCapture(e.pointerId);
    holdKey(fy < .25 ? 1 : fy > .75 ? -1 : 0);
  });
  crank.addEventListener("pointermove", e => {
    stop(e); if (!cdr) return; const dy = e.clientY - cdr.y;
    if (!cdr.moved && Math.abs(dy) > 4) { cdr.moved = true; holdKey(0); crank.classList.add("dragging"); }
    if (cdr.moved) { send(dy * 4.5); crankPos += dy; renderCrank(); cdr.y = e.clientY; }
  });
  const cEnd = (e) => { stop(e); cdr = null; holdKey(0); crank.classList.remove("dragging"); };
  crank.addEventListener("pointerup", cEnd); crank.addEventListener("pointercancel", cEnd); crank.addEventListener("click", stop);
  /* during a run, scrolling anywhere on the site (outside the game) turns the game's dial instead of changing sections */
  screenEl.addEventListener("wheel", e => {
    if (!playing || !screenEl.classList.contains("g-ext")) return;
    e.preventDefault(); e.stopPropagation();
    const d = (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : -e.deltaX) * (e.deltaMode === 1 ? 16 : 1);
    send(d); crankPos += d * .2; renderCrank();
  }, { capture: true, passive: false });
  /* site keys (when focus is outside the game) go to the game */
  window.addEventListener("keydown", e => {
    if (!fwin || !screenEl.classList.contains("g-ext") || !screenEl.classList.contains("sec-play")) return;
    if (e.target && e.target.closest && e.target.closest("input, textarea")) return;
    if (!playing && e.key === "Escape") { e.preventDefault(); showHub(); return; }
    if (!playing) return;
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " ", "Enter", "Escape", "x", "X"].includes(e.key)) {
      e.preventDefault(); e.stopPropagation();
      try { fr.focus(); fwin.dispatchEvent(new fwin.KeyboardEvent("keydown", { key: e.key, code: e.code, bubbles: true, cancelable: true })); } catch {}
    }
  }, true);
  window.addEventListener("keyup", e => { if (!fwin || !playing) return; if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) { try { fwin.dispatchEvent(new fwin.KeyboardEvent("keyup", { key: e.key, bubbles: true })); } catch {} } }, true);
  /* Quit and Sound under the side nav */
  { const qt = $("gQuitTop"); if (qt) qt.addEventListener("click", () => { if (playing && fdoc) { const q = fdoc.getElementById("quit"); if (q) q.click(); } }); }
  { const mb = $("gMute"); if (mb) mb.addEventListener("click", () => { if (fdoc && screenEl.classList.contains("g-ext")) { const m = fdoc.getElementById("mute"); if (m) m.click(); } }); }

  /* ---------- sound ---------- */
  let ac = null;
  function tone(f, d) {
    if (store.get("pd-ascent-mute", "0") === "1") return;
    try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === "suspended") ac.resume(); const o = ac.createOscillator(), v = ac.createGain(), n = ac.currentTime; o.type = "square"; o.frequency.value = f; v.gain.setValueAtTime(.035, n); v.gain.exponentialRampToValueAtTime(.0001, n + d); o.connect(v).connect(ac.destination); o.start(n); o.stop(n + d + .02); } catch {}
  }
  function tick() { tone(880, .025); }
  document.addEventListener("visibilitychange", () => { if (document.hidden && ac) { try { ac.close(); } catch {} ac = null; } });

  /* ---------- layout: keep the library and iframe games clear of the site header ---------- */
  function layout() {
    const top = screenEl.querySelector(".top"); if (!top) return;
    const gr = g.getBoundingClientRect(), tr = top.getBoundingClientRect(); if (gr.height < 50) return;
    g.style.setProperty("--ht", Math.max(56, Math.round(tr.bottom - gr.top + 20)) + "px");
    /* the back button sits on the screen (above the header layer), level with the section label, at the game area's right edge */
    const sr = screenEl.getBoundingClientRect(), pr = parseFloat(getComputedStyle(g).paddingRight) || 0;
    back.style.top = Math.max(8, Math.round(tr.top - sr.top + (tr.height - 30) / 2)) + "px";
    back.style.right = Math.round(sr.right - gr.right + pr) + "px";
    /* iframe games fill the whole screen like Ascent; they keep their scene and controls inside this safe area */
    const pl = parseFloat(getComputedStyle(g).paddingLeft) || 0, ht = Math.max(56, Math.round(tr.bottom - gr.top + 20));
    inset = { l: Math.round(pl), r: Math.round(pr), t: ht, b: 46 }; pushInset();
  }
  new ResizeObserver(layout).observe(g);
  /* ---------- the library is the front door of Play ---------- */
  let inPlay = false;
  function sync() {
    const on = screenEl.classList.contains("sec-play");
    if (on === inPlay) return; inPlay = on;
    if (on) { layout(); if (!open) showHub(); }
    else if (open && GAMES.find(x => x.id === open && x.ext)) showHub();
  }
  new MutationObserver(sync).observe(screenEl, { attributes: true, attributeFilter: ["class"] });
  showHub(); sync();
  /* the site's item dial (and its up/down buttons, swipes) steps through the games while the library is open */
  window.pdHubJog = (d) => { if (!screenEl.classList.contains("g-hub")) return false; paint(focus + d, true); tick(); return true; };
  window.pdHub = { get inset() { return inset; }, showHub, launch, get open() { return open; }, get playing() { return playing; }, get frame() { return fr; }, send, holdKey };
})();
