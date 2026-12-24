/* CostofExile helper — background worker.
   Runs trade searches on pathofexile.com with the player's own login, one at a time, only when the
   CostofExile page asks (which only happens when the player clicks "Price"). It never talks to any
   other site: results go back to the page, and the page decides what to share. */
if (typeof importScripts === "function" && typeof CoeLib === "undefined") importScripts("lib.js");

const TRADE = "https://www.pathofexile.com/api/trade2";
// conservative defaults until GGG's headers tell us the real limits
const gates = {
  search: new CoeLib.RateGate([{ max: 5, period: 10 }, { max: 15, period: 60 }, { max: 30, period: 300 }]),
  fetch: new CoeLib.RateGate([{ max: 12, period: 4 }, { max: 16, period: 12 }]),
};
const recent = new Map(); // key|league -> {at, result}: don't search the same thing twice in 24 h
// Chrome stops an idle extension service worker after ~30 s, even mid-wait. Waiting in 20 s steps with an
// extension API call in between keeps it alive while we sit out GGG's rate limit.
const sleep = async (ms, onWait) => {
  while (ms > 0) {
    const step = Math.min(ms, 20000);
    if (onWait) onWait(ms);
    await new Promise((r) => setTimeout(r, step));
    await chrome.runtime.getPlatformInfo();
    ms -= step;
  }
};

class Stop extends Error { constructor(code, msg, retry) { super(msg); this.code = code; this.retry = retry; } }

let onWait = null; // set per batch: tells the page we're waiting for GGG's rate limit
async function call(kind, url, init) {
  const g = gates[kind];
  for (let w = g.wait(); w > 0; w = g.wait()) await sleep(w, onWait);
  g.record();
  const res = await fetch(url, { credentials: "include", ...init });
  g.update(res.headers);
  if (res.status === 429) throw new Stop("rate", "GGG asked us to slow down.", +(res.headers.get("Retry-After") || 60));
  if (res.status === 401 || res.status === 403) throw new Stop("login", "The trade site refused the search. Open pathofexile.com/trade2 once (and log in if it asks), then try again.");
  if (res.status === 503) throw new Stop("down", "The trade site is unavailable (maintenance?). Try again later.");
  if (!res.ok) throw new Stop("http", `Trade site answered ${res.status}.`);
  return res.json();
}

async function search(league, query) {
  const r = await call("search", `${TRADE}/search/poe2/${encodeURIComponent(league)}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(query),
  });
  return { id: r.id, ids: (r.result || []).slice(0, 10), total: r.total || 0 };
}

async function priceOne(job, divValue) {
  const memo = recent.get(job.key + "|" + job.league);
  if (memo && Date.now() - memo.at < 24 * 3600e3) return { ...memo.result, cached: true };
  let s = await search(job.league, job.strict), mode = "strict";
  if (s.total < 3 && job.loose) { s = await search(job.league, job.loose); mode = "loose"; }
  let divs = [];
  if (s.ids.length) {
    const r = await call("fetch", `${TRADE}/fetch/${s.ids.join(",")}?query=${s.id}`);
    divs = CoeLib.cleanPrices(CoeLib.toDivine(r.result || [], divValue));
  }
  const result = { prices: divs, total: s.total, mode, searchId: s.id };
  recent.set(job.key + "|" + job.league, { at: Date.now(), result });
  return result;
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
  port.onMessage.addListener(async (msg) => {
    if (msg.type === "open") {
      try { port.postMessage({ type: "opened", key: msg.job.key, url: await openSearch(msg.job) }); }
      catch (e) { port.postMessage({ type: "open-failed", key: msg.job.key, code: e.code || "error", message: e.message }); }
      return;
    }
    if (msg.type !== "price") return;
    const jobs = (msg.jobs || []).slice(0, 30);
    let cur = 0;
    onWait = (ms) => port.postMessage({ type: "waiting", index: cur, seconds: Math.ceil(ms / 1000) });
    for (let i = 0; i < jobs.length; i++) {
      cur = i;
      port.postMessage({ type: "progress", key: jobs[i].key, index: i, count: jobs.length, state: "searching" });
      try {
        const r = await priceOne(jobs[i], msg.divValue || {});
        port.postMessage({ type: "result", key: jobs[i].key, index: i, ...r });
      } catch (e) {
        port.postMessage({ type: "stopped", key: jobs[i].key, index: i, code: e.code || "error", message: e.message, retry: e.retry });
        return; // stop the batch: GGG said no, don't keep knocking
      }
    }
    port.postMessage({ type: "done" });
  });
});
