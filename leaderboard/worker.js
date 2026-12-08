/* Precision Ascent leaderboard — Cloudflare Worker + D1.
   Endpoints (JSON):
     POST /run            -> signed run ticket, fetched when a climb starts
     POST /score          -> save a finished run (ticket + initials + floor + falls + ms + splits); returns ranks + boards
     GET  /board          -> this week's and all-time top 10, plus last week's #1
     GET  /verify         -> ?run=&claim= : is this a real weekly #1 prize claim? (linked from the claim email)
     GET  /admin          -> ?key=ADMIN_KEY : list scores with hide/unhide links
     POST /safe/score     -> Dial Safe: save a finished run (ticket from /run + initials + ms + wrong + splits)
     GET  /safe/board     -> Dial Safe: this week's and all-time top 10 (fastest time to crack all five vaults)
     POST /arcade/score   -> Press Run / Stack Shop / Night Drive: save a finished run (ticket + game + initials + score + stat + ms)
     GET  /arcade/board   -> ?game=press|stack|drive|kite : this week's and all-time top 10 (highest score)
   Ranking: highest floor, then fewer falls, then faster time, then earlier. One row per initials on each board.
   Weeks run Monday 12:00 AM to Sunday 11:59 PM US Eastern. No IP addresses are stored. */

const ORIGINS = [/^https:\/\/(www\.)?precisiondesign\.club$/, /^https:\/\/[a-z0-9-]+\.webflow\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const MIN_FLOOR = 3, MAX_FLOOR = 500;
const MIN_GAP_MS = 3000;          // fastest possible time between floors (26 steps at the top crank speed is ~3.5 s)
const TICKET_TTL_MS = 6 * 3600e3; // a run must be submitted within 6 hours of starting
const CLOCK_SLACK_MS = 8000;      // allowed difference between the game's timer and the server's
const PER_MINUTE = 1, PER_DAY = 20;

/* offensive 3-character initials (checked after reading digits as letters: 0=O 1=I 3=E 4=A 5=S 7=T 8=B) */
const BLOCK = new Set(("ASS ARS AZZ CUM CUN CNT COK COC DIK DIC DIX DYK FAG FGT FAP FCK FUK FUC FUQ FKU FKN FKR FUX HOE JIZ JAP " +
  "KKK KYK KIK NIG NGR NGA NIK NAZ NZI PUS PNS PIS RAP RPE SEX SHT SLT SPK SPC TIT TWT VAG WNK WTF XXX").split(" "));
const LEET = { 0: "O", 1: "I", 3: "E", 4: "A", 5: "S", 7: "T", 8: "B" };
const cleanInitials = (s) => {
  s = String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
  if (s.length !== 3) return null;
  const plain = s.replace(/[0-9]/g, (d) => LEET[d] || d);
  return BLOCK.has(plain) ? "???" : s;
};

/* ---------- helpers ---------- */
const enc = new TextEncoder();
async function hmac(key, msg) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, enc.encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const same = (a, b) => { if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const randHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");

/* Monday (US Eastern) of the week that holds time t, as YYYY-MM-DD */
function weekOf(t) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" })
    .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  const dow = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }[p.weekday];
  const d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day - dow));
  return d.toISOString().slice(0, 10);
}
const prevWeek = (w) => new Date(Date.parse(w + "T00:00:00Z") - 7 * 864e5).toISOString().slice(0, 10);

function cors(req) {
  const o = req.headers.get("Origin") || "";
  const h = { "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400", Vary: "Origin" };
  if (ORIGINS.some((r) => r.test(o))) h["Access-Control-Allow-Origin"] = o;
  return h;
}
const json = (req, data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors(req), ...extra } });

/* best run per initials, ranked */
const BEST = (where) => `SELECT initials, floor, falls, ms, run, created FROM (
    SELECT initials, floor, falls, ms, run, created, ROW_NUMBER() OVER (PARTITION BY initials ORDER BY floor DESC, falls, ms, created) AS rn
    FROM scores WHERE hidden = 0 ${where}) WHERE rn = 1`;
