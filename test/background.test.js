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
