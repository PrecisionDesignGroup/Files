/* ---------- Holiday sale (temporary): three Nothing-style dot-matrix offer modules. Pick one to get a code and claim it ----------
   Shows until SALE_END (ET); after that the dial button and panel remove themselves (boot code in index.html), so nothing needs undoing.
   ?sale=1 forces it on for previews. Opened gifts are remembered (localStorage "pd-xmas-open"); each offer gets a code that the
   claim form (live.js pdOpenSaleClaim) sends to the studio's Webflow inbox. The jog dial moves between offers.
   The Black Friday coin drop that used this slot is kept in sale-bf.js (not built). */
(function () {
  const panel = document.querySelector('[data-panel="sale"]'); if (!panel) return;
  const SALE_END = new Date("2027-01-02T00:00:00-05:00").getTime(); /* runs through New Year's Day */
  const force = /[?&]sale=1/.test(location.search);
  if (Date.now() > SALE_END && !force) return; /* the boot code already removed the section */

  const OFFERS = {
    web: { big: "30%", unit: "off", sub: "Any new website", short: "30% off a website", type: "Website", pre: "XMWEB" },
    gfx: { big: "50%", unit: "off the 2nd", sub: "Buy one graphic, get the second half off", short: "Buy one graphic, get the 2nd half off", type: "Graphics", pre: "XMGFX" },
    all: { big: "25%", unit: "off", sub: "Logos, branding, collections and more", short: "25% off any other project", type: "", pre: "XM25" },
  };
  const $ = s => panel.querySelector(s);
  const gifts = [...panel.querySelectorAll(".nd-mod")], openBtn = $("#saleOpen"), msg = $("#saleMsg"), res = $("#saleRes");
  
  let store = {}; try { store = JSON.parse(localStorage.getItem("pd-xmas-open") || "{}") || {}; } catch (_) {}
  const save = () => { try { localStorage.setItem("pd-xmas-open", JSON.stringify(store)); } catch (_) {} };
  function code(pre) { const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let c = ""; for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)]; return `${pre}-${c}`; }

  /* sound: short clean blips, made only after a tap */
  let ac = null, acT = 0;
  function tone(f, d, type = "sine", v = .05, delay = 0) {
    try { if (!ac) { if (navigator.audioSession) navigator.audioSession.type = "ambient"; ac = new (window.AudioContext || window.webkitAudioContext)(); }
      clearTimeout(acT); acT = setTimeout(() => { try { ac && ac.close(); } catch (_) {} ac = null; }, 2500);
      const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d + .02);
    } catch (_) {}
  }
  const bells = () => [1760, 2349, 3136].forEach((f, k) => tone(f, .09, "square", .02, k * .06));

  /* which gift is picked (dial, arrows, hover) */
  let sel = 0;
  function pick(i, sound) {
    sel = (i + gifts.length) % gifts.length;
    gifts.forEach((g, k) => { g.classList.toggle("sel", k === sel); g.setAttribute("aria-pressed", k === sel ? "true" : "false"); });
    const k = gifts[sel].dataset.k;
    openBtn.textContent = store[k] ? "See my code" : "Get my code";
    if (sound) tone(880 + sel * 120, .05, "triangle", .03);
  }
  function label(g) { g.classList.toggle("open", !!store[g.dataset.k]); }

  const busy = false;
  function open(i) {
    if (busy) return; pick(i);
    const g = gifts[sel], k = g.dataset.k, fresh = !store[k];
    if (fresh) { store[k] = { code: code(OFFERS[k].pre), t: Date.now() }; save(); try { window.pdEv && pdEv("sale_open", { offer: k }); } catch (_) {} }
    label(g); pick(sel);
    if (fresh) { bells(); try { navigator.vibrate && navigator.vibrate([15, 30, 15]); } catch (_) {} show(k, true); }
    else { tone(1760, .06, "square", .02); show(k, false); }
  }
  function show(k, fresh) {
    const o = OFFERS[k], s = store[k];
    res.hidden = false; res.classList.toggle("fresh", !!fresh); panel.classList.add("nd-shown");
    res.innerHTML = `<button class="xm-x" type="button" data-back aria-label="Back to the gifts">×</button>
      <p class="sl-k">${OFFERS[k].type || "Everything else"} · holiday offer</p><p class="sl-big"><span>${o.big}</span><span>${o.unit}</span></p><p class="sl-sub">${o.sub}</p>
      <p class="sl-code"><i>Your code</i><b>${s.code}</b></p><button class="sl-go" type="button" data-claim>Claim it →</button>
      <button class="xm-more" type="button" data-back>See the other offers</button>`;
    res.querySelector("[data-claim]").addEventListener("click", () => window.pdOpenSaleClaim && pdOpenSaleClaim({ key: k, short: o.short, type: o.type, code: s.code }));
    res.querySelectorAll("[data-back]").forEach(b => b.addEventListener("click", back));
    try { window.pdEv && pdEv("sale_view_offer", { offer: k }); } catch (_) {}
  }
  function back() { res.hidden = true; panel.classList.remove("nd-shown"); gifts[sel].focus({ preventScroll: true }); }

  gifts.forEach((g, i) => { label(g);
    g.addEventListener("click", () => open(i));
    g.addEventListener("pointerenter", ev => { if (ev.pointerType === "mouse" && i !== sel) pick(i, false); });
  });
  openBtn.addEventListener("click", () => open(sel));
  panel.addEventListener("keydown", ev => { if (!res.hidden) { if (ev.key === "Escape") back(); return; }
    if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") { ev.preventDefault(); pick(sel + (ev.key === "ArrowLeft" ? -1 : 1), true); gifts[sel].focus({ preventScroll: true }); } });
  window.pdSaleJog = d => { if (!res.hidden || busy) return false; pick(sel + (d > 0 ? 1 : -1), true); return true; };
  pick(0);

  /* countdown */
  const cd = $("#saleCd");
  function tick() { const l = Math.max(0, SALE_END - Date.now()), d = Math.floor(l / 864e5), h = Math.floor(l / 36e5) % 24, m = Math.floor(l / 6e4) % 60; cd.innerHTML = l ? `Ends in <b>${d}d ${h}h ${m}m</b>` : "Sale ended"; }
  tick(); setInterval(tick, 30000);
})();