const ORDER = " ORDER BY floor DESC, falls, ms, created";
const top = async (env, where, args) => (await env.DB.prepare(BEST(where) + ORDER + " LIMIT 10").bind(...args).all()).results.map(({ created, ...r }) => r);
/* rank this run would hold: 1 + how many other initials have a better best */
async function rankOf(env, where, args, s) {
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM (${BEST(where)}) WHERE initials != ? AND (floor > ? OR (floor = ? AND (falls < ? OR (falls = ? AND ms < ?))))`)
    .bind(...args, s.initials, s.floor, s.floor, s.falls, s.falls, s.ms).first();
  return (r ? r.n : 0) + 1;
}
async function boards(env, now) {
  const wk = weekOf(now), lw = prevWeek(wk);
  const [week, all, last] = await Promise.all([top(env, "AND week = ?", [wk]), top(env, "", []), env.DB.prepare(BEST("AND week = ?") + ORDER + " LIMIT 1").bind(lw).first()]);
  return { week: wk, board: { week, all }, lastWeek: last ? { week: lw, initials: last.initials, floor: last.floor, run: last.run } : null };
}

async function turnstileOK(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true;
  if (!token) return false;
  const f = new FormData(); f.append("secret", env.TURNSTILE_SECRET); f.append("response", token); if (ip) f.append("remoteip", ip);
  try { const r = await (await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: f })).json(); return !!r.success; } catch { return false; }
}

/* ---------- routes ---------- */
async function newRun(req, env) {
  const run = randHex(12), t = Date.now();
  return json(req, { run, t, sig: await hmac(env.SIGN_KEY, `run:${run}:${t}`) });
}

async function score(req, env) {
  let b; try { b = await req.json(); } catch { return json(req, { error: "bad_json" }, 400); }
  const now = Date.now(), tk = b && b.ticket || {};
  if (typeof tk.run !== "string" || !/^[0-9a-f]{24}$/.test(tk.run) || !Number.isFinite(tk.t)) return json(req, { error: "no_ticket" }, 400);
  if (!same(tk.sig, await hmac(env.SIGN_KEY, `run:${tk.run}:${tk.t}`))) return json(req, { error: "bad_ticket" }, 403);
  const age = now - tk.t;
  if (age < 0 || age > TICKET_TTL_MS) return json(req, { error: "ticket_expired" }, 403);

  const initials = cleanInitials(b.initials);
  const floor = b.floor | 0, falls = b.falls | 0, ms = Math.round(+b.ms), splits = Array.isArray(b.splits) ? b.splits.map(Number) : null;
  if (!initials) return json(req, { error: "initials" }, 400);
  if (floor < MIN_FLOOR || floor > MAX_FLOOR || falls < 0 || falls > 99999 || !Number.isFinite(ms)) return json(req, { error: "bad_score" }, 400);
  /* the run trail: the time each floor from 2 up was reached, counted from the start of the run */
  if (!splits || splits.length !== floor - 1 || splits[splits.length - 1] !== ms) return json(req, { error: "bad_trail" }, 422);
  for (let i = 0, prev = 0; i < splits.length; i++) { if (!Number.isFinite(splits[i]) || splits[i] - prev < MIN_GAP_MS) return json(req, { error: "too_fast" }, 422); prev = splits[i]; }
  if (ms > age + CLOCK_SLACK_MS) return json(req, { error: "clock" }, 422);

  const ip = req.headers.get("CF-Connecting-IP") || "";
  if (!(await turnstileOK(env, b.turnstile, ip))) return json(req, { error: "bot_check" }, 403);
  const who = (await hmac(env.SIGN_KEY, `who:${ip}:${new Date(now).toISOString().slice(0, 10)}`)).slice(0, 20);
  const rl = await env.DB.prepare("SELECT SUM(created > ?) AS m, COUNT(*) AS d FROM scores WHERE who = ? AND created > ?").bind(now - 60e3, who, now - 864e5).first();
  if (rl && ((rl.m || 0) >= PER_MINUTE || (rl.d || 0) >= PER_DAY)) return json(req, { error: "slow_down" }, 429);

  const week = weekOf(tk.t);
  try {
    await env.DB.prepare("INSERT INTO scores (run, initials, floor, falls, ms, week, who, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(tk.run, initials, floor, falls, ms, week, who, now).run();
  } catch (e) {
    if (String(e).includes("UNIQUE")) return json(req, { error: "already_sent" }, 409);
    throw e;
  }
  const s = { initials, floor, falls, ms };
  const [weekRank, allRank, bd] = await Promise.all([rankOf(env, "AND week = ?", [week], s), rankOf(env, "", [], s), boards(env, now)]);
  return json(req, { ok: true, initials, week, weekRank, allRank, claim: (await hmac(env.SIGN_KEY, `claim:${tk.run}`)).slice(0, 12), ...bd });
}

async function board(req, env, ctx) {
  const cache = caches.default, key = new Request(new URL("/board", req.url).toString());
  let hit = await cache.match(key);
  if (!hit) {
    hit = new Response(JSON.stringify(await boards(env, Date.now())), { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=20" } });
    ctx.waitUntil(cache.put(key, hit.clone()));
  }
  return new Response(hit.body, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors(req) } });
}

/* the prize claim email links here: proves the claimer's device sent the run that finished #1 that week */
async function verify(req, env, url) {
  const run = url.searchParams.get("run") || "", claim = url.searchParams.get("claim") || "";
  const row = /^[0-9a-f]{24}$/.test(run) ? await env.DB.prepare("SELECT initials, floor, falls, ms, week, hidden FROM scores WHERE run = ?").bind(run).first() : null;
  const codeOK = !!row && same(claim, (await hmac(env.SIGN_KEY, `claim:${run}`)).slice(0, 12));
  let first = false;
  if (row && codeOK) { const w = await env.DB.prepare(BEST("AND week = ?") + ORDER + " LIMIT 1").bind(row.week).first(); first = !!w && w.run === run; }
  const ended = row ? Date.now() >= Date.parse(row.week + "T00:00:00Z") + 7 * 864e5 : false;
  const ok = codeOK && first && ended && !row.hidden;
  const msg = !row ? "No run with that id." : !codeOK ? "The claim code doesn't match this run." : row.hidden ? "This score was removed from the board."
    : !ended ? "That week hasn't finished yet." : !first ? "This run did not finish #1 for its week." : "Valid: this player finished #1 for the week.";
  const page = `<!doctype html><meta name="viewport" content="width=device-width"><title>Ascent prize check</title><body style="font:16px/1.5 ui-monospace,monospace;max-width:520px;margin:40px auto;padding:0 16px">
<h1 style="font-size:20px">${ok ? "✓ VALID" : "✗ NOT VALID"}</h1><p>${msg}</p>${row ? `<p>Initials <b>${row.initials}</b> · Floor <b>${row.floor}</b> · Falls ${row.falls} · Week of ${row.week} (Mon, ET)</p>` : ""}</body>`;
  return new Response(page, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}


/* ---------- Dial Safe: fastest time to crack all five vaults ---------- */
const SAFE_VAULTS = [3, 3, 4, 4, 5];   // numbers in each vault, in order
const SAFE_MIN_PER_NUM = 1200;         // fastest believable time to find and set one number
const SAFE_MAX_MS = 3600e3;
const SBEST = (where) => `SELECT initials, ms, wrong, run, created FROM (
    SELECT initials, ms, wrong, run, created, ROW_NUMBER() OVER (PARTITION BY initials ORDER BY ms, wrong, created) AS rn
    FROM safe_scores WHERE hidden = 0 ${where}) WHERE rn = 1`;
const SORDER = " ORDER BY ms, wrong, created";
const stop10 = async (env, where, args) => (await env.DB.prepare(SBEST(where) + SORDER + " LIMIT 10").bind(...args).all()).results.map(({ created, ...r }) => r);
async function safeRank(env, where, args, s) {
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM (${SBEST(where)}) WHERE initials != ? AND (ms < ? OR (ms = ? AND wrong < ?))`)
    .bind(...args, s.initials, s.ms, s.ms, s.wrong).first();
  return (r ? r.n : 0) + 1;
}
async function safeBoards(env, now) {
  const wk = weekOf(now);
  const [week, all] = await Promise.all([stop10(env, "AND week = ?", [wk]), stop10(env, "", [])]);
  return { week: wk, board: { week, all } };
}
async function safeScore(req, env) {
  let b; try { b = await req.json(); } catch { return json(req, { error: "bad_json" }, 400); }
  const now = Date.now(), tk = b && b.ticket || {};
  if (typeof tk.run !== "string" || !/^[0-9a-f]{24}$/.test(tk.run) || !Number.isFinite(tk.t)) return json(req, { error: "no_ticket" }, 400);
  if (!same(tk.sig, await hmac(env.SIGN_KEY, `run:${tk.run}:${tk.t}`))) return json(req, { error: "bad_ticket" }, 403);
  const age = now - tk.t;
  if (age < 0 || age > TICKET_TTL_MS) return json(req, { error: "ticket_expired" }, 403);
  const initials = cleanInitials(b.initials);
  const ms = Math.round(+b.ms), wrong = b.wrong | 0, splits = Array.isArray(b.splits) ? b.splits.map(Number) : null;
  if (!initials) return json(req, { error: "initials" }, 400);
  if (!Number.isFinite(ms) || ms <= 0 || ms > SAFE_MAX_MS || wrong < 0 || wrong > 999) return json(req, { error: "bad_score" }, 400);
  /* the run trail: the time (penalties included) each vault was cracked, counted from the start of the run */
  if (!splits || splits.length !== SAFE_VAULTS.length || splits[splits.length - 1] !== ms) return json(req, { error: "bad_trail" }, 422);
  for (let i = 0, prev = 0; i < splits.length; i++) { if (!Number.isFinite(splits[i]) || splits[i] - prev < SAFE_VAULTS[i] * SAFE_MIN_PER_NUM) return json(req, { error: "too_fast" }, 422); prev = splits[i]; }
  if (ms - wrong * 5000 > age + CLOCK_SLACK_MS) return json(req, { error: "clock" }, 422);
  const ip = req.headers.get("CF-Connecting-IP") || "";
  if (!(await turnstileOK(env, b.turnstile, ip))) return json(req, { error: "bot_check" }, 403);
  const who = (await hmac(env.SIGN_KEY, `who:${ip}:${new Date(now).toISOString().slice(0, 10)}`)).slice(0, 20);
  const rl = await env.DB.prepare("SELECT SUM(created > ?) AS m, COUNT(*) AS d FROM safe_scores WHERE who = ? AND created > ?").bind(now - 60e3, who, now - 864e5).first();
  if (rl && ((rl.m || 0) >= PER_MINUTE || (rl.d || 0) >= PER_DAY)) return json(req, { error: "slow_down" }, 429);
  const week = weekOf(tk.t);
  try {
    await env.DB.prepare("INSERT INTO safe_scores (run, initials, ms, wrong, week, who, created) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(tk.run, initials, ms, wrong, week, who, now).run();
  } catch (e) {
    if (String(e).includes("UNIQUE")) return json(req, { error: "already_sent" }, 409);
    throw e;
  }
  const s = { initials, ms, wrong };
  const [weekRank, allRank, bd] = await Promise.all([safeRank(env, "AND week = ?", [week], s), safeRank(env, "", [], s), safeBoards(env, now)]);
  return json(req, { ok: true, initials, week, weekRank, allRank, ...bd });
}
async function safeBoard(req, env, ctx) {
  const cache = caches.default, key = new Request(new URL("/safe/board", req.url).toString());
  let hit = await cache.match(key);
  if (!hit) {
    hit = new Response(JSON.stringify(await safeBoards(env, Date.now())), { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=20" } });
    ctx.waitUntil(cache.put(key, hit.clone()));
  }
  return new Response(hit.body, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors(req) } });
}

/* ---------- Arcade: Press Run, Stack Shop, Night Drive (iframe games in the Play library): highest score ---------- */
/* plausibility caps, per second of play: the best score a real run can reach, and the most its stat can grow */
const ARCADE = {
  press: { perSec: 700, base: 3000, statPerSec: 0.5, statBase: 2 },  // stat = shirts filled (a job takes a few seconds)
  stack: { perSec: 220, base: 500, statPerSec: 1.7, statBase: 3, perStat: 140 }, // stat = boxes stacked (at most ~135 points a box)
  drive: { perSec: 650, base: 1000, statPerSec: 0.45, statBase: 2 }, // stat = tenths of a mile (155 mph tops)
  kite: { perSec: 120, base: 300, statPerSec: 1.05, statBase: 2 }, // score = peak height in ft (string pays out ~110 ft/s at most), stat = seconds aloft
};
const ARCADE_MIN_MS = 3000, ARCADE_MAX_MS = 6 * 3600e3;
const ABEST = (where) => `SELECT initials, score, stat, ms, run, created FROM (
    SELECT initials, score, stat, ms, run, created, ROW_NUMBER() OVER (PARTITION BY initials ORDER BY score DESC, ms, created) AS rn
    FROM arcade_scores WHERE hidden = 0 AND game = ? ${where}) WHERE rn = 1`;
const AORDER = " ORDER BY score DESC, ms, created";
const atop10 = async (env, game, where, args) => (await env.DB.prepare(ABEST(where) + AORDER + " LIMIT 10").bind(game, ...args).all()).results.map(({ created, ...r }) => r);
async function arcadeRank(env, game, where, args, s) {
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM (${ABEST(where)}) WHERE initials != ? AND (score > ? OR (score = ? AND ms < ?))`)
    .bind(game, ...args, s.initials, s.score, s.score, s.ms).first();
  return (r ? r.n : 0) + 1;
}
async function arcadeBoards(env, game, now) {
  const wk = weekOf(now);
  const [week, all] = await Promise.all([atop10(env, game, "AND week = ?", [wk]), atop10(env, game, "", [])]);
  return { game, week: wk, board: { week, all } };
}
async function arcadeScore(req, env) {
  let b; try { b = await req.json(); } catch { return json(req, { error: "bad_json" }, 400); }
  const now = Date.now(), tk = b && b.ticket || {}, game = b && b.game, cap = ARCADE[game];
  if (!cap) return json(req, { error: "game" }, 400);
  if (typeof tk.run !== "string" || !/^[0-9a-f]{24}$/.test(tk.run) || !Number.isFinite(tk.t)) return json(req, { error: "no_ticket" }, 400);
  if (!same(tk.sig, await hmac(env.SIGN_KEY, `run:${tk.run}:${tk.t}`))) return json(req, { error: "bad_ticket" }, 403);
  const age = now - tk.t;
  if (age < 0 || age > TICKET_TTL_MS) return json(req, { error: "ticket_expired" }, 403);
  const initials = cleanInitials(b.initials);
  if (!initials) return json(req, { error: "initials" }, 400);
  const score = Math.round(+b.score), stat = Math.round(+b.stat), ms = Math.round(+b.ms);
  if (![score, stat, ms].every(Number.isFinite) || score <= 0 || score > 1e8 || stat < 0 || stat > 1e6 || ms < ARCADE_MIN_MS || ms > ARCADE_MAX_MS) return json(req, { error: "bad_score" }, 400);
  if (ms > age + CLOCK_SLACK_MS) return json(req, { error: "clock" }, 422);
  const sec = ms / 1000;
  if (score > cap.base + cap.perSec * sec || stat > cap.statBase + cap.statPerSec * sec || (cap.perStat && score > cap.base + cap.perStat * stat)) return json(req, { error: "too_fast" }, 422);
  const ip = req.headers.get("CF-Connecting-IP") || "";
  if (!(await turnstileOK(env, b.turnstile, ip))) return json(req, { error: "bot_check" }, 403);
  const who = (await hmac(env.SIGN_KEY, `who:${ip}:${new Date(now).toISOString().slice(0, 10)}`)).slice(0, 20);
  const rl = await env.DB.prepare("SELECT SUM(created > ?) AS m, COUNT(*) AS d FROM arcade_scores WHERE who = ? AND created > ?").bind(now - 60e3, who, now - 864e5).first();
  if (rl && ((rl.m || 0) >= PER_MINUTE || (rl.d || 0) >= PER_DAY * 3)) return json(req, { error: "slow_down" }, 429);
  const week = weekOf(tk.t);
  try {
    await env.DB.prepare("INSERT INTO arcade_scores (game, run, initials, score, stat, ms, week, who, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(game, tk.run, initials, score, stat, ms, week, who, now).run();
  } catch (e) {
    if (String(e).includes("UNIQUE")) return json(req, { error: "already_sent" }, 409);
    throw e;
  }
  const s = { initials, score, ms };
  const [weekRank, allRank, bd] = await Promise.all([arcadeRank(env, game, "AND week = ?", [week], s), arcadeRank(env, game, "", [], s), arcadeBoards(env, game, now)]);
  return json(req, { ok: true, initials, weekRank, allRank, ...bd });
}
async function arcadeBoard(req, env, ctx, url) {
  const game = url.searchParams.get("game");
  if (!ARCADE[game]) return json(req, { error: "game" }, 400);
  const cache = caches.default, key = new Request(new URL("/arcade/board?game=" + game, req.url).toString());
  let hit = await cache.match(key);
  if (!hit) {
    hit = new Response(JSON.stringify(await arcadeBoards(env, game, Date.now())), { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=20" } });
    ctx.waitUntil(cache.put(key, hit.clone()));
  }
  return new Response(hit.body, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors(req) } });
}

async function admin(req, env, url) {
  if (!env.ADMIN_KEY || !same(url.searchParams.get("key") || "", env.ADMIN_KEY)) return new Response("Not found", { status: 404 });
  const id = +url.searchParams.get("id");
  if (url.pathname === "/admin/hide" && id) {
    await env.DB.prepare(`UPDATE ${{ safe: "safe_scores", arcade: "arcade_scores" }[url.searchParams.get("t")] || "scores"} SET hidden = ? WHERE id = ?`).bind(url.searchParams.get("on") === "0" ? 0 : 1, id).run();
    return Response.redirect(new URL("/admin?key=" + encodeURIComponent(env.ADMIN_KEY), url).toString(), 303);
  }
  const wk = weekOf(Date.now());
  const rows = (await env.DB.prepare("SELECT id, initials, floor, falls, ms, week, created, hidden FROM scores ORDER BY (week = ?) DESC, floor DESC, falls, ms LIMIT 300").bind(wk).all()).results;
  const k = encodeURIComponent(env.ADMIN_KEY), t = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
  const tr = rows.map((r) => `<tr style="${r.hidden ? "opacity:.4" : ""}"><td>${r.week === wk ? "this week" : r.week}</td><td><b>${r.initials}</b></td><td>${r.floor}</td><td>${r.falls}</td><td>${t(r.ms)}</td><td>${new Date(r.created).toISOString().slice(0, 16).replace("T", " ")} UTC</td><td><a href="/admin/hide?key=${k}&id=${r.id}&on=${r.hidden ? 0 : 1}">${r.hidden ? "Show" : "Hide"}</a></td></tr>`).join("");
  const srows = (await env.DB.prepare("SELECT id, initials, ms, wrong, week, created, hidden FROM safe_scores ORDER BY (week = ?) DESC, ms, wrong LIMIT 300").bind(wk).all()).results;
  const st = (ms) => `${Math.floor(ms / 60000)}:${(ms / 1000 % 60).toFixed(1).padStart(4, "0")}`;
  const str = srows.map((r) => `<tr style="${r.hidden ? "opacity:.4" : ""}"><td>${r.week === wk ? "this week" : r.week}</td><td><b>${r.initials}</b></td><td>${st(r.ms)}</td><td>${r.wrong}</td><td>${new Date(r.created).toISOString().slice(0, 16).replace("T", " ")} UTC</td><td><a href="/admin/hide?key=${k}&t=safe&id=${r.id}&on=${r.hidden ? 0 : 1}">${r.hidden ? "Show" : "Hide"}</a></td></tr>`).join("");
  const safeHtml = `<h1 style="font-size:18px;margin-top:40px">Dial Safe scores</h1><table cellpadding="6" style="border-collapse:collapse"><tr><th align=left>Week</th><th align=left>Name</th><th align=left>Time</th><th align=left>Wrong</th><th align=left>Sent</th><th></th></tr>${str}</table>`;
  const arows = (await env.DB.prepare("SELECT id, game, initials, score, stat, ms, week, created, hidden FROM arcade_scores ORDER BY game, (week = ?) DESC, score DESC LIMIT 600").bind(wk).all()).results;
  const AN = { press: "Press Run", stack: "Stack Shop", drive: "Night Drive", kite: "Kite Flyer" };
  const atr = arows.map((r) => `<tr style="${r.hidden ? "opacity:.4" : ""}"><td>${AN[r.game] || r.game}</td><td>${r.week === wk ? "this week" : r.week}</td><td><b>${r.initials}</b></td><td>${r.score}</td><td>${r.game === "drive" ? (r.stat / 10).toFixed(1) + " mi" : r.stat}</td><td>${t(r.ms)}</td><td>${new Date(r.created).toISOString().slice(0, 16).replace("T", " ")} UTC</td><td><a href="/admin/hide?key=${k}&t=arcade&id=${r.id}&on=${r.hidden ? 0 : 1}">${r.hidden ? "Show" : "Hide"}</a></td></tr>`).join("");
  const arcadeHtml = `<h1 style="font-size:18px;margin-top:40px">Press Run, Stack Shop, Night Drive scores</h1><table cellpadding="6" style="border-collapse:collapse"><tr><th align=left>Game</th><th align=left>Week</th><th align=left>Name</th><th align=left>Score</th><th align=left>Shirts / boxes / miles</th><th align=left>Run</th><th align=left>Sent</th><th></th></tr>${atr}</table>`;
  return new Response(`<!doctype html><meta name="viewport" content="width=device-width"><title>Ascent board admin</title><body style="font:14px/1.5 ui-monospace,monospace;margin:24px">
<h1 style="font-size:18px">Precision Ascent scores</h1><p>Hidden scores leave both boards. Newest 300, this week first.</p>
<table cellpadding="6" style="border-collapse:collapse"><tr><th align=left>Week</th><th align=left>Name</th><th align=left>Floor</th><th align=left>Falls</th><th align=left>Time</th><th align=left>Sent</th><th></th></tr>${tr}</table>${safeHtml}${arcadeHtml}</body>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    try {
      if (req.method === "POST" && url.pathname === "/run") return await newRun(req, env);
      if (req.method === "POST" && url.pathname === "/score") return await score(req, env);
      if (req.method === "GET" && url.pathname === "/board") return await board(req, env, ctx);
      if (req.method === "POST" && url.pathname === "/safe/score") return await safeScore(req, env);
      if (req.method === "GET" && url.pathname === "/safe/board") return await safeBoard(req, env, ctx);
      if (req.method === "POST" && url.pathname === "/arcade/score") return await arcadeScore(req, env);
      if (req.method === "GET" && url.pathname === "/arcade/board") return await arcadeBoard(req, env, ctx, url);
      if (req.method === "GET" && url.pathname === "/verify") return await verify(req, env, url);
      if (req.method === "GET" && url.pathname.startsWith("/admin")) return await admin(req, env, url);
      return json(req, { error: "not_found" }, 404);
    } catch (e) {
      console.error(e);
      return json(req, { error: "server" }, 500);
    }
  },
};
export const _test = { weekOf, cleanInitials };
