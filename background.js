/* CostofExile.com Helper — background worker.
   Runs trade searches on pathofexile.com with the player's own login, one at a time, only when the
   CostofExile page asks (when the player imports a character, clicks "Price" or scans for upgrades). It never talks to any
   other site: results go back to the page, and the page decides what to share. */
if (typeof importScripts === "function" && typeof CoeLib === "undefined") importScripts("lib.js");

const TRADE = "https://www.pathofexile.com/api/trade2";
// conservative defaults until GGG's headers tell us the real limits
const gates = {
  search: new CoeLib.RateGate([{ max: 5, period: 10 }, { max: 15, period: 60 }, { max: 30, period: 300 }]),
  fetch: new CoeLib.RateGate([{ max: 12, period: 4 }, { max: 16, period: 12 }]),
};
const recent = new Map(); // key|league -> {at, result}: don't search the same thing twice in 24 h
// Chrome stops an idle extension service worker after ~30 s, even mid-wait. Waiting in 5 s steps with an
// extension API call in between keeps it alive while we sit out GGG's rate limit, and each step tells the
// page we're still here (it shows a countdown and notices if we go quiet).
const sleep = async (ms, onWait, why) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (onWait) onWait(until - Date.now(), until, why);
    await new Promise((r) => setTimeout(r, Math.min(until - Date.now(), 5000)));
    await chrome.runtime.getPlatformInfo();
  }
};

class Stop extends Error { constructor(code, msg, retry) { super(msg); this.code = code; this.retry = retry; } }

let onWait = null; // set per batch: tells the page we're waiting for GGG's rate limit
let onLog = null;  // set per batch: one line per request for the page's details list
async function call(kind, url, init, attempt = 1) {
  const g = gates[kind];
  for (let w = g.wait(); w > 0; w = g.wait()) await sleep(w, onWait, { kind, limit: g.binding() });
  g.record();
  let res;
  try {
    res = await fetch(url, { credentials: "include", ...init, signal: AbortSignal.timeout(20000) });
  } catch (e) {        // network drop or no answer in 20 s: one more try, then give up on this batch
    if (onLog) onLog(`${kind}: no answer from the trade site (${e.name})${attempt < 2 ? ", retrying" : ""}`);
    if (attempt < 2) return call(kind, url, init, attempt + 1);
    throw new Stop("network", "The trade site didn't answer. Check your connection and try again.");
  }
  g.update(res.headers);
  if (onLog) onLog(`${kind}: HTTP ${res.status}`);
  if (res.status === 429) {   // GGG says slow down: sit out its penalty once, then stop if it says it again
    const retry = +(res.headers.get("Retry-After") || 60);
    if (attempt < 2 && retry <= 600) {
      if (onLog) onLog(`GGG asked us to wait ${retry} s; waiting, then retrying`);
      await sleep(retry * 1000 + 500, onWait, { kind, penalty: retry });
      return call(kind, url, init, attempt + 1);
    }
    throw new Stop("rate", "GGG asked us to slow down.", retry);
  }
  if (res.status === 401 || res.status === 403) throw new Stop("login", "Sign in on pathofexile.com/trade2, then try again.");
  if (res.status === 503) throw new Stop("down", "The trade site is unavailable (maintenance?). Try again later.");
  if (!res.ok) throw new Stop("http", `Trade site answered ${res.status}.`);
  return res.json();
}

