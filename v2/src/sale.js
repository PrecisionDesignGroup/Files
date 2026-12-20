/* ---------- Holiday sale (temporary): three gifts under the tree, one per offer. Open one to see the offer and claim it ----------
   Shows until SALE_END (ET); after that the dial button and panel remove themselves (boot code in index.html), so nothing needs undoing.
   ?sale=1 forces it on for previews. Opened gifts are remembered (localStorage "pd-xmas-open"); each offer gets a code that the
   claim form (live.js pdOpenSaleClaim) sends to the studio's Webflow inbox. The jog dial moves between gifts.
   The Black Friday coin drop that used this slot is kept in sale-bf.js (not built). */
(function () {
  const panel = document.querySelector('[data-panel="sale"]'); if (!panel) return;
  const SALE_END = new Date("2027-01-02T00:00:00-05:00").getTime(); /* runs through New Year's Day */
  const force = /[?&]sale=1/.test(location.search);
  if (Date.now() > SALE_END && !force) return; /* the boot code already removed the section */

  const OFFERS = {
    web: { big: "30%", unit: "off", sub: "any new website", short: "30% off a website", type: "Website", pre: "XMWEB" },
    gfx: { big: "50%", unit: "off the 2nd", sub: "Buy one graphic, get the second half off", short: "Buy one graphic, get the 2nd half off", type: "Graphics", pre: "XMGFX" },
    all: { big: "25%", unit: "off", sub: "every other new project: logos, branding, collections and more", short: "25% off any other project", type: "", pre: "XM25" },
  };
  const $ = s => panel.querySelector(s);
  const gifts = [...panel.querySelectorAll(".xm-gift")], openBtn = $("#saleOpen"), msg = $("#saleMsg"), res = $("#saleRes");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  let store = {}; try { store = JSON.parse(localStorage.getItem("pd-xmas-open") || "{}") || {}; } catch (_) {}
  const save = () => { try { localStorage.setItem("pd-xmas-open", JSON.stringify(store)); } catch (_) {} };
  function code(pre) { const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let c = ""; for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)]; return `${pre}-${c}`; }

  /* sound: little bell chimes, made only after a tap */
  let ac = null, acT = 0;
  function tone(f, d, type = "sine", v = .05, delay = 0) {
    try { if (!ac) { if (navigator.audioSession) navigator.audioSession.type = "ambient"; ac = new (window.AudioContext || window.webkitAudioContext)(); }
      clearTimeout(acT); acT = setTimeout(() => { try { ac && ac.close(); } catch (_) {} ac = null; }, 2500);
      const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d + .02);
    } catch (_) {}
  }
  const bells = () => [1319, 1568, 1976, 2637].forEach((f, k) => { tone(f, .5, "sine", .045, k * .09); tone(f * 2.01, .25, "sine", .012, k * .09); });

  /* which gift is picked (dial, arrows, hover) */
  let sel = 0;
  function pick(i, sound) {
    sel = (i + gifts.length) % gifts.length;
    gifts.forEach((g, k) => { g.classList.toggle("sel", k === sel); g.setAttribute("aria-pressed", k === sel ? "true" : "false"); });
    const k = gifts[sel].dataset.k;
    openBtn.textContent = store[k] ? "See my offer →" : "Open this gift ↓";
    if (sound) tone(880 + sel * 120, .05, "triangle", .03);
  }
  function label(g) { const k = g.dataset.k, o = OFFERS[k]; g.querySelector(".xm-off").textContent = store[k] ? o.short : "Open me"; g.classList.toggle("open", !!store[k]); }

  let busy = false;
  function open(i) {
    if (busy) return; pick(i);
    const g = gifts[sel], k = g.dataset.k, fresh = !store[k];
    if (fresh) { store[k] = { code: code(OFFERS[k].pre), t: Date.now() }; save(); try { window.pdEv && pdEv("sale_open", { offer: k }); } catch (_) {} }
    label(g); pick(sel);
    if (fresh) { busy = true; g.classList.add("pop"); bells(); try { navigator.vibrate && navigator.vibrate([20, 30, 40]); } catch (_) {}
      setTimeout(() => { g.classList.remove("pop"); busy = false; show(k, true); }, reduced ? 50 : 650); }
    else { tone(1319, .25); show(k, false); }
  }
  function show(k, fresh) {
    const o = OFFERS[k], s = store[k];
    res.hidden = false; res.classList.toggle("fresh", !!fresh); panel.classList.add("xm-shown");
    res.innerHTML = `<button class="xm-x" type="button" data-back aria-label="Back to the gifts">×</button>
      <p class="sl-k">${fresh ? "You unwrapped" : "Your gift"}</p><p class="sl-big"><span>${o.big}</span><span>${o.unit}</span></p><p class="sl-sub">${o.sub}</p>
      <p class="sl-code"><i>Your code</i><b>${s.code}</b></p><button class="sl-go" type="button" data-claim>Claim it →</button>
      <button class="xm-more" type="button" data-back>See the other gifts</button>`;
    res.querySelector("[data-claim]").addEventListener("click", () => window.pdOpenSaleClaim && pdOpenSaleClaim({ key: k, short: o.short, type: o.type, code: s.code }));
    res.querySelectorAll("[data-back]").forEach(b => b.addEventListener("click", back));
    try { window.pdEv && pdEv("sale_view_offer", { offer: k }); } catch (_) {}
  }
  function back() { res.hidden = true; panel.classList.remove("xm-shown"); gifts[sel].focus({ preventScroll: true }); }

  gifts.forEach((g, i) => { label(g);
    g.addEventListener("click", () => open(i));
    g.addEventListener("pointerenter", ev => { if (ev.pointerType === "mouse" && i !== sel) pick(i, false); });
  });
  openBtn.addEventListener("click", () => open(sel));
  panel.addEventListener("keydown", ev => { if (!res.hidden) { if (ev.key === "Escape") back(); return; }
    if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") { ev.preventDefault(); pick(sel + (ev.key === "ArrowLeft" ? -1 : 1), true); gifts[sel].focus({ preventScroll: true }); } });
  window.pdSaleJog = d => { if (!res.hidden || busy) return false; pick(sel + (d > 0 ? 1 : -1), true); return true; };
  pick(0);

  /* snow: a few soft flakes behind everything (paused while the section is hidden, still for reduced motion) */
  const sv = $(".xm-snow"), sx = sv.getContext("2d"); let flakes = [], W = 0, H = 0, raf = 0, last = 0;
  function size() { const r = panel.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1); W = r.width; H = r.height; if (!W || !H) return;
    sv.width = Math.round(W * dpr); sv.height = Math.round(H * dpr); sx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(90, W * H / 14000)); while (flakes.length < n) flakes.push({ x: Math.random() * W, y: Math.random() * H, r: .8 + Math.random() * 2.2, s: 12 + Math.random() * 28, w: Math.random() * 6 }); flakes.length = n; draw(0); }
  function draw(dt) {
    sx.clearRect(0, 0, W, H); sx.fillStyle = getComputedStyle(panel).getPropertyValue("--ink").trim() || "#111"; sx.globalAlpha = .13;
    for (const f of flakes) { f.y += f.s * dt; f.w += dt * .8; const x = f.x + Math.sin(f.w) * 10; if (f.y > H + 4) { f.y = -4; f.x = Math.random() * W; }
      sx.beginPath(); sx.arc(x, f.y, f.r, 0, 7); sx.fill(); }
    sx.globalAlpha = 1;
  }
  function loop(now) { const dt = Math.min(.05, (now - (last || now)) / 1000); last = now; draw(dt); raf = panel.hidden ? 0 : requestAnimationFrame(loop); }
  function run() { if (!raf && !panel.hidden && !reduced) { last = 0; raf = requestAnimationFrame(loop); } }
  new ResizeObserver(size).observe(panel);
  new MutationObserver(() => { if (!panel.hidden) { size(); run(); } }).observe(panel, { attributes: true, attributeFilter: ["hidden"] });

  /* countdown */
  const cd = $("#saleCd");
  function tick() { const l = Math.max(0, SALE_END - Date.now()), d = Math.floor(l / 864e5), h = Math.floor(l / 36e5) % 24, m = Math.floor(l / 6e4) % 60; cd.innerHTML = l ? `Ends in <b>${d}d ${h}h ${m}m</b>` : "Sale ended"; }
  tick(); setInterval(tick, 30000);
  size(); run();
})();
