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
      { id: "b", listing: { price: { amount: 50, currency: "exalted" }, account: { name: "Other", online: null } },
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
