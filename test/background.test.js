// Runs background.js against a fake trade site: checks the search -> fetch flow, the loose
// fallback, price cleaning, the 6 h memo, and that a 429 stops the batch.
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function load(fakeFetch) {
  let onConnect;
  const ctx = {
    console, setTimeout, Date, Map, Promise, JSON, Math, encodeURIComponent, Error, AbortSignal,
    chrome: { runtime: { onConnect: { addListener: (f) => (onConnect = f) }, getPlatformInfo: async () => ({}) }, tabs: { create: async () => ({}) } },
    fetch: fakeFetch,
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../lib.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../background.js"), "utf8"), ctx);
  return (msg) => new Promise((resolve) => {
    const out = [];
    onConnect({ name: "coe", postMessage: (m) => { out.push(m); if (/^(up-)?(done|stopped)$/.test(m.type)) resolve(out); },
      onMessage: { addListener: (f) => f(msg) }, onDisconnect: { addListener: () => {} } });
  });
}

const headers = (o = {}) => ({ get: (k) => ({ "X-Rate-Limit-Rules": "Ip", "X-Rate-Limit-Ip": "5:10:60,15:60:300", "X-Rate-Limit-Ip-State": "1:10:0,1:60:0", ...o })[k] ?? null });
const resp = (status, body, h) => ({ status, ok: status < 400, headers: headers(h), json: async () => body });
const listing = (amount, currency) => ({ listing: { price: { amount, currency } } });

test("strict search with few results falls back to loose, then fetches and cleans prices", async () => {
  const calls = [];
  const run = load(async (url, init) => {
    calls.push([init?.method || "GET", url, init?.credentials]);
    if (url.includes("/search/")) {
      const q = JSON.parse(init.body);
      return q.query.stats[0].type === "and" ? resp(200, { id: "S1", result: ["a"], total: 1 }) : resp(200, { id: "S2", result: ["a", "b", "c", "d"], total: 40 });
    }
    return resp(200, { result: [listing(3, "exalted"), listing(1, "divine"), listing(1.2, "divine"), listing(311, "exalted"), listing(1.1, "divine"), listing(1.3, "divine")] });
  });
  const job = { key: "k1", league: "L", strict: { query: { stats: [{ type: "and" }] } }, loose: { query: { stats: [{ type: "count" }] } } };
  const out = await run({ type: "price", jobs: [job], divValue: { exalted: 1 / 311 } });
  const r = out.find((m) => m.type === "result");
  assert.strictEqual(r.mode, "loose");
  assert.strictEqual(r.total, 40);
  assert.ok(r.prices.every((p) => p > 0.5), "3 ex bait listing dropped: " + r.prices);
  assert.ok(calls.every((c) => c[2] === "include"), "uses the player's own login cookies");
  assert.ok(calls[2][1].includes("/fetch/a,b,c,d?query=S2"));
});

test("still under 3 after the wider search: the widest search prices it (one 45 div ask is not a price)", async () => {
  const run = load(async (url, init) => {
    if (url.includes("/search/")) {
      const t = JSON.parse(init.body).query.stats[0].type;
      return t === "and" ? resp(200, { id: "S1", result: [], total: 0 }) : t === "count" ? resp(200, { id: "S2", result: ["a"], total: 1 })
        : resp(200, { id: "S3", result: ["a", "b", "c", "d", "e", "f"], total: 25 });
    }
    return resp(200, { result: [listing(2, "divine"), listing(2, "divine"), listing(3, "divine"), listing(3, "divine"), listing(4, "divine"), listing(5, "divine")] });
  });
  const job = { key: "kw", league: "L", strict: { query: { stats: [{ type: "and" }] } }, loose: { query: { stats: [{ type: "count" }] } },
    widest: { query: { stats: [{ type: "widest" }] } } };
  const r = (await run({ type: "price", jobs: [job], divValue: {} })).find((m) => m.type === "result");
  assert.strictEqual(r.mode, "widest");
  assert.strictEqual(r.total, 25);
  assert.strictEqual(r.searchId, "S3");
});

test("a 429 waits out GGG's penalty once, then stops the batch if it repeats", async () => {
  let n = 0;
  const run = load(async () => { n++; return resp(429, {}, { "Retry-After": "1" }); });
  const jobs = [1, 2, 3].map((i) => ({ key: "k" + i, league: "L", strict: { query: { stats: [] } } }));
  const out = await run({ type: "price", jobs, divValue: {} });
  const stop = out.find((m) => m.type === "stopped");
  assert.strictEqual(stop.code, "rate");
  assert.strictEqual(stop.retry, 1);
  assert.strictEqual(n, 2);                                     // one retry after the penalty, no more
  assert.ok(out.some((m) => m.type === "waiting" && m.why && m.why.penalty === 1));
  assert.ok(!out.some((m) => m.type === "result"));
});

test("a request that never answers is retried once, then the batch stops with a clear message", async () => {
  let n = 0;
  const run = load(async () => { n++; const e = new Error("timeout"); e.name = "TimeoutError"; throw e; });
  const out = await run({ type: "price", jobs: [{ key: "t1", league: "L", strict: { query: { stats: [] } } }], divValue: {} });
  const stop = out.find((m) => m.type === "stopped");
  assert.strictEqual(stop.code, "network");
  assert.strictEqual(n, 2);
  assert.ok(out.some((m) => m.type === "log" && /retrying/.test(m.line)));
});

test("not logged in -> clear message, no retries", async () => {
  let n = 0;
  const run = load(async () => { n++; return resp(403, {}); });
  const out = await run({ type: "price", jobs: [{ key: "k", league: "L", strict: { query: { stats: [] } } }], divValue: {} });
  assert.strictEqual(out.find((m) => m.type === "stopped").code, "login");
  assert.strictEqual(n, 1);
});

test("force re-searches an item the helper already priced today", async () => {
  let searches = 0;
  const run = load(async (url) => {
    if (url.includes("/search/")) { searches++; return resp(200, { id: "S", result: ["a", "b", "c"], total: 30 }); }
    return resp(200, { result: [listing(1, "divine"), listing(1.1, "divine"), listing(1.2, "divine")] });
  });
  const job = { key: "kf", league: "L", strict: { query: { stats: [] } } };
  await run({ type: "price", jobs: [job], divValue: {} });
  const again = await run({ type: "price", jobs: [job], divValue: {} });
  assert.ok(again.find((m) => m.type === "result").cached);          // same day: memo, no new search
  const forced = await run({ type: "price", jobs: [{ ...job, force: true }], divValue: {} });
  assert.ok(!forced.find((m) => m.type === "result").cached);
  assert.strictEqual(searches, 2);
});

test("upgrade batch: one search, listings come back with mods and price but nothing about the seller", async () => {
  const run = load(async (url) => {
    if (url.includes("/search/")) return resp(200, { id: "U1", result: ["a", "b"], total: 2 });
    return resp(200, { result: [
      { id: "a", listing: { price: { amount: 2, currency: "divine" }, account: { name: "SellerName#1234", online: { league: "x" }, lastCharacterName: "Bob" }, whisper: "@Bob hi" },
        item: { id: "item1", name: "Doom Grip", baseType: "Utility Wraps", frameType: 2, ilvl: 80, explicitMods: ["+90 to maximum Life"], extended: { es: 120, ev: 300 } } },
      { id: "b", listing: { price: { amount: 50, currency: "exalted" }, account: { name: "Other", online: null }, fee: 27180 },
        item: { id: "item2", name: "Grim Hold", baseType: "Utility Wraps", frameType: 2, explicitMods: ["+70 to maximum Life"], runeMods: ["+10% to Fire Resistance"] } },
    ] });
  });
  const out = await run({ type: "upgrade", jobs: [{ key: "gloves", league: "Standard", query: { query: {} } }], divValue: { exalted: 0.01 } });
  const r = out.find((m) => m.type === "up-result");
  assert.ok(out.some((m) => m.type === "up-done"));
  assert.equal(r.total, 2);
  assert.equal(r.searchId, "U1");
  assert.deepEqual(r.listings[0].mods, { e: ["+90 to maximum Life"] });
  assert.equal(r.listings[0].div, 2);
  assert.equal(r.listings[0].online, true);
  assert.equal(r.listings[1].div, 0.5);
  assert.equal(r.listings[1].online, false);
  assert.equal(r.listings[1].instant, true); assert.equal(r.listings[0].instant, undefined);   // the gold fee marks an instant buyout
  assert.equal(r.listings[1].fee, 27180); assert.equal(r.listings[0].fee, undefined);               // ...and is passed on, in gold (1.0.13)
  assert.deepEqual(r.listings[0].ext, { ev: 300, es: 120 });
  const text = JSON.stringify(r);
  assert.ok(!/SellerName|Bob|Other|whisper/.test(text), "no seller details leave the helper");
});

test("upgrade search reads up to 30 listings, ten per request", async () => {
  const fetched = [];
  const run = load(async (url) => {
    if (url.includes("/search/")) return resp(200, { id: "U2", result: Array.from({ length: 45 }, (_, i) => "id" + i), total: 45 });
    const ids = url.split("/fetch/")[1].split("?")[0].split(","); fetched.push(ids.length);
    return resp(200, { result: ids.map((id) => ({ id, listing: { price: { amount: 1, currency: "divine" } }, item: { id, baseType: "Utility Wraps", frameType: 2, explicitMods: [{ description: "+90 to maximum [Life]" }] } })) });
  });
  const out = await run({ type: "upgrade", jobs: [{ key: "gloves", league: "Standard", query: { query: {} } }], divValue: {} });
  assert.deepEqual(fetched, [10, 10, 10]);
  assert.equal(out.find((m) => m.type === "up-result").listings.length, 30);
});

test("a valuable item gets the as-good-as-yours search; a cheap one doesn't; a refused one keeps its price", async () => {
  const mk = (ceilStatus) => { const seen = []; return [seen, load(async (url, init) => {
    if (url.includes("/search/")) { const q = JSON.parse(init.body); seen.push(q.tag);
      if (q.tag === "ceil" && ceilStatus !== 200) return resp(ceilStatus, {});
      return resp(200, { id: q.tag, result: ["a", "b", "c"], total: q.tag === "ceil" ? 3 : 40 }); }
    return resp(200, { result: url.includes("query=ceil") ? [listing(4, "divine"), listing(6, "divine"), listing(9, "divine")] : [listing(1, "divine"), listing(1.2, "divine"), listing(2, "divine")] });
  })]; };
  const job = (from) => ({ type: "price", jobs: [{ key: "k" + from, league: "Standard", strict: { tag: "strict" }, ceil: { tag: "ceil" }, ceilFrom: from }], divValue: {} });
  let [seen, run] = mk(200);
  let r = (await run(job(0.5))).find((m) => m.type === "result");
  assert.deepEqual(seen, ["strict", "ceil"]);
  assert.deepEqual(r.ceil, { prices: [4, 6, 9], total: 3, searchId: "ceil" });
  assert.deepEqual(r.prices, [1, 1.2, 2]);
  [seen, run] = mk(200);
  r = (await run(job(5))).find((m) => m.type === "result");            // cheapest is 1 div, under the 5 div bar
  assert.deepEqual(seen, ["strict"]); assert.equal(r.ceil, undefined);
  [seen, run] = mk(400);
  const out = await run(job(0.5));
  assert.ok(out.some((m) => m.type === "done")); assert.equal(out.find((m) => m.type === "result").ceil, undefined);
});

test("a tight search that finds only a handful hands over to the middle search (1.0.6)", async () => {
  const mk = (totals, midStatus = 200) => { const seen = []; return [seen, load(async (url, init) => {
    if (url.includes("/search/")) { const q = JSON.parse(init.body); seen.push(q.tag);
      if (q.tag === "mid" && midStatus !== 200) return resp(midStatus, {});
      return resp(200, { id: q.tag, result: ["a", "b", "c"], total: totals[q.tag] }); }
    return resp(200, { result: url.includes("query=mid") ? [listing(1, "divine"), listing(1, "divine"), listing(2, "divine")] : url.includes("query=tight") ? [listing(3, "divine"), listing(15, "divine"), listing(30, "divine")] : [listing(1, "exalted"), listing(1, "exalted"), listing(2, "exalted")] });
  })]; };
  const job = (k, extra = {}) => ({ type: "price", jobs: [{ key: "m" + k, league: "Standard", strict: { tag: "strict" }, tight: { tag: "tight" }, mid: { tag: "mid" }, tightFrom: 300, ...extra }], divValue: { exalted: 0.01 } });
  let [seen, run] = mk({ strict: 361, tight: 3, mid: 24 });       // the ring: 361 look-alikes, 3 tight matches
  let r = (await run(job(1))).find((m) => m.type === "result");
  assert.deepEqual(seen, ["strict", "tight", "mid"]); assert.equal(r.mode, "mid"); assert.equal(r.total, 24); assert.deepEqual(r.prices, [1, 1, 2]);
  assert.deepEqual(r.tried, { strict: 361, tight: 3, mid: 24 }); assert.equal(r.searchId, "mid");
  [seen, run] = mk({ strict: 361, tight: 0, mid: 12 });           // nothing tight at all: the middle search still beats floor junk
  r = (await run(job(2))).find((m) => m.type === "result");
  assert.equal(r.mode, "mid");
  [seen, run] = mk({ strict: 5000, tight: 40, mid: 900 });        // the tight search found enough: no middle search
  r = (await run(job(3))).find((m) => m.type === "result");
  assert.deepEqual(seen, ["strict", "tight"]); assert.equal(r.mode, "tight");
  [seen, run] = mk({ strict: 5000, tight: 4, mid: 2400 });        // the middle one is as deep as the main search: the tight one stands
  r = (await run(job(4))).find((m) => m.type === "result");
  assert.equal(r.mode, "tight"); assert.equal(r.total, 4);
  [seen, run] = mk({ strict: 5000, tight: 4, mid: 2 });           // (can't happen on the trade site, but) too few: the tight one stands
  assert.equal((await run(job(5))).find((m) => m.type === "result").mode, "tight");
  [seen, run] = mk({ strict: 361, tight: 3, mid: 24 }, 400);      // refused: the tight search stands, the run goes on
  const out = await run(job(6));
  assert.equal(out.find((m) => m.type === "result").mode, "tight"); assert.ok(out.some((m) => m.type === "done"));
  [seen, run] = mk({ strict: 361, tight: 5, mid: 24 });           // the page says from how many: 4 here, so 5 is enough
  assert.equal((await run(job(7, { midBelow: 4 }))).find((m) => m.type === "result").mode, "tight");
});

test("a deep market is priced from the tighter search; a shallow one, or a tight search that finds too little, isn't", async () => {
  const mk = (strictTotal, tightTotal, tightStatus = 200) => { const seen = []; return [seen, load(async (url, init) => {
    if (url.includes("/search/")) { const q = JSON.parse(init.body); seen.push(q.tag);
      if (q.tag === "tight" && tightStatus !== 200) return resp(tightStatus, {});
      return resp(200, { id: q.tag, result: ["a", "b", "c"], total: q.tag === "tight" ? tightTotal : strictTotal }); }
    return resp(200, { result: url.includes("query=tight") ? [listing(3, "divine"), listing(4, "divine"), listing(5, "divine")] : [listing(1, "exalted"), listing(1, "exalted"), listing(2, "exalted")] });
  })]; };
  const job = (k) => ({ type: "price", jobs: [{ key: "t" + k, league: "Standard", strict: { tag: "strict" }, loose: { tag: "loose" }, tight: { tag: "tight" }, tightFrom: 300 }], divValue: { exalted: 0.01 } });
  let [seen, run] = mk(5000, 40);
  let r = (await run(job(1))).find((m) => m.type === "result");
  assert.deepEqual(seen, ["strict", "tight"]); assert.equal(r.mode, "tight"); assert.equal(r.total, 40); assert.deepEqual(r.prices, [3, 4, 5]); assert.equal(r.searchId, "tight");
  [seen, run] = mk(120, 40);                                   // under 300 matches: the main search is fine
  r = (await run(job(2))).find((m) => m.type === "result");
  assert.deepEqual(seen, ["strict"]); assert.equal(r.mode, "strict");
  [seen, run] = mk(5000, 2);                                   // the tight search finds too little: keep the main one
  r = (await run(job(3))).find((m) => m.type === "result");
  assert.deepEqual(seen, ["strict", "tight"]); assert.equal(r.mode, "strict"); assert.equal(r.total, 5000);
  [seen, run] = mk(5000, 40, 400);                             // refused: the main search stands, the run goes on
  const out = await run(job(4));
  assert.equal(out.find((m) => m.type === "result").mode, "strict"); assert.ok(out.some((m) => m.type === "done"));
  // an older page sends no tight search: nothing changes
  [seen, run] = mk(5000, 40);
  r = (await run({ type: "price", jobs: [{ key: "t5", league: "Standard", strict: { tag: "strict" } }], divValue: { exalted: 0.01 } })).find((m) => m.type === "result");
  assert.deepEqual(seen, ["strict"]);
});

test("1.0.5: the page steers the search steps (widen sooner, how many to read) and gets every search's count", async () => {
  // totals per search tag; fetches answer with as many listings as ids asked for
  const mk = (totals, refuse) => { const seen = [], fetches = []; return [seen, fetches, load(async (url, init) => {
    if (url.includes("/search/")) { const q = JSON.parse(init.body); seen.push(q.tag);
      if (q.tag === refuse) return resp(400, {});
      const n = totals[q.tag] ?? 0;
      return resp(200, { id: q.tag, result: Array.from({ length: Math.min(n, 100) }, (_, i) => q.tag + i), total: n }); }
    const ids = url.split("/fetch/")[1].split("?")[0].split(","); fetches.push(ids.length);
    return resp(200, { result: ids.map((id, i) => listing(id.startsWith("loose") ? 10 + i : 50 + i, "divine")) });
  })]; };
  const job = (k, extra) => ({ type: "price", divValue: {}, jobs: [{ key: "w" + k, league: "Standard", strict: { tag: "strict" }, loose: { tag: "loose" }, widest: { tag: "widest" }, ...extra }] });
  const res = async (run, j) => (await run(j)).find((m) => m.type === "result");

  // 5 matches: an older page (no numbers) keeps the main search, exactly as 1.0.4 did
  let [seen, fetches, run] = mk({ strict: 5, loose: 40 });
  let r = await res(run, job(1));
  assert.deepEqual(seen, ["strict"]); assert.equal(r.mode, "strict"); assert.deepEqual(r.tried, { strict: 5 });
  // widenBelow 8: the wider search is tried and used when it found 3 to widenMax
  [seen, fetches, run] = mk({ strict: 5, loose: 40 });
  r = await res(run, job(2, { widenBelow: 8, widenMax: 300 }));
  assert.deepEqual(seen, ["strict", "loose"]); assert.equal(r.mode, "loose"); assert.equal(r.total, 40);
  assert.deepEqual(r.tried, { strict: 5, loose: 40 }); assert.equal(r.prices[0], 10);
  // ...but not when it opens a deep market, or finds too little: the main search stands (and the widest isn't run: 5 is not under 3)
  for (const loose of [5000, 2]) {
    [seen, fetches, run] = mk({ strict: 5, loose });
    r = await res(run, job("3" + loose, { widenBelow: 8, widenMax: 300 }));
    assert.deepEqual(seen, ["strict", "loose"]); assert.equal(r.mode, "strict"); assert.equal(r.total, 5); assert.deepEqual(r.tried, { strict: 5, loose });
  }
  // the trade site refuses the extra wider search: the main search stands and the batch goes on
  [seen, fetches, run] = mk({ strict: 5, loose: 40 }, "loose");
  const out = await run(job(4, { widenBelow: 8, widenMax: 300 }));
  assert.equal(out.find((m) => m.type === "result").mode, "strict"); assert.ok(out.some((m) => m.type === "done"));
  // under 3 the wider search always replaces the main one, with or without the numbers (as before)
  [seen, fetches, run] = mk({ strict: 1, loose: 5000 });
  r = await res(run, job(5, { widenBelow: 8, widenMax: 300 }));
  assert.equal(r.mode, "loose"); assert.equal(r.total, 5000);
  // keep 30: three reads of ten, all 30 prices returned; the default reads one page
  [seen, fetches, run] = mk({ strict: 80 });
  r = await res(run, job(6, { keep: 30 }));
  assert.deepEqual(fetches, [10, 10, 10]); assert.equal(r.prices.length, 30);
  [seen, fetches, run] = mk({ strict: 80 });
  r = await res(run, job(7));
  assert.deepEqual(fetches, [10]); assert.equal(r.prices.length, 10);
  // numbers out of range are clamped: a page can't ask for 500 listings or make every item take the wider search
  [seen, fetches, run] = mk({ strict: 80, loose: 90 });
  r = await res(run, job(8, { keep: 500, widenBelow: 100000, widenMax: 1e9 }));
  assert.deepEqual(fetches, [10, 10, 10]); assert.deepEqual(seen, ["strict"]);            // widenBelow is capped at 50
  // tightMin: how many the tighter search must find
  [seen, fetches, run] = mk({ strict: 900, tight: 5 });
  r = await res(run, job(9, { tight: { tag: "tight" }, tightFrom: 300, tightMin: 6 }));
  assert.equal(r.mode, "strict"); assert.deepEqual(r.tried, { strict: 900, tight: 5 });
});