async function search(league, query, keep = 10) {
  const r = await call("search", `${TRADE}/search/poe2/${encodeURIComponent(league)}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(query),
  });
  return { id: r.id, ids: (r.result || []).slice(0, keep), total: r.total || 0 };
}

// How a price is found. The page sends the searches (our API builds them) and, since 1.0.5, the numbers that
// steer between them, so the rules can be tuned and tried out on the site without a new helper release:
//   widenBelow  try the wider search when the main one matched fewer than this (default 3)
//   widenMax    ...and, when the main one matched 3 or more, use it only if it matched 3 to this many
//               (default: don't; fewer than 3 always takes the wider search, as before)
//   tight, tightFrom, tightMin   the tighter search, from how many matches to try it, and how many it must
//               find to be used (default 3)
//   mid, midBelow   (1.0.6) the search between the main and the tighter one (every mod, at the main search's
//               rolls), tried when the tighter one found fewer than midBelow (default 8)
//   keep        how many of the cheapest listings to read: 10, 20 or 30 (default 10)
//   ceil, ceilFrom   the "as good as yours" search and from what price it's worth running
// Each number is clamped to a sane range: a page can't make the helper search more than these steps allow
// (one item takes at most 6 searches: main, wider, tighter, middle, widest, as-good-as-yours).
const num = (v, dflt, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt);

async function priceOne(job, divValue) {
  const memo = recent.get(job.key + "|" + job.league);
  if (!job.force && memo && Date.now() - memo.at < 24 * 3600e3) return { ...memo.result, cached: true };   // force = re-price
  const keep = num(job.keep, 10, 10, 30), widenBelow = num(job.widenBelow, 3, 3, 50), widenMax = num(job.widenMax, 0, 0, 100000);
  const tightFrom = num(job.tightFrom, Infinity, 20, Infinity), tightMin = num(job.tightMin, 3, 1, 50), midBelow = num(job.midBelow, 8, 3, 50);
  let s = await search(job.league, job.strict, keep), mode = "strict";
  const tried = { strict: s.total };          // how many each search matched: evidence for the page, no extra requests
  if (onLog) onLog(`search: ${s.total} listings`);
  // wider search, unless it is the same query (items with 3 mods). Under 3 matches it always replaces the main
  // search; from 3 up to widenBelow it does only when it found a usable number (the wider search contains the
  // main one's listings, so its cheapest is never dearer).
  if (s.total < widenBelow && job.loose && JSON.stringify(job.loose) !== JSON.stringify(job.strict)) {
    const few = s.total < 3;
    try {
      const l = await search(job.league, job.loose, keep);
      tried.loose = l.total;
      if (onLog) onLog(`wider search: ${l.total} listings`);
      if (few || (l.total >= 3 && l.total <= widenMax)) { s = l; mode = "loose"; }
    } catch (e) {
      if (few || e.code !== "http") throw e;   // an extra search the trade site refused: the main search stands
    }
  }
  // A deep market: the main search matched hundreds, and the cheapest of hundreds is floor junk that only looks
  // similar. When the page sends a tighter search (every mod required, at 90% of its roll) and the count from
  // which to use it, price from that one instead, if it still finds enough.
  if (mode === "strict" && job.tight && s.total >= tightFrom) {
    try {
      const t = await search(job.league, job.tight, keep);
      tried.tight = t.total;
      if (onLog) onLog(`tighter search: ${t.total} listings`);
      // The tighter search alone is all or nothing: 361 look-alikes became 3, asking 3, 15 and 30 div. When it
      // finds only a handful, try the search in between; it contains the tight one's listings, so it is used
      // whenever it finds enough to price from and is still narrower than the main search.
      let m = null;
      if (t.total < midBelow && job.mid && JSON.stringify(job.mid) !== JSON.stringify(job.strict)) {
        try {
          m = await search(job.league, job.mid, keep);
          tried.mid = m.total;
          if (onLog) onLog(`middle search: ${m.total} listings`);
        } catch (e) { if (e.code !== "http") throw e; }
      }
      if (m && m.total >= 3 && m.total < tightFrom) { s = m; mode = "mid"; }
      else if (t.total >= tightMin) { s = t; mode = "tight"; }
    } catch (e) {
      if (e.code !== "http") throw e;        // the trade site refused this one search: the main search stands
    }
  }
  // still under 3: the widest search (the item's key mod plus one strong one). A lone ask is not a price.
  if (s.total < 3 && job.widest) {
    const w = await search(job.league, job.widest, keep);
    tried.widest = w.total;
    if (onLog) onLog(`widest search: ${w.total} listings`);
    if (w.total > s.total) { s = w; mode = "widest"; }
  }
  let divs = [], listings = [];
  const got = [];
  for (let i = 0; i < s.ids.length; i += 10) {   // the trade site hands out listings ten at a time
    const r = await call("fetch", `${TRADE}/fetch/${s.ids.slice(i, i + 10).join(",")}?query=${s.id}`);
    got.push(...(r.result || []));
  }
  if (got.length) {
    divs = CoeLib.cleanPrices(CoeLib.toDivine(got, divValue), keep);
    listings = got.map((x) => CoeLib.compactListing(x, divValue)).filter(Boolean);
  }
  // listings: the compared items themselves (mods + price, no seller), for the page's market data
  const result = { prices: divs, total: s.total, mode, searchId: s.id, listings, tried };
  // Items worth something get one more search, "as good as yours or better" (every mod at its full roll): the
  // cheapest of those is the top of the item's price range. The page says from what price it's worth a search.
  if (job.ceil && divs.length && Math.min(...divs) >= (job.ceilFrom ?? Infinity)) {
    try {
      const c = await search(job.league, job.ceil);
      if (onLog) onLog(`as-good-as-yours search: ${c.total} listings`);
      let top = [];
      if (c.ids.length) {
        const r = await call("fetch", `${TRADE}/fetch/${c.ids.join(",")}?query=${c.id}`);
        top = CoeLib.cleanPrices(CoeLib.toDivine(r.result || [], divValue));
      }
      result.ceil = { prices: top, total: c.total, searchId: c.id };
    } catch (e) {
      if (e.code !== "http") throw e;      // the trade site refused this one search: the price itself stands
    }
  }
  recent.set(job.key + "|" + job.league, { at: Date.now(), result });
  return result;
}

// "Upgrades": one search the page built (better than the equipped item for a goal, within a budget), then the
// first 30 listings with their mods and prices, so the page can rank them. (The trade site hands out listings ten
// at a time; reading three pages costs no extra search and leaves enough to choose from after the page drops
// the ones that aren't better.)
async function upgradeOne(job, divValue) {
  const s = await search(job.league, job.query, 30);
  if (onLog) onLog(`upgrade search: ${s.total} listings`);
  const listings = [];
  for (let i = 0; i < s.ids.length; i += 10) {
    const r = await call("fetch", `${TRADE}/fetch/${s.ids.slice(i, i + 10).join(",")}?query=${s.id}`);
    listings.push(...(r.result || []).map((x) => CoeLib.compactListing(x, divValue)).filter(Boolean));
  }
  return { listings, total: s.total, searchId: s.id };
}

// "Open on trade site": create the search with the player's login and open it by its id.
// A search opened by id always shows every filter, unlike a long ?q= link.
async function openSearch(job) {
  const s = await search(job.league, job.strict);
  const url = `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(job.league)}/${s.id}`;
  await chrome.tabs.create({ url });
  return url;
}

// The page talks to us through the content script, over a long-lived port.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "coe") return;
  let gone = false;                         // page closed or the player pressed Stop: end the batch
  port.onDisconnect.addListener(() => { gone = true; });
  port.onMessage.addListener(async (msg) => {
    if (msg.type === "open") {
      try { port.postMessage({ type: "opened", key: msg.job.key, url: await openSearch(msg.job) }); }
      catch (e) { port.postMessage({ type: "open-failed", key: msg.job.key, code: e.code || "error", message: e.message }); }
      return;
    }
    if (msg.type !== "price" && msg.type !== "upgrade") return;
    const up = msg.type === "upgrade", P = up ? "up-" : "";   // upgrade batches answer with "up-" message types
    const jobs = (msg.jobs || []).slice(0, 30);
    let cur = 0;
    const send = (m) => { try { port.postMessage(m); } catch { /* page went away */ } };
    onWait = (ms, until, why) => send({ type: P + "waiting", index: cur, seconds: Math.ceil(ms / 1000), until, why });
    onLog = (line) => send({ type: P + "log", index: cur, line });
    for (let i = 0; i < jobs.length; i++) {
      if (gone) return;
      cur = i;
      send({ type: P + "progress", key: jobs[i].key, index: i, count: jobs.length, state: "searching" });
      try {
        const r = up ? await upgradeOne(jobs[i], msg.divValue || {}) : await priceOne(jobs[i], msg.divValue || {});
        send({ type: P + "result", key: jobs[i].key, index: i, ...r });
      } catch (e) {
        send({ type: P + "stopped", key: jobs[i].key, index: i, code: e.code || "error", message: e.message, retry: e.retry });
        return; // stop the batch: GGG said no, don't keep knocking
      }
    }
    send({ type: P + "done" });
  });
});
